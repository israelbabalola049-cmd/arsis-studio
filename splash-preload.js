// The only thing the intro window can do: tell the app it is ready, tell it about a skip, and hear when to start and leave.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('introBridge', {
  ready: () => ipcRenderer.send('intro:ready'),
  skip: () => ipcRenderer.send('intro:skip'),
  onStart: (cb) => ipcRenderer.once('intro:start', () => cb()),
  onLeave: (cb) => ipcRenderer.on('intro:leave', (e, quick) => cb(!!quick))
});
