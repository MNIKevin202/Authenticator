(function () {
  const storage = typeof browser !== 'undefined' ? browser.storage : chrome.storage;
  let activeInput = null;
  let overlay = null;
  let shadow = null;
  let accounts = [];
  let closeTimer = null;
  let suggestedQuery = '';
  let overlayPointerInside = false;

  function isEditableCodeInput(element) {
    if (!(element instanceof HTMLInputElement) && !(element instanceof HTMLTextAreaElement)) return false;
    if (element.disabled || element.readOnly) return false;
    if (element.offsetParent === null && element.getClientRects().length === 0) return false;
    if (element instanceof HTMLTextAreaElement) return true;
    if (element.type === 'password') return false;
    if (/password/i.test(element.autocomplete || '')) return false;
    return !element.type || ['text', 'tel', 'number', 'search'].includes(element.type);
  }

  function nearbyText(element) {
    return [
      element.name,
      element.id,
      element.autocomplete,
      element.placeholder,
      element.getAttribute('aria-label'),
      element.getAttribute('inputmode'),
      element.closest('form')?.innerText,
      element.closest('main')?.innerText,
      document.title
    ].join(' ').toLowerCase();
  }

  function hasOtpLanguage(text) {
    return /(otp|totp|2fa|two.?factor|verification|authenticator|security.?code|one.?time|authentication code|code|token)/i.test(text);
  }

  function getOtpInputCandidates(input) {
    const scope = input.closest('form') || input.closest('main') || document;
    return [...scope.querySelectorAll('input')]
      .filter(isEditableCodeInput)
      .filter((candidate) => {
        const maxLength = Number(candidate.getAttribute('maxlength') || 0);
        const inputMode = candidate.getAttribute('inputmode') || '';
        const width = candidate.getBoundingClientRect().width;
        return maxLength <= 1 || inputMode === 'numeric' || candidate.type === 'tel' || candidate.type === 'number' || width <= 76;
      })
      .sort((a, b) => {
        const aRect = a.getBoundingClientRect();
        const bRect = b.getBoundingClientRect();
        if (Math.abs(aRect.top - bRect.top) > 12) return aRect.top - bRect.top;
        return aRect.left - bRect.left;
      });
  }

  function getOtpInputGroup(input, codeLength = 6) {
    if (!(input instanceof HTMLInputElement)) return [];
    const candidates = getOtpInputCandidates(input);
    const index = candidates.indexOf(input);
    if (index === -1) return [];

    const inputRect = input.getBoundingClientRect();
    const row = candidates.filter((candidate) => {
      const rect = candidate.getBoundingClientRect();
      return Math.abs(rect.top - inputRect.top) < Math.max(18, inputRect.height);
    });
    if (row.length >= Math.min(4, codeLength)) {
      return row.slice(0, codeLength);
    }

    if (candidates.length >= Math.min(4, codeLength)) {
      return candidates.slice(0, codeLength);
    }

    return [];
  }

  function isLikelyOtpInput(element) {
    if (!isEditableCodeInput(element)) return false;
    const text = nearbyText(element);
    if (hasOtpLanguage(text)) return true;
    return getOtpInputGroup(element).length >= 4 && hasOtpLanguage(document.body.innerText || document.title);
  }

  function getAccounts() {
    return new Promise((resolve) => {
      storage.local.get({ accounts: [] }, (result) => resolve(result.accounts || []));
    });
  }

  function setInputValue(input, value) {
    const prototype = input instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const valueSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    if (valueSetter) {
      valueSetter.call(input, value);
    } else {
      input.value = value;
    }
  }

  function dispatchInputEvents(input, value, inputType = 'insertText') {
    input.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      data: value,
      inputType
    }));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function fillSplitInputs(input, code) {
    const group = getOtpInputGroup(input, code.length);
    if (group.length < Math.min(4, code.length)) return false;

    const digits = code.split('');
    group.slice(0, digits.length).forEach((field, index) => {
      field.focus();
      setInputValue(field, digits[index]);
      field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: digits[index] }));
      dispatchInputEvents(field, digits[index]);
      field.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: digits[index] }));
    });

    const finalField = group[Math.min(digits.length, group.length) - 1];
    finalField?.focus();
    return true;
  }

  function fillInput(input, code) {
    if (fillSplitInputs(input, code)) return;

    input.focus();
    setInputValue(input, code);
    dispatchInputEvents(input, code);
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

  function clearCloseTimer() {
    clearTimeout(closeTimer);
    closeTimer = null;
  }

  function overlayHasFocus() {
    return Boolean(shadow?.activeElement);
  }

  function scheduleOverlayClose() {
    clearCloseTimer();
    closeTimer = setTimeout(() => {
      if (overlayPointerInside || overlayHasFocus()) return;
      hideOverlay();
    }, 600);
  }

  function cleanToken(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/\.(com|net|org|io|co|us|gov|edu|app|dev|health|login|auth)$/g, '')
      .replace(/[^a-z0-9@.]+/g, ' ')
      .trim();
  }

  function pageTokens(input) {
    const tokens = new Set();
    const hostParts = location.hostname.split('.').filter((part) => part && !['www', 'login', 'auth', 'sso', 'secure', 'accounts', 'account'].includes(part));
    for (const part of hostParts) {
      tokens.add(cleanToken(part));
    }

    const candidates = [
      document.title,
      input.closest('form')?.innerText,
      input.getAttribute('aria-label'),
      input.placeholder,
      input.name,
      input.id
    ].join(' ');

    for (const token of cleanToken(candidates).split(/\s+/)) {
      if (token.length >= 4 && !/(code|token|verification|security|factor|authenticator|password|continue|submit|login|sign|enter)/.test(token)) {
        tokens.add(token);
      }
    }

    return [...tokens].filter(Boolean);
  }

  function bestInitialQuery(input) {
    const tokens = pageTokens(input);
    if (tokens.length === 0) return '';

    let bestAccount = null;
    let bestScore = 0;
    for (const account of accounts) {
      const issuer = cleanToken(account.issuer);
      const accountName = cleanToken(account.account);
      const haystack = `${issuer} ${accountName}`;
      let score = 0;
      for (const token of tokens) {
        if (!token) continue;
        if (issuer === token || accountName === token) score += 8;
        else if (issuer.includes(token) || accountName.includes(token)) score += 5;
        else if (haystack.includes(token)) score += 3;
      }
      if (score > bestScore) {
        bestScore = score;
        bestAccount = account;
      }
    }

    if (!bestAccount || bestScore < 3) return '';
    return bestAccount.issuer || bestAccount.account || '';
  }

  async function renderRows(query = '') {
    const list = shadow.querySelector('[data-list]');
    const empty = shadow.querySelector('[data-empty]');
    const clearButton = shadow.querySelector('[data-clear-filter]');
    const hint = shadow.querySelector('[data-filter-hint]');
    const filtered = accounts.filter((account) => {
      const haystack = `${account.issuer} ${account.account}`.toLowerCase();
      return haystack.includes(query.trim().toLowerCase());
    });

    list.textContent = '';
    empty.hidden = filtered.length > 0;
    clearButton.hidden = query.trim().length === 0;
    hint.textContent = query.trim()
      ? `Filtered for ${query.trim()}`
      : 'Showing all imported codes';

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
          .ma-head { display: grid; grid-template-columns: 1fr auto; gap: 8px; padding: 10px 12px 6px; }
          input { width: 100%; height: 36px; border: 1px solid rgba(255,255,255,.12); border-radius: 8px; outline: 0; padding: 0 11px; background: rgba(255,255,255,.08); color: #f5f5f0; box-sizing: border-box; font: inherit; font-size: 13px; }
          input:focus { border-color: rgba(68,215,182,.72); box-shadow: 0 0 0 3px rgba(68,215,182,.13); }
          .ma-clear { min-width: 58px; height: 36px; border: 1px solid rgba(255,255,255,.12); border-radius: 8px; background: rgba(255,255,255,.1); color: #f5f5f0; cursor: pointer; font: inherit; font-size: 12px; font-weight: 750; }
          .ma-clear:hover { border-color: rgba(68,215,182,.6); }
          .ma-hint { padding: 0 12px 8px; color: rgba(245,245,240,.58); font-size: 11px; line-height: 1.25; }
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
            <button class="ma-clear" data-clear-filter type="button" hidden>All</button>
          </div>
          <div class="ma-hint" data-filter-hint></div>
          <div class="ma-list" data-list></div>
          <div class="ma-empty" data-empty hidden>No matching codes</div>
        </div>
      `;
      shadow.querySelector('[data-search]').addEventListener('input', (event) => renderRows(event.target.value));
      shadow.querySelector('[data-clear-filter]').addEventListener('click', () => {
        const search = shadow.querySelector('[data-search]');
        search.value = '';
        renderRows('');
        search.focus();
      });
      shadow.querySelector('[data-close]').addEventListener('click', hideOverlay);
      overlay.addEventListener('mouseenter', () => {
        overlayPointerInside = true;
        clearCloseTimer();
      });
      overlay.addEventListener('mouseleave', () => {
        overlayPointerInside = false;
        scheduleOverlayClose();
      });
      shadow.addEventListener('focusin', clearCloseTimer);
      shadow.addEventListener('focusout', scheduleOverlayClose);
      document.documentElement.appendChild(overlay);
    }

    clearCloseTimer();
    suggestedQuery = bestInitialQuery(input);
    shadow.querySelector('[data-search]').value = suggestedQuery;
    await renderRows(suggestedQuery);
    placeOverlay();
  }

  function hideOverlay() {
    clearCloseTimer();
    if (overlay) overlay.remove();
    overlay = null;
    shadow = null;
    activeInput = null;
    overlayPointerInside = false;
  }

  document.addEventListener('focusin', (event) => {
    if (!isLikelyOtpInput(event.target)) return;
    clearCloseTimer();
    showOverlay(event.target);
  });

  document.addEventListener('focusout', (event) => {
    if (shadow && event.relatedTarget && shadow.contains(event.relatedTarget)) return;
    scheduleOverlayClose();
  });

  window.addEventListener('scroll', placeOverlay, true);
  window.addEventListener('resize', placeOverlay);
}());
