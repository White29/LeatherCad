const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('leatherCadDesktop', {
  onCloseRequest: callback => {
    const listener = () => callback();
    ipcRenderer.on('window:close-request', listener);
    ipcRenderer.send('window:close-handler-ready');
    return () => ipcRenderer.removeListener('window:close-request', listener);
  },
  approveClose: () => ipcRenderer.send('window:approve-close'),
  open: () => ipcRenderer.invoke('document:open'),
  acceptOpen: token => ipcRenderer.invoke('document:accept-open', token),
  reset: () => ipcRenderer.invoke('document:reset'),
  save: (text, saveAs) => ipcRenderer.invoke('document:save', text, saveAs),
  recent: () => ipcRenderer.invoke('document:recent'),
  createProject: (name, text) => ipcRenderer.invoke('document:create-project', name, text),
  revealRecent: id => ipcRenderer.invoke('document:reveal-recent', id),
  openRecent: id => ipcRenderer.invoke('document:open-recent', id)
});
