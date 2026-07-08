const storage = typeof browser !== 'undefined' ? browser.storage : chrome.storage;
const fileInput = document.querySelector('#backup-file');
const clearButton = document.querySelector('#clear-data');
const statusEl = document.querySelector('#status');
const accountList = document.querySelector('#account-list');

function storageGet(defaults) {
  return new Promise((resolve) => storage.local.get(defaults, resolve));
}

function storageSet(values) {
  return new Promise((resolve) => storage.local.set(values, resolve));
}

function renderAccounts(accounts) {
  accountList.textContent = '';
  for (const account of accounts) {
    const row = document.createElement('div');
    row.className = 'account-row';
    row.innerHTML = `
      <div>
        <strong></strong>
        <span></span>
      </div>
      <small></small>
    `;
    row.querySelector('strong').textContent = account.issuer || 'Authenticator';
    row.querySelector('span').textContent = account.account || 'Account';
    row.querySelector('small').textContent = `${account.digits || 6} digits`;
    accountList.appendChild(row);
  }

  if (accounts.length === 0) {
    statusEl.textContent = 'No accounts imported into the extension yet.';
  }
}

async function refresh() {
  const { accounts } = await storageGet({ accounts: [] });
  renderAccounts(accounts || []);
}

function normalizeAccount(account) {
  return {
    issuer: String(account.issuer || 'Authenticator'),
    account: String(account.account || 'Account'),
    secret: String(account.secret || '').replace(/\s+/g, '').replace(/-/g, '').toUpperCase(),
    digits: Number(account.digits || 6),
    period: Number(account.period || 30),
    algorithm: String(account.algorithm || 'SHA1').toUpperCase()
  };
}

fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  if (!file) return;

  try {
    const backup = JSON.parse(await file.text());
    if (backup.format !== 'com.kevinpoulos.maccauthenticator.backup' || !Array.isArray(backup.accounts)) {
      throw new Error('Choose a backup exported from Mac Authenticator.');
    }

    const accounts = backup.accounts.map(normalizeAccount).filter((account) => account.secret);
    await storageSet({ accounts, importedAt: new Date().toISOString() });
    statusEl.textContent = `Imported ${accounts.length} account${accounts.length === 1 ? '' : 's'}.`;
    renderAccounts(accounts);
  } catch (error) {
    statusEl.textContent = error.message || 'Unable to import backup.';
  } finally {
    fileInput.value = '';
  }
});

clearButton.addEventListener('click', async () => {
  await storageSet({ accounts: [], importedAt: null });
  statusEl.textContent = 'Extension accounts cleared.';
  renderAccounts([]);
});

refresh();
