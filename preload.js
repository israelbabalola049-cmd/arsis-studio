const { contextBridge, ipcRenderer, webUtils } = require('electron');

// The app window is not allowed to touch your computer directly.
// This file hands it a small set of buttons it can press, and nothing else.
contextBridge.exposeInMainWorld('arsis', {
  // where is this video file on the disk? (FFmpeg needs the path to get the sound)
  getPathForFile: (file) => webUtils.getPathForFile(file),

  // the frame rate of a video file
  fps: (path) => ipcRenderer.invoke('media:fps', path),

  // how loud is this part of a video? ({ path, start, dur } -> { ok, lufs })
  loudness: (req) => ipcRenderer.invoke('audio:loudness', req),

  // the soundtrack of sound effects, as WAV bytes -> { path } (a file for FFmpeg to read) or { error }
  saveSoundTrack: (bytes) => ipcRenderer.invoke('export:tempAudio', bytes),

  exportStart: (opts) => ipcRenderer.invoke('export:start', opts),
  exportFrame: (bytes) => ipcRenderer.invoke('export:frame', bytes),
  exportFinish: () => ipcRenderer.invoke('export:finish'),
  exportCancel: () => ipcRenderer.invoke('export:cancel'),
  showInFolder: (file) => ipcRenderer.invoke('export:show', file)
});
