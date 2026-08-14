const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  fetchMetadata: (url) => ipcRenderer.invoke('metadata:fetch', url),
  fetchPlaylist: (url) => ipcRenderer.invoke('playlist:fetch', url),
  search: (platform, query, page = 1) => ipcRenderer.invoke('search:query', { platform, query, page }),
  downloadVideo: (payload) => ipcRenderer.invoke('download:start', payload),
  downloadThumbnail: (payload) => ipcRenderer.invoke('thumbnail:download', payload),
  cancelDownload: (id) => ipcRenderer.invoke('download:cancel', id),
  showInFolder: (filePath) => ipcRenderer.invoke('shell:showInFolder', filePath),
  openPath: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),
  windowControl: (action) => ipcRenderer.send('window:control', action),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setTiktokCookie: (cookie) => ipcRenderer.invoke('settings:setTiktokCookie', cookie),
  chooseDownloadFolder: () => ipcRenderer.invoke('settings:chooseDownloadFolder'),
  notifyReadyForUpdates: () => ipcRenderer.send('app:ready-for-updates'),
  checkYtDlpUpdate: () => ipcRenderer.invoke('ytdlp:checkForUpdates'),
  selectReportAttachment: () => ipcRenderer.invoke('report:selectAttachment'),
  sendReport: (payload) => ipcRenderer.invoke('report:send', payload),
  // ---------- Download Scheduler ----------
  scheduleDownload: (payload) => ipcRenderer.invoke('schedule:add', payload),
  getScheduledDownloads: () => ipcRenderer.invoke('schedule:list'),
  cancelScheduledDownload: (id) => ipcRenderer.invoke('schedule:cancel', id),
  updateScheduledDownload: (id, scheduledTime) => ipcRenderer.invoke('schedule:update', { id, scheduledTime }),
  onScheduleStarted: (callback) => {
    const listener = (_event, task) => callback(task);
    ipcRenderer.on('schedule:started', listener);
    return () => ipcRenderer.removeListener('schedule:started', listener);
  },
  onScheduleFinished: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('schedule:finished', listener);
    return () => ipcRenderer.removeListener('schedule:finished', listener);
  },
  // ---------- Debug Logs / Console ----------
  exportLogs: (content) => ipcRenderer.invoke('logs:export', content),
  onLogEntry: (callback) => {
    const listener = (_event, entry) => callback(entry);
    ipcRenderer.on('logs:entry', listener);
    return () => ipcRenderer.removeListener('logs:entry', listener);
  },
  onProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('download:progress', listener);
    return () => ipcRenderer.removeListener('download:progress', listener);
  },
  onUpdateStatus: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('update:status', listener);
    return () => ipcRenderer.removeListener('update:status', listener);
  },
  onClipboardUrl: (callback) => {
    const listener = (_event, url) => callback(url);
    ipcRenderer.on('clipboard:url-detected', listener);
    return () => ipcRenderer.removeListener('clipboard:url-detected', listener);
  },
  // ---------- Local Video → Audio Converter (100% offline) ----------
  selectVideoFile: () => ipcRenderer.invoke('converter:selectVideo'),
  probeVideoPath: (filePath) => ipcRenderer.invoke('converter:probePath', filePath),
  chooseConverterOutputFolder: () => ipcRenderer.invoke('converter:chooseOutputFolder'),
  convertLocalVideo: (payload) => ipcRenderer.invoke('converter:convert', payload),
  cancelConversion: (inputPath) => ipcRenderer.invoke('converter:cancel', inputPath),
  onConverterProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('converter:progress', listener);
    return () => ipcRenderer.removeListener('converter:progress', listener);
  },
  // ---------- App Auto-Updater (electron-updater + GitHub Releases) ----------
  onAppUpdateStatus: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('app-update:status', listener);
    return () => ipcRenderer.removeListener('app-update:status', listener);
  },
  quitAndInstallUpdate: () => ipcRenderer.send('app-update:quitAndInstall')
});
