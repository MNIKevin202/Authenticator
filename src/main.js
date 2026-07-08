const { app, BrowserWindow, desktopCapturer, dialog, ipcMain, safeStorage, shell } = require('electron');
const path = require('path');
const Store = require('electron-store');
const crypto = require('crypto');
const fs = require('fs/promises');
const { autoUpdater } = require('electron-updater');

const store = new Store({ name: 'accounts' });

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 440,
    height: 720,
    minWidth: 380,
    minHeight: 560,
    show: false,
    title: 'Mac Authenticator',
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#101114',
    vibrancy: 'under-window',
    visualEffectState: 'active',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer/index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
}

app.whenReady().then(() => {
  createWindow();
  if (app.isPackaged) {
    autoUpdater.checkForUpdatesAndNotify().catch((error) => {
      console.error('Update check failed:', error);
    });
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

function encryptSecret(secret) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage is not available on this Mac right now.');
  }
  return safeStorage.encryptString(secret).toString('base64');
}

function decryptSecret(encrypted) {
  return safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
}

function normalizeSecret(secret) {
  return String(secret || '').replace(/\s+/g, '').replace(/-/g, '').toUpperCase();
}

function base32Encode(buffer) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const byte of buffer) {
    bits += byte.toString(2).padStart(8, '0');
  }

  let output = '';
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5).padEnd(5, '0');
    output += alphabet[parseInt(chunk, 2)];
  }
  return output;
}

