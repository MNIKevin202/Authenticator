const accountList = document.querySelector('#account-list');
const emptyState = document.querySelector('#empty-state');
const addButton = document.querySelector('#add-button');
const scanButton = document.querySelector('#scan-button');
const importButton = document.querySelector('#import-button');
const manualButton = document.querySelector('#manual-button');
const searchInput = document.querySelector('#search-input');
const reorderButton = document.querySelector('#reorder-button');
const backupButton = document.querySelector('#backup-button');
const noResults = document.querySelector('#no-results');
const manualDialog = document.querySelector('#manual-dialog');
const manualForm = document.querySelector('#manual-form');
const manualError = document.querySelector('#manual-error');
const scanDialog = document.querySelector('#scan-dialog');
const closeScan = document.querySelector('#close-scan');
const scanResults = document.querySelector('#scan-results');
const scanError = document.querySelector('#scan-error');
const screenSettings = document.querySelector('#screen-settings');
const importDialog = document.querySelector('#import-dialog');
const closeImport = document.querySelector('#close-import');
const importScan = document.querySelector('#import-scan');
const importClear = document.querySelector('#import-clear');
const importProgress = document.querySelector('#import-progress');
const importList = document.querySelector('#import-list');
const importError = document.querySelector('#import-error');
const importSave = document.querySelector('#import-save');
const reorderDialog = document.querySelector('#reorder-dialog');
const closeReorder = document.querySelector('#close-reorder');
const reorderList = document.querySelector('#reorder-list');
const reorderError = document.querySelector('#reorder-error');
const reorderSave = document.querySelector('#reorder-save');
const backupDialog = document.querySelector('#backup-dialog');
const closeBackup = document.querySelector('#close-backup');
const exportBackup = document.querySelector('#export-backup');
const importBackup = document.querySelector('#import-backup');
const backupError = document.querySelector('#backup-error');
const qrCanvas = document.querySelector('#qr-canvas');

let accounts = [];
let codes = new Map();
let stagedImportAccounts = [];
let scannedImportPages = new Set();
let importBatchSize = null;
let reorderDraft = [];

function formatCode(code) {
  const midpoint = Math.ceil(code.length / 2);
  return `${code.slice(0, midpoint)} ${code.slice(midpoint)}`;
}

function renderAccounts() {
  const query = searchInput.value.trim().toLowerCase();
  const visibleAccounts = query
    ? accounts.filter((account) => `${account.issuer} ${account.account}`.toLowerCase().includes(query))
    : accounts;

  emptyState.hidden = accounts.length > 0;
  noResults.hidden = accounts.length === 0 || visibleAccounts.length > 0;
  accountList.innerHTML = '';

  for (const account of visibleAccounts) {
    const codeDetails = codes.get(account.id);
    const secondsLeft = codeDetails?.secondsLeft || account.period || 30;
    const period = codeDetails?.period || account.period || 30;
    const percent = Math.max(0, Math.min(100, (secondsLeft / period) * 100));

    const item = document.createElement('article');
    item.className = 'account-card';
    item.innerHTML = `
      <div class="account-main">
        <div class="issuer">${escapeHtml(account.issuer)}</div>
        <div class="account-name">${escapeHtml(account.account)}</div>
        <button class="delete-button" title="Remove account" aria-label="Remove ${escapeHtml(account.issuer)}">×</button>
      </div>
      <button class="code-button" title="Copy code">${formatCode(codeDetails?.code || '------')}</button>
      <div class="timer-row">
        <div class="timer-track"><div class="timer-fill" style="width:${percent}%"></div></div>
        <span>${secondsLeft}s</span>
      </div>
    `;

    item.querySelector('.delete-button').addEventListener('click', async () => {
      if (!confirm(`Remove ${account.issuer} (${account.account})?`)) return;
      await window.authenticator.removeAccount(account.id);
      await refresh();
    });

    item.querySelector('.code-button').addEventListener('click', async () => {
      const code = codes.get(account.id)?.code;
      if (!code) return;
      await navigator.clipboard.writeText(code);
      item.classList.add('copied');
      setTimeout(() => item.classList.remove('copied'), 900);
    });

    accountList.appendChild(item);
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  }[char]));
}

async function refresh() {
  accounts = await window.authenticator.listAccounts();
  const codeList = await window.authenticator.getCodes();
  codes = new Map(codeList.map((code) => [code.id, code]));
  renderAccounts();
}

function openReorderDialog() {
  reorderError.textContent = '';
  reorderDraft = accounts.map((account) => ({ ...account }));
  renderReorderDraft();
  reorderDialog.showModal();
}

function moveReorderItem(fromIndex, toIndex) {
  if (toIndex < 0 || toIndex >= reorderDraft.length) return;
  const [item] = reorderDraft.splice(fromIndex, 1);
  reorderDraft.splice(toIndex, 0, item);
  renderReorderDraft();
}

