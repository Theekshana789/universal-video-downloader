const { app, BrowserWindow, ipcMain, shell, Menu, Tray, Notification, dialog, nativeImage, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { autoUpdater } = require('electron-updater');

// Loads GMAIL_USER / GMAIL_APP_PASS from a local .env file (see
// .env.example). Safe to call even if .env is missing — it just no-ops.
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const downloader = require('./services/downloader');
const converter = require('./services/converter');
const settings = require('./services/settings');
const searchService = require('./services/searchService');
const updater = require('./services/updater');
const logger = require('./services/logger');
const mailer = require('./services/mailer');
const { startLocalServer } = require('./services/localServer');

const isDev = process.env.NODE_ENV === 'development';
let mainWindow = null;
let tray = null;
let isQuitting = false;

const TRAY_ICON_PATH = path.join(__dirname, '..', 'build', 'icon.ico');

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 780,
    minWidth: 860,
    minHeight: 600,
    frame: false,
    backgroundColor: '#0a0e1a',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  Menu.setApplicationMenu(null);

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    // Serve the built renderer over a real http://127.0.0.1 origin
    // instead of file://. YouTube's embedded player (and most other
    // embeds) reject file:// origins outright, which otherwise shows
    // as "Error 153 / Video player configuration error" only in the
    // packaged app.
    const distDir = path.join(__dirname, '..', 'dist');
    startLocalServer(distDir)
      .then(({ port }) => {
        mainWindow.loadURL(`http://127.0.0.1:${port}`);
      })
      .catch((err) => {
        console.error('Failed to start local server, falling back to file://', err);
        mainWindow.loadFile(path.join(distDir, 'index.html'));
      });
  }

  // Minimize-to-tray: intercept the native minimize and hide the window
  // instead, so the app keeps running quietly in the system tray rather
  // than sitting in the taskbar.
  mainWindow.on('minimize', (event) => {
    event.preventDefault();
    mainWindow.hide();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  const icon = nativeImage.createFromPath(TRAY_ICON_PATH);
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('Universal Video Downloader');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show App',
      click: () => {
        if (!mainWindow) {
          createWindow();
          return;
        }
        mainWindow.show();
        mainWindow.focus();
      }
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(contextMenu);

  // Double-click the tray icon as a shortcut for "Show App".
  tray.on('double-click', () => {
    if (!mainWindow) {
      createWindow();
      return;
    }
    mainWindow.show();
    mainWindow.focus();
  });
}

/**
 * Fires a native Windows notification. Wrapped defensively since
 * Notification.isSupported() can be false in some environments (e.g. no
 * notification server running) and this should never crash a download.
 */
function notify(title, body) {
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body, icon: TRAY_ICON_PATH });
    n.on('click', () => {
      if (!mainWindow) {
        createWindow();
        return;
      }
      mainWindow.show();
      mainWindow.focus();
    });
    n.show();
  } catch (err) {
    console.error('Failed to show notification:', err);
  }
}

function sendUpdateStatus(status) {
  mainWindow?.webContents.send('update:status', status);
}

// ---------- Debug Logs / Console ----------
//
// Pushes a structured log entry to the renderer's Logs tab and, for
// durability, also appends it to the existing rolling app.log via
// logger.logEvent — so a bug report already has full yt-dlp/ffmpeg output
// attached even if the user never opened the Logs tab. `source` is a free-
// form origin tag ('app' | 'yt-dlp' | 'ffmpeg') the renderer can use for
// filtering/formatting later; downloadId lets the renderer correlate a log
// line back to a specific queue item if needed.
function sendLogEntry(level, source, message, downloadId) {
  const entry = { timestamp: new Date().toISOString(), level, source, message, downloadId };
  mainWindow?.webContents.send('logs:entry', entry);
  logger.logEvent(`[${level}] [${source}]${downloadId ? ` [${downloadId}]` : ''} ${message}`);
}

