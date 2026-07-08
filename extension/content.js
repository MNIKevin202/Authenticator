(function () {
  const storage = typeof browser !== 'undefined' ? browser.storage : chrome.storage;
  let activeInput = null;
  let overlay = null;
  let shadow = null;
  let accounts = [];
  let closeTimer = null;

  function isLikelyOtpInput(element) {
    if (!(element instanceof HTMLInputElement) && !(element instanceof HTMLTextAreaElement)) return false;
    if (element.disabled || element.readOnly) return false;
    const text = [
      element.name,
      element.id,
      element.autocomplete,
      element.placeholder,
      element.getAttribute('aria-label'),
      element.getAttribute('inputmode')
    ].join(' ').toLowerCase();
    const typeOk = !element.type || ['text', 'tel', 'number', 'password', 'search'].includes(element.type);
    return typeOk && /(otp|totp|2fa|two.?factor|verification|authenticator|security.?code|one.?time|code|token)/i.test(text);
  }

  function getAccounts() {
    return new Promise((resolve) => {
      storage.local.get({ accounts: [] }, (result) => resolve(result.accounts || []));
    });
  }

  function fillInput(input, code) {
    const valueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    if (valueSetter && input instanceof HTMLInputElement) {
      valueSetter.call(input, code);
    } else {
      input.value = code;
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.focus();
  }

  function placeOverlay() {
    if (!overlay || !activeInput) return;
    const rect = activeInput.getBoundingClientRect();
    const top = Math.min(window.innerHeight - 12, rect.bottom + 8);
    const left = Math.min(window.innerWidth - 330, Math.max(12, rect.left));
    overlay.style.top = `${Math.max(12, top)}px`;
    overlay.style.left = `${left}px`;
  }

  async function renderRows(query = '') {
    const list = shadow.querySelector('[data-list]');
    const empty = shadow.querySelector('[data-empty]');
    const filtered = accounts.filter((account) => {
      const haystack = `${account.issuer} ${account.account}`.toLowerCase();
      return haystack.includes(query.trim().toLowerCase());
    });

    list.textContent = '';
    empty.hidden = filtered.length > 0;

    for (const account of filtered) {
      const details = await window.macAuthenticatorTotp.generateTotp(account);
      const button = document.createElement('button');
      button.className = 'ma-row';
      button.type = 'button';
      button.innerHTML = `
        <span class="ma-name">
          <strong></strong>
          <small></small>
        </span>
        <span class="ma-code">
          <code></code>
          <em></em>
        </span>
      `;
      button.querySelector('strong').textContent = account.issuer || 'Authenticator';
      button.querySelector('small').textContent = account.account || 'Account';
      button.querySelector('code').textContent = details.code.replace(/^(\d{3})(\d+)$/, '$1 $2');
      button.querySelector('em').textContent = `${details.secondsLeft}s`;
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => {
        if (activeInput) fillInput(activeInput, details.code);
        hideOverlay();
      });
      list.appendChild(button);
    }
  }

  async function showOverlay(input) {
    activeInput = input;
    accounts = await getAccounts();
    if (accounts.length === 0) return;

    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'mac-authenticator-overlay';
      shadow = overlay.attachShadow({ mode: 'open' });
      shadow.innerHTML = `
        <style>
          :host { all: initial; }
          .ma-panel {
            width: 344px;
            max-height: 390px;
            overflow: hidden;
            border: 1px solid rgba(255,255,255,.14);
            border-radius: 12px;
            background:
              radial-gradient(circle at 100% 0%, rgba(68,215,182,.2), transparent 40%),
              linear-gradient(155deg, #171920 0%, #101114 58%, #17120f 100%);
            color: #f5f5f0;
            box-shadow: 0 18px 54px rgba(0,0,0,.38);
            font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          }
          .ma-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 12px 0; }
          .ma-title strong { display: block; color: #f5f5f0; font-size: 13px; line-height: 1.1; }
          .ma-title small { display: block; margin-top: 2px; color: rgba(245,245,240,.58); font-size: 11px; }
          .ma-close { width: 28px; height: 28px; border: 1px solid rgba(255,255,255,.12); border-radius: 8px; background: rgba(255,255,255,.1); color: #f5f5f0; cursor: pointer; }
          .ma-head { display: grid; grid-template-columns: 1fr; gap: 8px; padding: 10px 12px; }
          input { width: 100%; height: 36px; border: 1px solid rgba(255,255,255,.12); border-radius: 8px; outline: 0; padding: 0 11px; background: rgba(255,255,255,.08); color: #f5f5f0; box-sizing: border-box; font: inherit; font-size: 13px; }
          input:focus { border-color: rgba(68,215,182,.72); box-shadow: 0 0 0 3px rgba(68,215,182,.13); }
          .ma-list { display: grid; gap: 7px; max-height: 296px; overflow-y: auto; padding: 0 10px 10px; }
          .ma-row { display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: center; width: 100%; min-height: 58px; border: 1px solid rgba(255,255,255,.1); border-radius: 8px; padding: 9px 10px; background: rgba(255,255,255,.075); color: #f5f5f0; cursor: pointer; text-align: left; font: inherit; box-shadow: 0 10px 24px rgba(0,0,0,.16); }
          .ma-row:hover { border-color: rgba(68,215,182,.75); background: rgba(68,215,182,.13); }
          .ma-name { min-width: 0; }
          strong, small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          strong { font-size: 13px; line-height: 1.2; }
          small { color: rgba(245,245,240,.62); font-size: 11px; margin-top: 2px; }
          .ma-code { display: grid; justify-items: end; gap: 4px; }
          code { color: #44d7b6; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 18px; font-weight: 850; letter-spacing: .04em; }
          em { color: rgba(245,245,240,.58); font-size: 11px; font-style: normal; text-align: right; }
          .ma-empty { margin: 0 10px 10px; border: 1px solid rgba(255,255,255,.1); border-radius: 8px; padding: 16px; background: rgba(255,255,255,.07); color: rgba(245,245,240,.62); text-align: center; font-size: 13px; }
          [hidden] { display: none !important; }
        </style>
        <div class="ma-panel">
          <div class="ma-top">
            <span class="ma-title"><strong>Authenticator</strong><small>Click a code to fill</small></span>
            <button class="ma-close" data-close type="button">x</button>
          </div>
          <div class="ma-head">
            <input data-search type="search" placeholder="Search codes" autocomplete="off">
          </div>
          <div class="ma-list" data-list></div>
          <div class="ma-empty" data-empty hidden>No matching codes</div>
        </div>
      `;
      shadow.querySelector('[data-search]').addEventListener('input', (event) => renderRows(event.target.value));
      shadow.querySelector('[data-close]').addEventListener('click', hideOverlay);
      overlay.addEventListener('mousedown', (event) => event.preventDefault());
      document.documentElement.appendChild(overlay);
    }

    shadow.querySelector('[data-search]').value = '';
    await renderRows();
    placeOverlay();
    shadow.querySelector('[data-search]').focus();
  }

  function hideOverlay() {
    if (overlay) overlay.remove();
    overlay = null;
    shadow = null;
    activeInput = null;
  }

  document.addEventListener('focusin', (event) => {
    if (!isLikelyOtpInput(event.target)) return;
    clearTimeout(closeTimer);
    showOverlay(event.target);
  });

  document.addEventListener('focusout', () => {
    closeTimer = setTimeout(() => {
      if (!overlay?.matches(':hover')) hideOverlay();
    }, 220);
  });

  window.addEventListener('scroll', placeOverlay, true);
  window.addEventListener('resize', placeOverlay);
}());
