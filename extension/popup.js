const storage = typeof browser !== 'undefined' ? browser.storage : chrome.storage;
const search = document.querySelector('#search');
const list = document.querySelector('#list');
const empty = document.querySelector('#empty');
const options = document.querySelector('#options');
let accounts = [];

function getAccounts() {
  return new Promise((resolve) => storage.local.get({ accounts: [] }, (result) => resolve(result.accounts || [])));
}

async function render() {
  const query = search.value.trim().toLowerCase();
  const filtered = accounts.filter((account) => `${account.issuer} ${account.account}`.toLowerCase().includes(query));
  list.textContent = '';
  empty.hidden = accounts.length > 0;

  for (const account of filtered) {
    const details = await window.macAuthenticatorTotp.generateTotp(account);
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `
      <div>
        <strong></strong>
        <span></span>
      </div>
      <code></code>
    `;
    row.querySelector('strong').textContent = account.issuer || 'Authenticator';
    row.querySelector('span').textContent = account.account || 'Account';
    row.querySelector('code').textContent = details.code.replace(/^(\d{3})(\d+)$/, '$1 $2');
    list.appendChild(row);
  }
}

search.addEventListener('input', render);
options.addEventListener('click', () => chrome.runtime.openOptionsPage());

(async () => {
  accounts = await getAccounts();
  await render();
  setInterval(render, 1000);
})();