// Runs on every app launch: checks GitHub for the latest yt-dlp release and,
// if the bundled binary is missing or out of date, downloads the new one
// and swaps it in automatically — no manual reinstall needed. Never blocks
// the UI and always resolves to a 'done' or 'error' state so the renderer's
// update banner can't get stuck.
async function checkForUpdates() {
  try {
    await updater.checkAndUpdateYtDlp(sendUpdateStatus);
  } catch (err) {
    sendUpdateStatus({ stage: 'error', message: `Could not check for yt-dlp updates: ${err.message || err}` });
  }
}

// ---------- App Auto-Updater (electron-updater + GitHub Releases) ----------
//
// Fully separate from the yt-dlp binary updater above. Checks GitHub
// Releases (configured via the "publish" block in package.json) for a
// newer packaged build of the app itself, and walks the renderer through
// available -> downloading -> downloaded via IPC events.

autoUpdater.autoDownload = false; // wait for the user's ack before pulling the update
autoUpdater.autoInstallOnAppQuit = true;

function sendAppUpdateStatus(payload) {
  mainWindow?.webContents.send('app-update:status', payload);
}

function setupAutoUpdater() {
  autoUpdater.on('checking-for-update', () => {
    sendAppUpdateStatus({ stage: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    sendAppUpdateStatus({ stage: 'available', version: info.version, releaseNotes: info.releaseNotes });
    // Now that the user will see the banner, start pulling the update in
    // the background so "Restart & Install" is ready as soon as they want it.
    autoUpdater.downloadUpdate().catch((err) => {
      sendAppUpdateStatus({ stage: 'error', message: err.message || 'Failed to download update.' });
    });
  });

  autoUpdater.on('update-not-available', () => {
    sendAppUpdateStatus({ stage: 'not-available' });
  });

  autoUpdater.on('download-progress', (progress) => {
    sendAppUpdateStatus({
      stage: 'downloading',
      percent: progress.percent,
      bytesPerSecond: progress.bytesPerSecond,
      transferred: progress.transferred,
      total: progress.total
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendAppUpdateStatus({ stage: 'downloaded', version: info.version });
  });

  autoUpdater.on('error', (err) => {
    sendAppUpdateStatus({ stage: 'error', message: err?.message || 'Auto-update check failed.' });
  });
}

function checkForAppUpdates() {
  if (!app.isPackaged) return; // electron-updater is a no-op / errors out in dev
  autoUpdater.checkForUpdates().catch((err) => {
    sendAppUpdateStatus({ stage: 'error', message: err.message || 'Could not check for updates.' });
  });
}

// ---------- Clipboard Auto-Detect ----------

// Matches links from the platforms this app supports. Kept intentionally
// permissive (host match only, not full URL validation) since yt-dlp itself
// is the real arbiter of whether a link is actually downloadable.
const CLIPBOARD_URL_PATTERN = new RegExp(
  '^https?://(www\\.)?(' +
    ['youtube\\.com', 'youtu\\.be', 'tiktok\\.com', 'vm\\.tiktok\\.com', 'instagram\\.com', 'facebook\\.com', 'fb\\.watch', 'twitter\\.com', 'x\\.com', 'vimeo\\.com'].join('|') +
    ')/\\S+$',
  'i'
);

let lastSeenClipboardText = '';
let clipboardPollTimer = null;

// Polls the system clipboard on an interval (Electron has no clipboard
// "change" event) and, whenever the copied text changes AND looks like a
// supported video/audio URL, notifies the renderer so it can offer an
// "Import" toast. Cheap: just a string read + regex test every 1.2s.
function startClipboardWatcher() {
  lastSeenClipboardText = clipboard.readText() || '';
  clipboardPollTimer = setInterval(() => {
    let text;
    try {
      text = clipboard.readText() || '';
    } catch {
      return;
    }
    if (!text || text === lastSeenClipboardText) return;
    lastSeenClipboardText = text;

    const candidate = text.trim();
    if (CLIPBOARD_URL_PATTERN.test(candidate)) {
      mainWindow?.webContents.send('clipboard:url-detected', candidate);
    }
  }, 1200);
}

function stopClipboardWatcher() {
  if (clipboardPollTimer) {
    clearInterval(clipboardPollTimer);
    clipboardPollTimer = null;
  }
}

// ---------- Download Scheduler ----------
//
// Scheduled tasks are plain objects persisted to a small JSON file in the
// userData dir (same pattern as settings.js), so they survive an app
// restart. A lightweight setInterval ticker — not an OS-level cron/Task
// Scheduler entry — checks every 15s for anything whose target time has
// arrived and fires it straight through downloader.downloadVideo, i.e. the
// exact same execution path as an instant "download:start" request.

function getScheduleFilePath() {
  return path.join(app.getPath('userData'), 'scheduled-downloads.json');
}

function loadScheduledTasks() {
  try {
    const raw = fs.readFileSync(getScheduleFilePath(), 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistScheduledTasks() {
  try {
    fs.mkdirSync(path.dirname(getScheduleFilePath()), { recursive: true });
    fs.writeFileSync(getScheduleFilePath(), JSON.stringify(scheduledTasks, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to save scheduled downloads:', err);
  }
}

// In-memory list, hydrated from disk on launch and re-saved on every
// add/cancel/edit/fire so the file on disk always mirrors the in-memory state.
let scheduledTasks = loadScheduledTasks();

// Ids currently mid-download so the ticker never fires the same task twice
// while it's still running (e.g. a slow download spanning multiple ticks).
const firingTaskIds = new Set();

function sendToRenderer(channel, payload) {
  mainWindow?.webContents.send(channel, payload);
}

// Runs one scheduled task. Reuses downloader.downloadVideo and the same
// progress/notification behavior as a manual download — the scheduler is
// just a timer wrapped around that existing execution path.
async function runScheduledTask(task) {
  firingTaskIds.add(task.id);
  sendToRenderer('schedule:started', task);
  notify('Scheduled download starting', task.title ? `"${task.title}" is starting now.` : 'A scheduled download is starting now.');
  sendLogEntry('INFO', 'app', `Scheduled download starting: ${task.title || task.url}`, task.id);

  try {
    const { downloadPath } = settings.loadSettings();
    const filePath = await downloader.downloadVideo(
      { ...task, outDir: downloadPath },
      (progress) => {
        sendToRenderer('download:progress', { id: task.id, ...progress });
      },
      (level, message) => sendLogEntry(level, 'yt-dlp', message, task.id)
    );
    notify('Scheduled download complete', task.title ? `"${task.title}" finished downloading.` : 'Your scheduled download finished.');
    sendLogEntry('SUCCESS', 'app', `Scheduled download complete: ${task.title || task.url}`, task.id);
    sendToRenderer('schedule:finished', { id: task.id, success: true, filePath });
  } catch (err) {
    const message = err.message === 'CANCELLED' ? 'Cancelled before it could run.' : downloader.explainYtDlpError(err);
    notify('Scheduled download failed', task.title ? `"${task.title}" failed: ${message}` : message);
    sendLogEntry('ERROR', 'app', `Scheduled download failed: ${message}`, task.id);
    sendToRenderer('schedule:finished', { id: task.id, success: false, error: message });
  } finally {
    firingTaskIds.delete(task.id);
    scheduledTasks = scheduledTasks.filter((t) => t.id !== task.id);
    persistScheduledTasks();
  }
}

// Checks every pending task against the current time. Tasks whose target
// time has already passed (e.g. the app was closed straight through the
// scheduled time) fire as soon as the app is next running, rather than
// being silently dropped.
function checkSchedules() {
  const now = Date.now();
  for (const task of scheduledTasks) {
    if (firingTaskIds.has(task.id)) continue;
    if (task.scheduledTime <= now) {
      runScheduledTask(task);
    }
  }
}

let scheduleCheckTimer = null;
function startScheduleChecker() {
  checkSchedules(); // catch anything already due right at launch
  scheduleCheckTimer = setInterval(checkSchedules, 15000);
}
function stopScheduleChecker() {
  if (scheduleCheckTimer) {
    clearInterval(scheduleCheckTimer);
    scheduleCheckTimer = null;
  }
}

app.whenReady().then(() => {
  createWindow();
  createTray();
  startClipboardWatcher();
  startScheduleChecker();
  setupAutoUpdater();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  stopClipboardWatcher();
  stopScheduleChecker();
});

app.on('window-all-closed', () => {
  // Don't quit here — the window is only ever "closed" (vs hidden to tray)
  // via the tray's Quit item, which already sets isQuitting and calls
  // app.quit() directly. This handler existing at all is mostly a safety
  // net for platforms without a persistent tray icon.
  if (process.platform !== 'darwin' && isQuitting) app.quit();
});

// ---------- IPC Handlers ----------

ipcMain.handle('metadata:fetch', async (_event, url) => {
  try {
    const data = await downloader.fetchMetadata(url);
    return { success: true, data };
  } catch (err) {
    return { success: false, error: downloader.explainYtDlpError(err) };
  }
});

ipcMain.handle('playlist:fetch', async (_event, url) => {
  try {
    const data = await downloader.fetchPlaylistMetadata(url);
    return { success: true, data };
  } catch (err) {
    return { success: false, error: downloader.explainYtDlpError(err) };
  }
});

ipcMain.handle('ytdlp:checkForUpdates', async () => {
  try {
    const result = await updater.checkAndUpdateYtDlp((status) => sendUpdateStatus(status));
    return { success: true, ...result };
  } catch (err) {
    const message = err.message || 'Could not check for yt-dlp updates.';
    sendUpdateStatus({ stage: 'error', message });
    return { success: false, error: message };
  }
});

ipcMain.handle('settings:setTiktokCookie', async (_event, cookie) => {
  return settings.setTiktokCookie(cookie);
});

ipcMain.handle('search:query', async (_event, { platform, query, page }) => {
  try {
    const results = await searchService.search(platform, query, page || 1);
    return { success: true, results };
  } catch (err) {
    return { success: false, error: err.message || 'Search failed. Please try again.' };
  }
});

ipcMain.handle('thumbnail:download', async (_event, payload) => {
  try {
    const { downloadPath } = settings.loadSettings();
    const filePath = await downloader.downloadThumbnail({ ...payload, outDir: downloadPath });
    return { success: true, filePath };
  } catch (err) {
    return { success: false, error: err.message || 'Failed to download thumbnail.' };
  }
});

ipcMain.handle('download:start', async (_event, payload) => {
  sendLogEntry('INFO', 'app', `Starting download: ${payload.title || payload.url}`, payload.id);
  try {
    const { downloadPath } = settings.loadSettings();
    const filePath = await downloader.downloadVideo(
      { ...payload, outDir: downloadPath },
      (progress) => {
        mainWindow?.webContents.send('download:progress', { id: payload.id, ...progress });
      },
      (level, message) => sendLogEntry(level, 'yt-dlp', message, payload.id)
    );
    notify('Download complete', payload.title ? `"${payload.title}" finished downloading.` : 'Your download finished.');
    sendLogEntry('SUCCESS', 'app', `Download complete: ${payload.title || payload.url}`, payload.id);
    return { success: true, filePath };
  } catch (err) {
    if (err.message === 'CANCELLED') {
      sendLogEntry('WARN', 'app', `Download cancelled: ${payload.title || payload.url}`, payload.id);
      return { success: false, cancelled: true, error: 'Download cancelled.' };
    }
    const message = downloader.explainYtDlpError(err);
    notify('Download failed', payload.title ? `"${payload.title}" failed: ${message}` : message);
    sendLogEntry('ERROR', 'app', `Download failed: ${message}`, payload.id);
    return { success: false, error: message };
  }
});

ipcMain.handle('download:cancel', async (_event, id) => {
  const cancelled = downloader.cancelDownload(id);
  return { success: cancelled };
});

// ---------- Local Video → Audio Converter (100% offline) ----------
//
// Everything here operates purely on local paths through the local ffmpeg
// binary (electron/services/converter.js). No network requests are ever
// made by this feature.

ipcMain.handle('converter:selectVideo', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select a video file',
    properties: ['openFile'],
    filters: [
      { name: 'Video Files', extensions: ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'm4v', 'wmv', 'ts'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });
  if (result.canceled || !result.filePaths.length) return null;

  const filePath = result.filePaths[0];
  try {
    const meta = await converter.probeVideo(filePath);
    return { success: true, ...meta };
  } catch (err) {
    return { success: false, error: err.message || 'Could not read video file.' };
  }
});

ipcMain.handle('converter:probePath', async (_event, filePath) => {
  try {
    const meta = await converter.probeVideo(filePath);
    return { success: true, ...meta };
  } catch (err) {
    return { success: false, error: err.message || 'Could not read video file.' };
  }
});

ipcMain.handle('converter:chooseOutputFolder', async () => {
  if (!mainWindow) return settings.loadSettings();
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    title: 'Choose an output folder'
  });
  if (result.canceled || !result.filePaths?.length) return { cancelled: true };
  return { cancelled: false, folder: result.filePaths[0] };
});

ipcMain.handle('converter:convert', async (_event, payload) => {
  const { inputPath, fileName, outDir, audioFormat, bitrateKbps, durationSeconds } = payload;
  const destinationFolder = outDir || settings.loadSettings().downloadPath;

  sendLogEntry('INFO', 'app', `Starting local conversion: ${fileName || inputPath}`);
  try {
    const outputPath = await converter.convertVideoToAudio(
      { inputPath, outDir: destinationFolder, audioFormat, bitrateKbps, durationSeconds },
      (progress) => {
        mainWindow?.webContents.send('converter:progress', { inputPath, ...progress });
      },
      (level, message) => sendLogEntry(level, 'ffmpeg', message)
    );
    notify('Conversion complete', `"${path.basename(outputPath)}" is ready.`);
    sendLogEntry('SUCCESS', 'app', `Conversion complete: ${outputPath}`);
    return { success: true, outputPath };
  } catch (err) {
    if (err.message === 'CANCELLED') {
      sendLogEntry('WARN', 'app', `Conversion cancelled: ${fileName || inputPath}`);
      return { success: false, cancelled: true, error: 'Conversion cancelled.' };
    }
    const message = err.message || 'Conversion failed.';
    notify('Conversion failed', message);
    sendLogEntry('ERROR', 'app', `Conversion failed: ${message}`);
    return { success: false, error: message };
  }
});

ipcMain.handle('converter:cancel', async (_event, inputPath) => {
  const cancelled = converter.cancelConversion(inputPath);
  return { success: cancelled };
});

// ---------- Scheduler IPC ----------

ipcMain.handle('schedule:add', async (_event, payload) => {
  const task = {
    id: payload.id || `sch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    url: payload.url,
    formatId: payload.formatId,
    isAudio: payload.isAudio,
    preset: payload.preset,
    audioFormat: payload.audioFormat,
    audioBitrate: payload.audioBitrate,
    title: payload.title,
    thumbnail: payload.thumbnail,
    qualityLabel: payload.qualityLabel,
    scheduledTime: payload.scheduledTime // epoch ms
  };
  if (!task.url || !task.scheduledTime) {
    return { success: false, error: 'A URL and scheduled time are required.' };
  }
  scheduledTasks.push(task);
  persistScheduledTasks();
  return { success: true, task };
});

ipcMain.handle('schedule:list', async () => {
  return scheduledTasks;
});

ipcMain.handle('schedule:cancel', async (_event, id) => {
  const existed = scheduledTasks.some((t) => t.id === id);
  if (!existed) return { success: false, error: 'Scheduled download not found.' };
  scheduledTasks = scheduledTasks.filter((t) => t.id !== id);
  persistScheduledTasks();
  return { success: true };
});

ipcMain.handle('schedule:update', async (_event, { id, scheduledTime }) => {
  const task = scheduledTasks.find((t) => t.id === id);
  if (!task) return { success: false, error: 'Scheduled download not found.' };
  if (firingTaskIds.has(id)) return { success: false, error: "This download is already starting and can't be rescheduled." };
  if (!scheduledTime) return { success: false, error: 'A valid time is required.' };
  task.scheduledTime = scheduledTime;
  persistScheduledTasks();
  return { success: true, task };
});

ipcMain.handle('settings:get', async () => {
  return settings.loadSettings();
});

ipcMain.handle('settings:chooseDownloadFolder', async () => {
  if (!mainWindow) return settings.loadSettings();
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    title: 'Choose a download folder'
  });
  if (result.canceled || !result.filePaths?.length) {
    return { ...settings.loadSettings(), cancelled: true };
  }
  const updated = settings.setDownloadPath(result.filePaths[0]);
  return { ...updated, cancelled: false };
});

ipcMain.handle('shell:showInFolder', async (_event, filePath) => {
  if (filePath) shell.showItemInFolder(filePath);
  return true;
});

ipcMain.handle('shell:openPath', async (_event, filePath) => {
  if (!filePath) return { success: false, error: 'No file path given.' };
  const result = await shell.openPath(filePath);
  // shell.openPath resolves to an error string on failure, '' on success.
  return result ? { success: false, error: result } : { success: true };
});

// Saves the renderer's current in-memory Logs tab buffer to a .log/.txt
// file the user picks via a native save dialog. The renderer sends the
// already-formatted text (timestamps + levels included) so main.js doesn't
// need to know anything about how the Logs tab renders entries.
ipcMain.handle('logs:export', async (_event, content) => {
  if (!mainWindow) return { success: false, error: 'No window available.' };
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Debug Logs',
    defaultPath: `uvd-logs-${new Date().toISOString().replace(/[:.]/g, '-')}.log`,
    filters: [
      { name: 'Log Files', extensions: ['log'] },
      { name: 'Text Files', extensions: ['txt'] }
    ]
  });
  if (result.canceled || !result.filePath) return { success: false, cancelled: true };
  try {
    fs.writeFileSync(result.filePath, content || '', 'utf-8');
    return { success: true, filePath: result.filePath };
  } catch (err) {
    return { success: false, error: err.message || 'Failed to export logs.' };
  }
});

ipcMain.on('window:control', (_event, action) => {
  if (!mainWindow) return;
  if (action === 'minimize') mainWindow.minimize();
  if (action === 'maximize') {
    mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize();
  }
  if (action === 'close') mainWindow.close();
});

// The renderer (React app) only mounts after its splash-screen animation
// finishes, which can be many seconds after the window itself loads. If we
// fired the yt-dlp update check on page-load like before, the 'update:status'
// event would arrive before the renderer's listener was even attached and
// the update banner would appear stuck on "Checking…" forever. Instead, the
// renderer tells us explicitly once it's mounted and ready to receive it.
ipcMain.on('app:ready-for-updates', () => {
  checkForUpdates();
  checkForAppUpdates();
});

// Renderer asks main to actually quit and install the already-downloaded
// app update (only valid once 'update-downloaded' has fired).
ipcMain.on('app-update:quitAndInstall', () => {
  isQuitting = true;
  autoUpdater.quitAndInstall();
});

// ---------- Report a Bug / Feedback ----------

// Native file picker for attaching a screenshot or log file to a report.
ipcMain.handle('report:selectAttachment', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select a screenshot or log file',
    properties: ['openFile'],
    filters: [
      { name: 'Images & Logs', extensions: ['png', 'jpg', 'jpeg', 'gif', 'txt', 'log'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

// Sends the report via Gmail SMTP, attaching the user's file plus the
// app's own rolling log for extra diagnostic context.
ipcMain.handle('report:send', async (_event, { issueType, description, filePath }) => {
  try {
    const logFilePath = logger.getLogFilePath();
    await mailer.sendReport({ issueType, description, filePath, logFilePath });
    logger.logEvent(`Report submitted — type: ${issueType}`);
    return { success: true };
  } catch (err) {
    console.error('Failed to send report:', err);
    return { success: false, error: err.message || 'Failed to send report.' };
  }
});
