const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('authenticator', {
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  getCodes: () => ipcRenderer.invoke('accounts:codes'),
  addManual: (details) => ipcRenderer.invoke('accounts:addManual', details),
  addOtpUri: (uri) => ipcRenderer.invoke('accounts:addOtpUri', uri),
  previewGoogleMigration: (uri) => ipcRenderer.invoke('accounts:previewGoogleMigration', uri),
  importGoogleMigration: (accounts) => ipcRenderer.invoke('accounts:importGoogleMigration', accounts),
  reorderAccounts: (ids) => ipcRenderer.invoke('accounts:reorder', ids),
  exportBackup: () => ipcRenderer.invoke('accounts:exportBackup'),
  importBackup: () => ipcRenderer.invoke('accounts:importBackup'),
  removeAccount: (id) => ipcRenderer.invoke('accounts:remove', id),
  getScreenSources: () => ipcRenderer.invoke('screen:getSources'),
  openScreenSettings: () => ipcRenderer.invoke('app:openScreenSettings')
});
