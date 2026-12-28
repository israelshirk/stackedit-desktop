const { contextBridge, ipcRenderer } = require('electron');

// The only surface exposed to the page. Keep it minimal: no generic IPC access.
contextBridge.exposeInMainWorld('desktop', {
  exportPdf: ({ html, name, options }) => ipcRenderer.invoke('pdf:export', { html, name, options }),
  saveFile: ({ name, extension, text }) => ipcRenderer.invoke('file:save', { name, extension, text }),
  ready: () => ipcRenderer.send('app:ready'),
  onCommand: callback => ipcRenderer.on('app:command', (event, name, payload) => { callback(name, payload); }),
  onFlush: callback => ipcRenderer.on('app:flush', async () => {
    let error = null;
    try {
      await callback();
    } catch (err) {
      error = String((err && err.message) || err);
    }
    ipcRenderer.send('app:flushed', error);
  }),
});
