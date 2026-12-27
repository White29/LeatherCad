const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('leatherCadDesktop', {
  open: () => ipcRenderer.invoke('document:open'),
  acceptOpen: token => ipcRenderer.invoke('document:accept-open', token),
  reset: () => ipcRenderer.invoke('document:reset'),
  save: (text, saveAs) => ipcRenderer.invoke('document:save', text, saveAs),
  recent: () => ipcRenderer.invoke('document:recent'),
  openRecent: id => ipcRenderer.invoke('document:open-recent', id)
});
