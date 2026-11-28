const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('floatViewStartup', {
  onProgress: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('A startup progress callback is required.');
    ipcRenderer.on('startup:progress', (_event, state) => callback(state));
  },
  onError: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('A startup error callback is required.');
    ipcRenderer.on('startup:error', (_event, message) => callback(message));
  },
  quit: () => ipcRenderer.invoke('startup:quit')
});
