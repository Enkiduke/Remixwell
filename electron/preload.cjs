// The bridge between the page and the main process. Only these calls are exposed; the page never touches Node.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('remixwell', {
  desktop: true,
  platform: process.platform,
  selfTest: process.env.REMIXWELL_SELFTEST || null,
  selfTestOptions: process.env.REMIXWELL_SELFTEST_OPTS || null,
  /** Absolute path of a File the user picked or dropped (needed to save projects that reopen the same media). */
  pathForFile: (file) => {
    try { return webUtils.getPathForFile(file) || null; } catch { return null; }
  },
  fileExists: (filePath) => ipcRenderer.invoke('file:exists', filePath),
  locateFile: (args) => ipcRenderer.invoke('media:locate', args),
  export: {
    probe: () => ipcRenderer.invoke('export:probe'),
    choose: (defaultName) => ipcRenderer.invoke('export:choose', defaultName),
    start: (options) => ipcRenderer.invoke('export:start', options),
    frame: (bytes) => ipcRenderer.invoke('export:frame', bytes),
    finish: () => ipcRenderer.invoke('export:finish'),
    cancel: () => ipcRenderer.invoke('export:cancel'),
    remux: (filePath) => ipcRenderer.invoke('export:remux', filePath),
    extractAudio: (filePath, sampleRate) => ipcRenderer.invoke('export:extractAudio', filePath, sampleRate),
  },
  project: {
    save: (args) => ipcRenderer.invoke('project:save', args),
    open: () => ipcRenderer.invoke('project:open'),
    read: (filePath) => ipcRenderer.invoke('project:read', filePath),
  },
  reveal: (filePath) => ipcRenderer.invoke('shell:reveal', filePath),
  openPath: (filePath) => ipcRenderer.invoke('shell:open', filePath),
  quit: () => ipcRenderer.invoke('app:quit'),
});