function base32Decode(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = normalizeSecret(value).replace(/=+$/g, '');
  let bits = '';
  for (const char of clean) {
    const index = alphabet.indexOf(char);
    if (index === -1) throw new Error('Secret must be Base32 characters A-Z and 2-7.');
    bits += index.toString(2).padStart(5, '0');
  }

  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function generateTotp(secret, digits = 6, period = 30, algorithm = 'SHA1') {
  const counter = Math.floor(Date.now() / 1000 / period);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const hmacAlgorithm = `sha${String(algorithm).replace(/^SHA/i, '')}`.toLowerCase();
  const hmac = crypto.createHmac(hmacAlgorithm, base32Decode(secret)).update(counterBuffer).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const binary = ((hmac[offset] & 0x7f) << 24)
    | ((hmac[offset + 1] & 0xff) << 16)
    | ((hmac[offset + 2] & 0xff) << 8)
    | (hmac[offset + 3] & 0xff);
  return String(binary % (10 ** digits)).padStart(digits, '0');
}

function parseOtpAuthUri(input) {
  const uri = new URL(input);
  if (uri.protocol !== 'otpauth:' || uri.hostname !== 'totp') {
    throw new Error('Only otpauth://totp QR codes are supported.');
  }

  const params = uri.searchParams;
  const label = decodeURIComponent(uri.pathname.replace(/^\//, ''));
  const [labelIssuer, labelAccount] = label.includes(':') ? label.split(/:(.*)/, 2) : ['', label];

  return {
    issuer: params.get('issuer') || labelIssuer || 'Authenticator',
    account: labelAccount || label || 'Account',
    secret: normalizeSecret(params.get('secret')),
    digits: Number(params.get('digits') || 6),
    period: Number(params.get('period') || 30),
    algorithm: (params.get('algorithm') || 'SHA1').toUpperCase()
  };
}

function readVarint(buffer, state) {
  let shift = 0;
  let result = 0;

  while (state.offset < buffer.length) {
    const byte = buffer[state.offset];
    state.offset += 1;
    result += (byte & 0x7f) * (2 ** shift);
    if ((byte & 0x80) === 0) return result;
    shift += 7;
  }

  throw new Error('Invalid Google Authenticator export payload.');
}

function readLengthDelimited(buffer, state) {
  const length = readVarint(buffer, state);
  const end = state.offset + length;
  if (end > buffer.length) throw new Error('Invalid Google Authenticator export payload.');
  const value = buffer.subarray(state.offset, end);
  state.offset = end;
  return value;
}

function skipField(buffer, state, wireType) {
  if (wireType === 0) {
    readVarint(buffer, state);
    return;
  }
  if (wireType === 1) {
    state.offset += 8;
    return;
  }
  if (wireType === 2) {
    readLengthDelimited(buffer, state);
    return;
  }
  if (wireType === 5) {
    state.offset += 4;
    return;
  }
  throw new Error('Unsupported field in Google Authenticator export.');
}

function decodeOtpParameters(buffer) {
  const state = { offset: 0 };
  const otp = {};

  while (state.offset < buffer.length) {
    const tag = readVarint(buffer, state);
    const field = tag >> 3;
    const wireType = tag & 0x7;

    if (field === 1 && wireType === 2) {
      otp.secret = readLengthDelimited(buffer, state);
    } else if (field === 2 && wireType === 2) {
      otp.name = readLengthDelimited(buffer, state).toString('utf8');
    } else if (field === 3 && wireType === 2) {
      otp.issuer = readLengthDelimited(buffer, state).toString('utf8');
    } else if (field === 4 && wireType === 0) {
      otp.algorithm = readVarint(buffer, state);
    } else if (field === 5 && wireType === 0) {
      otp.digits = readVarint(buffer, state);
    } else if (field === 6 && wireType === 0) {
      otp.type = readVarint(buffer, state);
    } else if (field === 7 && wireType === 0) {
      otp.counter = readVarint(buffer, state);
    } else {
      skipField(buffer, state, wireType);
    }
  }

  return otp;
}

function parseGoogleMigrationUri(input) {
  const uri = new URL(input);
  if (uri.protocol !== 'otpauth-migration:' || uri.hostname !== 'offline') {
    throw new Error('This is not a Google Authenticator export QR code.');
  }

  const encoded = uri.searchParams.get('data');
  if (!encoded) throw new Error('Google Authenticator export is missing its payload.');

  const payload = Buffer.from(encoded, 'base64');
  const state = { offset: 0 };
  const accounts = [];
  const batch = { size: 1, index: 0, id: null };

  while (state.offset < payload.length) {
    const tag = readVarint(payload, state);
    const field = tag >> 3;
    const wireType = tag & 0x7;

    if (field === 1 && wireType === 2) {
      const otp = decodeOtpParameters(readLengthDelimited(payload, state));
      if (otp.type && otp.type !== 2) continue;
      if (!otp.secret?.length) continue;

      accounts.push({
        issuer: otp.issuer || 'Google Authenticator',
        account: otp.name || 'Imported account',
        secret: base32Encode(otp.secret),
        digits: otp.digits === 2 ? 8 : 6,
        period: 30,
        algorithm: {
          1: 'SHA1',
          2: 'SHA256',
          3: 'SHA512'
        }[otp.algorithm] || 'SHA1'
      });
    } else if (field === 3 && wireType === 0) {
      batch.size = readVarint(payload, state) || 1;
    } else if (field === 4 && wireType === 0) {
      batch.index = readVarint(payload, state) || 0;
    } else if (field === 5 && wireType === 0) {
      batch.id = readVarint(payload, state);
    } else {
      skipField(payload, state, wireType);
    }
  }

  return { accounts, batch };
}

function readAccounts() {
  return store.get('accounts', []);
}

function publicAccount(account) {
  return {
    id: account.id,
    issuer: account.issuer,
    account: account.account,
    digits: account.digits,
    period: account.period,
    algorithm: account.algorithm,
    createdAt: account.createdAt
  };
}

function exportableAccount(account) {
  return {
    issuer: account.issuer,
    account: account.account,
    secret: decryptSecret(account.secret),
    digits: account.digits,
    period: account.period,
    algorithm: account.algorithm
  };
}

function addAccount(details) {
  const account = {
    id: crypto.randomUUID(),
    issuer: String(details.issuer || 'Authenticator').trim(),
    account: String(details.account || 'Account').trim(),
    secret: encryptSecret(normalizeSecret(details.secret)),
    digits: Number(details.digits || 6),
    period: Number(details.period || 30),
    algorithm: String(details.algorithm || 'SHA1').toUpperCase(),
    createdAt: Date.now()
  };

  generateTotp(decryptSecret(account.secret), account.digits, account.period, account.algorithm);
  const accounts = readAccounts();
  accounts.unshift(account);
  store.set('accounts', accounts);
  return publicAccount(account);
}

function importAccounts(detailsList) {
  const existing = readAccounts();
  const known = new Set(existing.map((account) => {
    try {
      return `${account.issuer}\n${account.account}\n${decryptSecret(account.secret)}`;
    } catch {
      return `${account.issuer}\n${account.account}`;
    }
  }));
  const imported = [];

  for (const details of detailsList) {
    const key = `${String(details.issuer || 'Authenticator').trim()}\n${String(details.account || 'Account').trim()}\n${normalizeSecret(details.secret)}`;
    if (known.has(key)) continue;
    const account = {
      id: crypto.randomUUID(),
      issuer: String(details.issuer || 'Authenticator').trim(),
      account: String(details.account || 'Account').trim(),
      secret: encryptSecret(normalizeSecret(details.secret)),
      digits: Number(details.digits || 6),
      period: Number(details.period || 30),
      algorithm: String(details.algorithm || 'SHA1').toUpperCase(),
      createdAt: Date.now()
    };

    generateTotp(decryptSecret(account.secret), account.digits, account.period, account.algorithm);
    existing.unshift(account);
    imported.push(publicAccount(account));
    known.add(key);
  }

  store.set('accounts', existing);
  return imported;
}

async function exportAccountsToFile() {
  const accounts = readAccounts();
  if (accounts.length === 0) {
    throw new Error('There are no accounts to export yet.');
  }

  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Authenticator Backup',
    defaultPath: `mac-authenticator-backup-${new Date().toISOString().slice(0, 10)}.macauth.json`,
    filters: [
      { name: 'Mac Authenticator Backup', extensions: ['macauth.json', 'json'] }
    ]
  });

  if (canceled || !filePath) return { canceled: true, count: 0 };

  const backup = {
    format: 'com.kevinpoulos.maccauthenticator.backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    accounts: accounts.map(exportableAccount)
  };

  await fs.writeFile(filePath, `${JSON.stringify(backup, null, 2)}\n`, 'utf8');
  return { canceled: false, count: accounts.length, filePath };
}

async function importAccountsFromFile() {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Authenticator Backup',
    properties: ['openFile'],
    filters: [
      { name: 'Mac Authenticator Backup', extensions: ['macauth.json', 'json'] }
    ]
  });

  if (canceled || filePaths.length === 0) return { canceled: true, imported: [] };

  const raw = await fs.readFile(filePaths[0], 'utf8');
  const backup = JSON.parse(raw);
  if (backup.format !== 'com.kevinpoulos.maccauthenticator.backup' || !Array.isArray(backup.accounts)) {
    throw new Error('That file is not a Mac Authenticator backup.');
  }

  return {
    canceled: false,
    imported: importAccounts(backup.accounts)
  };
}

