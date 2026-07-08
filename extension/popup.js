const storage = typeof browser !== 'undefined' ? browser.storage : chrome.storage;
const search = document.querySelector('#search');
const list = document.querySelector('#list');
const empty = document.querySelector('#empty');
const options = document.querySelector('#options');
const subtitle = document.querySelector('#subtitle');
let accounts = [];

function getAccounts() {
  return new Promise((resolve) => storage.local.get({ accounts: [] }, (result) => resolve(result.accounts || [])));
}

async function render() {
  const query = search.value.trim().toLowerCase();
  const filtered = accounts.filter((account) => `${account.issuer} ${account.account}`.toLowerCase().includes(query));
  list.textContent = '';
  empty.hidden = accounts.length > 0 || query.length > 0;
  subtitle.textContent = accounts.length === 0
    ? 'Import a backup to begin'
    : `${filtered.length} of ${accounts.length} code${accounts.length === 1 ? '' : 's'}`;

  for (const account of filtered) {
    const details = await window.macAuthenticatorTotp.generateTotp(account);
    const row = document.createElement('button');
    row.className = 'row';
    row.type = 'button';
    row.title = 'Copy code';
    row.innerHTML = `
      <div class="row-main">
        <strong></strong>
        <span></span>
      </div>
      <div class="code-stack">
        <code></code>
        <div class="timer"><i class="timer-dot"></i><em></em></div>
      </div>
    `;
    row.querySelector('strong').textContent = account.issuer || 'Authenticator';
    row.querySelector('span').textContent = account.account || 'Account';
    row.querySelector('code').textContent = details.code.replace(/^(\d{3})(\d+)$/, '$1 $2');
    row.querySelector('em').textContent = `${details.secondsLeft}s`;
    row.querySelector('.timer-dot').style.setProperty('--progress', `${Math.round((details.secondsLeft / details.period) * 100)}%`);
    row.addEventListener('click', async () => {
      await navigator.clipboard.writeText(details.code);
      subtitle.textContent = 'Code copied';
      setTimeout(render, 800);
    });
    list.appendChild(row);
  }

  if (accounts.length > 0 && filtered.length === 0) {
    const noMatch = document.createElement('section');
    noMatch.className = 'empty';
    noMatch.innerHTML = '<strong>No matches</strong><span>Try another issuer or account.</span>';
    list.appendChild(noMatch);
  }
}

search.addEventListener('input', render);
options.addEventListener('click', () => chrome.runtime.openOptionsPage());

(async () => {
  accounts = await getAccounts();
  await render();
  setInterval(render, 1000);
})();
