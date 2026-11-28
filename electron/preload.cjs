// The bridge between the page and the main process. Only these calls are exposed; the page never touches Node.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('remixwell', {
  desktop: true,
  platform: process.platform,
  selfTest: process.env.REMIXWELL_SELFTEST || null,
  /** Absolute path of a File the user picked or dropped (needed to save projects that reopen the same media). */
  pathForFile: (file) => {
    try { return webUtils.getPathForFile(file) || null; } catch { return null; }
  },
  fileExists: (filePath) => ipcRenderer.invoke('file:exists', filePath),
  export: {
    probe: () => ipcRenderer.invoke('export:probe'),
    choose: (defaultName) => ipcRenderer.invoke('export:choose', defaultName),
    start: (options) => ipcRenderer.invoke('export:start', options),
    frame: (bytes) => ipcRenderer.invoke('export:frame', bytes),
    finish: () => ipcRenderer.invoke('export:finish'),
    cancel: () => ipcRenderer.invoke('export:cancel'),
  },
  project: {
    save: (args) => ipcRenderer.invoke('project:save', args),
    open: () => ipcRenderer.invoke('project:open'),
  },
  reveal: (filePath) => ipcRenderer.invoke('shell:reveal', filePath),
  openPath: (filePath) => ipcRenderer.invoke('shell:open', filePath),
  quit: () => ipcRenderer.invoke('app:quit'),
});
