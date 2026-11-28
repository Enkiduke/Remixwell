// The bridge between the page and the main process. Native features (file paths, ffmpeg export) are added here as
// they land; for now it only tells the page it is running inside the desktop app.
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('remixwell', { desktop: true, platform: process.platform });