function reorderAccounts(ids) {
  const requestedIds = Array.isArray(ids) ? ids : [];
  const accounts = readAccounts();
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const reordered = [];
  const used = new Set();

  for (const id of requestedIds) {
    const account = byId.get(id);
    if (!account || used.has(id)) continue;
    reordered.push(account);
    used.add(id);
  }

  for (const account of accounts) {
    if (!used.has(account.id)) reordered.push(account);
  }

  store.set('accounts', reordered);
  return reordered.map(publicAccount);
}

ipcMain.handle('accounts:list', () => readAccounts().map(publicAccount));

ipcMain.handle('accounts:codes', () => {
  const now = Math.floor(Date.now() / 1000);
  return readAccounts().map((account) => {
    const period = Number(account.period || 30);
    const secondsLeft = period - (now % period);
    return {
      id: account.id,
      code: generateTotp(decryptSecret(account.secret), account.digits, period, account.algorithm),
      secondsLeft,
      period
    };
  });
});

ipcMain.handle('accounts:addManual', (_event, details) => addAccount(details));

ipcMain.handle('accounts:addOtpUri', (_event, uri) => addAccount(parseOtpAuthUri(uri)));

ipcMain.handle('accounts:previewGoogleMigration', (_event, uri) => parseGoogleMigrationUri(uri));

ipcMain.handle('accounts:importGoogleMigration', (_event, accounts) => importAccounts(accounts));

ipcMain.handle('accounts:reorder', (_event, ids) => reorderAccounts(ids));

ipcMain.handle('accounts:exportBackup', () => exportAccountsToFile());

ipcMain.handle('accounts:importBackup', () => importAccountsFromFile());

ipcMain.handle('accounts:remove', (_event, id) => {
  store.set('accounts', readAccounts().filter((account) => account.id !== id));
});

ipcMain.handle('screen:getSources', async () => {
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 2200, height: 1400 }
  });

  return sources.map((source) => ({
    id: source.id,
    name: source.name,
    thumbnail: source.thumbnail.toDataURL()
  }));
});

ipcMain.handle('app:openScreenSettings', () => {
  shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
});