function renderReorderDraft() {
  reorderList.innerHTML = '';
  reorderSave.disabled = reorderDraft.length === 0;

  if (reorderDraft.length === 0) {
    reorderList.innerHTML = '<div class="scan-loading">No accounts to reorder.</div>';
    return;
  }

  reorderDraft.forEach((account, index) => {
    const row = document.createElement('div');
    row.className = 'reorder-row';
    row.innerHTML = `
      <div class="reorder-index">${index + 1}</div>
      <div class="reorder-name">
        <strong>${escapeHtml(account.issuer)}</strong>
        <span>${escapeHtml(account.account)}</span>
      </div>
      <div class="reorder-actions">
        <button title="Move to top" aria-label="Move ${escapeHtml(account.issuer)} to top">⇧</button>
        <button title="Move up" aria-label="Move ${escapeHtml(account.issuer)} up">↑</button>
        <button title="Move down" aria-label="Move ${escapeHtml(account.issuer)} down">↓</button>
        <button title="Move to bottom" aria-label="Move ${escapeHtml(account.issuer)} to bottom">⇩</button>
      </div>
    `;

    const [topButton, upButton, downButton, bottomButton] = row.querySelectorAll('button');
    topButton.disabled = index === 0;
    upButton.disabled = index === 0;
    downButton.disabled = index === reorderDraft.length - 1;
    bottomButton.disabled = index === reorderDraft.length - 1;
    topButton.addEventListener('click', () => moveReorderItem(index, 0));
    upButton.addEventListener('click', () => moveReorderItem(index, index - 1));
    downButton.addEventListener('click', () => moveReorderItem(index, index + 1));
    bottomButton.addEventListener('click', () => moveReorderItem(index, reorderDraft.length - 1));

    reorderList.appendChild(row);
  });
}

function openManualDialog() {
  manualError.textContent = '';
  manualForm.reset();
  manualDialog.showModal();
  document.querySelector('#issuer').focus();
}

async function decodeImage(dataUrl) {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();

  const context = qrCanvas.getContext('2d', { willReadFrequently: true });
  qrCanvas.width = image.naturalWidth;
  qrCanvas.height = image.naturalHeight;
  context.drawImage(image, 0, 0);
  const imageData = context.getImageData(0, 0, qrCanvas.width, qrCanvas.height);
  return jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'attemptBoth' });
}

async function collectQrMatches(kind) {
  const sources = await window.authenticator.getScreenSources();
  const matches = [];
  const seen = new Set();
  const prefix = kind === 'google' ? 'otpauth-migration://' : 'otpauth://';

  for (const source of sources) {
    const code = await decodeImage(source.thumbnail);
    if (!code?.data?.startsWith(prefix) || seen.has(code.data)) continue;
    seen.add(code.data);
    matches.push({ source, uri: code.data });
  }

  return matches;
}

async function scanScreens() {
  scanError.textContent = '';
  scanResults.innerHTML = '<div class="scan-loading">Looking for QR codes…</div>';
  scanDialog.showModal();

  try {
    const matches = await collectQrMatches('standard');

    scanResults.innerHTML = '';
    if (matches.length === 0) {
      scanError.textContent = 'No authenticator QR code found. Make sure the QR code is visible and large enough on screen.';
      return;
    }

    for (const match of matches) {
      const button = document.createElement('button');
      button.className = 'scan-result';
      button.innerHTML = `
        <img src="${match.source.thumbnail}" alt="">
        <span>Import from ${escapeHtml(match.source.name)}</span>
      `;
      button.addEventListener('click', async () => {
        try {
          await window.authenticator.addOtpUri(match.uri);
          scanDialog.close();
          await refresh();
        } catch (error) {
          scanError.textContent = error.message;
        }
      });
      scanResults.appendChild(button);
    }
  } catch (error) {
    scanResults.innerHTML = '';
    scanError.textContent = error.message || 'Unable to capture the screen.';
  }
}

function importKey(account) {
  return `${account.issuer}\n${account.account}\n${account.secret}`;
}

function resetImportState() {
  stagedImportAccounts = [];
  scannedImportPages = new Set();
  importBatchSize = null;
  importError.textContent = '';
  renderImportState();
}

function renderImportState() {
  const pageCount = scannedImportPages.size;
  const accountCount = stagedImportAccounts.length;
  const pageText = importBatchSize
    ? `${pageCount} of ${importBatchSize} QR pages scanned`
    : `${pageCount} QR page${pageCount === 1 ? '' : 's'} scanned`;
  importProgress.textContent = accountCount > 0
    ? `${pageText} · ${accountCount} account${accountCount === 1 ? '' : 's'} ready`
    : 'Scan each Google Authenticator export QR page.';

  importList.innerHTML = '';
  for (const account of stagedImportAccounts) {
    const row = document.createElement('div');
    row.className = 'import-account';
    row.innerHTML = `
      <div>
        <strong>${escapeHtml(account.issuer)}</strong>
        <span>${escapeHtml(account.account)}</span>
      </div>
      <small>${account.digits} digits</small>
    `;
    importList.appendChild(row);
  }

  importSave.disabled = stagedImportAccounts.length === 0;
}

