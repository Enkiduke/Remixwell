// Electron main process: one window with the native Windows title-bar buttons over our own dark top bar, plus the
// native services the page needs: ffmpeg export, file dialogs, project files and streaming local media.
const { app, BrowserWindow, dialog, ipcMain, protocol, shell } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { probe, ExportJob, remuxForDecode, extractAudio, cleanupRemuxed } = require('./exporter.cjs');

const devServerUrl = process.env.VITE_DEV_SERVER_URL;

// Prefer the discrete GPU on laptops with two (rendering is GPU-bound).
app.commandLine.appendSwitch('force_high_performance_gpu');

// media://local/<encoded absolute path> streams a local file (with range requests, so video can seek).
protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } },
]);

const MIME = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.avif': 'image/avif',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.opus': 'audio/ogg',
};

async function serveMedia(request) {
  const url = new URL(request.url);
  const filePath = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const type = MIME[path.extname(filePath).toLowerCase()];
  if (!type) return new Response('Unsupported file type', { status: 415 });
  let stat;
  try { stat = await fsp.stat(filePath); } catch { return new Response('Not found', { status: 404 }); }
  const range = request.headers.get('range');
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' };
  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match && match[1] ? Number(match[1]) : 0;
    const end = match && match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
    if (start >= stat.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    const stream = Readable.toWeb(fs.createReadStream(filePath, { start, end }));
    return new Response(stream, { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': String(end - start + 1) } });
  }
  return new Response(Readable.toWeb(fs.createReadStream(filePath)), { status: 200, headers: { ...headers, 'Content-Length': String(stat.size) } });
}

// ------------------------------------------------------------------------------------------------ export

let job = null;

function registerIpc() {
  ipcMain.handle('export:probe', () => probe(process.resourcesPath));

  ipcMain.handle('export:choose', async (event, defaultName) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showSaveDialog(win, {
      title: 'Export video',
      defaultPath: path.join(app.getPath('videos'), `${defaultName || 'Remixwell video'}.mp4`),
      filters: [{ name: 'MP4 video', extensions: ['mp4'] }],
    });
    return result.canceled ? null : result.filePath;
  });

  ipcMain.handle('export:start', async (_event, options) => {
    if (job) { const old = job; job = null; await old.cancel(); }
    const info = await probe(process.resourcesPath);
    if (!info.ffmpeg) throw new Error('ffmpeg was not found. Install ffmpeg or place ffmpeg.exe in the app folder.');
    job = new ExportJob(info.ffmpeg, options);
    return true;
  });

  ipcMain.handle('export:frame', async (_event, bytes) => {
    if (!job) throw new Error('No export in progress');
    await job.writeFrame(bytes);
  });

  ipcMain.handle('export:finish', async () => {
    if (!job) throw new Error('No export in progress');
    const current = job;
    job = null;
    return current.finish();
  });

  ipcMain.handle('export:cancel', async () => { const current = job; job = null; await current?.cancel(); });
  ipcMain.handle('export:remux', (_event, filePath) => remuxForDecode(process.resourcesPath, filePath));
  ipcMain.handle('export:extractAudio', (_event, filePath, sampleRate) => extractAudio(process.resourcesPath, filePath, sampleRate));

  ipcMain.handle('shell:reveal', (_event, filePath) => shell.showItemInFolder(filePath));
  ipcMain.handle('shell:open', (_event, filePath) => shell.openPath(filePath));

  // ---------------------------------------------------------------------------------------------- projects

  ipcMain.handle('project:save', async (event, { json, filePath, name }) => {
    let target = filePath;
    if (!target) {
      const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
        title: 'Save project',
        defaultPath: path.join(app.getPath('documents'), `${name || 'Untitled video'}.remixwell`),
        filters: [{ name: 'Remixwell project', extensions: ['remixwell'] }],
      });
      if (result.canceled) return null;
      target = result.filePath;
    }
    await fsp.writeFile(target, json, 'utf8');
    return target;
  });

  ipcMain.handle('project:open', async (event) => {
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Open project',
      defaultPath: app.getPath('documents'),
      filters: [{ name: 'Remixwell project', extensions: ['remixwell'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const filePath = result.filePaths[0];
    return { filePath, json: await fsp.readFile(filePath, 'utf8') };
  });

  ipcMain.handle('project:read', async (_event, filePath) => {
    if (path.extname(filePath).toLowerCase() !== '.remixwell') throw new Error('Not a Remixwell project.');
    return { filePath, json: await fsp.readFile(filePath, 'utf8') };
  });

  ipcMain.handle('file:exists', (_event, filePath) => fs.existsSync(filePath));

  // "Locate…" for a missing media file: a file picker that starts on its old name, filtered to its kind.
  ipcMain.handle('media:locate', async (event, { name, kind, lastPath }) => {
    const exts = { image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'], video: ['mp4', 'm4v', 'mov', 'webm', 'mkv'], audio: ['wav', 'mp3', 'flac', 'ogg', 'm4a', 'aac', 'opus'] }[kind] ?? [];
    let dir = lastPath ? path.dirname(lastPath) : app.getPath('videos');
    while (!fs.existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
    const label = { image: 'Images', video: 'Videos', audio: 'Audio' }[kind] ?? 'Media';
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: `Locate ${name}`,
      defaultPath: path.join(dir, name),
      filters: [{ name: label, extensions: exts }, { name: 'All files', extensions: ['*'] }],
      properties: ['openFile'],
    });
    return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
  });
  ipcMain.handle('app:quit', () => app.quit());
}

// ------------------------------------------------------------------------------------------------ window

function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1100,
    minHeight: 680,
    backgroundColor: '#14141c',
    title: 'Remixwell',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#14141c', symbolColor: '#ececf4', height: 48 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Export keeps rendering when the window is in the background.
      backgroundThrottling: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  if (process.env.REMIXWELL_SELFTEST) {
    // Echo the page's console to stdout so the self-test can be followed from a terminal.
    win.webContents.on('console-message', (...args) => {
      const message = typeof args[0]?.message === 'string' ? args[0].message : args[2];
      if (message) process.stdout.write(`${message}
`);
    });
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  if (devServerUrl) void win.loadURL(devServerUrl);
  else void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  return win;
}

app.whenReady().then(() => {
  protocol.handle('media', serveMedia);
  registerIpc();
  void probe(process.resourcesPath); // warm the encoder probe so the Export panel opens instantly
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('will-quit', cleanupRemuxed);

app.on('window-all-closed', () => {
  void job?.cancel();
  if (process.platform !== 'darwin') app.quit();
});
