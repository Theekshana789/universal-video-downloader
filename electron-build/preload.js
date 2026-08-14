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
  }
});