async function scanGoogleImportPage() {
  importError.textContent = '';
  importScan.disabled = true;
  importScan.textContent = 'Scanning…';

  try {
    const matches = await collectQrMatches('google');
    if (matches.length === 0) {
      importError.textContent = 'No Google Authenticator export QR found. Keep the export QR visible on screen, then scan again.';
      return;
    }

    const knownAccounts = new Set(stagedImportAccounts.map(importKey));
    let addedPages = 0;
    let addedAccounts = 0;

    for (const match of matches) {
      const preview = await window.authenticator.previewGoogleMigration(match.uri);
      const pageKey = `${preview.batch.id ?? 'single'}:${preview.batch.index}`;
      importBatchSize = Math.max(importBatchSize || 1, preview.batch.size || 1);
      if (scannedImportPages.has(pageKey)) continue;

      scannedImportPages.add(pageKey);
      addedPages += 1;
      for (const account of preview.accounts) {
        const key = importKey(account);
        if (knownAccounts.has(key)) continue;
        stagedImportAccounts.push(account);
        knownAccounts.add(key);
        addedAccounts += 1;
      }
    }

    if (addedPages === 0) {
      importError.textContent = 'That QR page is already staged.';
    } else if (addedAccounts === 0) {
      importError.textContent = 'QR page scanned, but it did not contain new TOTP accounts.';
    }
  } catch (error) {
    importError.textContent = error.message || 'Unable to read the Google Authenticator export.';
  } finally {
    importScan.disabled = false;
    importScan.textContent = 'Scan QR page';
    renderImportState();
  }
}

manualForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  manualError.textContent = '';
  const formData = new FormData(manualForm);
  try {
    await window.authenticator.addManual(Object.fromEntries(formData.entries()));
    manualDialog.close();
    await refresh();
  } catch (error) {
    manualError.textContent = error.message;
  }
});

addButton.addEventListener('click', openManualDialog);
manualButton.addEventListener('click', openManualDialog);
scanButton.addEventListener('click', scanScreens);
searchInput.addEventListener('input', renderAccounts);
closeScan.addEventListener('click', () => scanDialog.close());
screenSettings.addEventListener('click', () => window.authenticator.openScreenSettings());
importButton.addEventListener('click', () => {
  importError.textContent = '';
  renderImportState();
  importDialog.showModal();
});
closeImport.addEventListener('click', () => importDialog.close());
importScan.addEventListener('click', scanGoogleImportPage);
importClear.addEventListener('click', resetImportState);
importSave.addEventListener('click', async () => {
  importError.textContent = '';
  try {
    const imported = await window.authenticator.importGoogleMigration(stagedImportAccounts);
    resetImportState();
    importDialog.close();
    await refresh();
    if (imported.length === 0) {
      alert('No new accounts were imported. They may already exist.');
    }
  } catch (error) {
    importError.textContent = error.message || 'Unable to import accounts.';
  }
});
reorderButton.addEventListener('click', openReorderDialog);
closeReorder.addEventListener('click', () => reorderDialog.close());
reorderSave.addEventListener('click', async () => {
  reorderError.textContent = '';
  try {
    accounts = await window.authenticator.reorderAccounts(reorderDraft.map((account) => account.id));
    reorderDialog.close();
    renderAccounts();
  } catch (error) {
    reorderError.textContent = error.message || 'Unable to save account order.';
  }
});
backupButton.addEventListener('click', () => {
  backupError.textContent = '';
  backupDialog.showModal();
});
closeBackup.addEventListener('click', () => backupDialog.close());
exportBackup.addEventListener('click', async () => {
  backupError.textContent = '';
  try {
    const result = await window.authenticator.exportBackup();
    if (!result.canceled) backupError.textContent = `Exported ${result.count} account${result.count === 1 ? '' : 's'}.`;
  } catch (error) {
    backupError.textContent = error.message || 'Unable to export logins.';
  }
});
importBackup.addEventListener('click', async () => {
  backupError.textContent = '';
  try {
    const result = await window.authenticator.importBackup();
    if (!result.canceled) {
      await refresh();
      backupError.textContent = `Imported ${result.imported.length} new account${result.imported.length === 1 ? '' : 's'}.`;
    }
  } catch (error) {
    backupError.textContent = error.message || 'Unable to import logins.';
  }
});

refresh();
setInterval(refresh, 1000);
