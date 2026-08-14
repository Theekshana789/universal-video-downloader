const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const downloader = require('./downloader');

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  try {
    const raw = fs.readFileSync(getSettingsPath(), 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      downloadPath: parsed.downloadPath || downloader.getDownloadsDir(),
      tiktokCookie: parsed.tiktokCookie || ''
    };
  } catch {
    return { downloadPath: downloader.getDownloadsDir(), tiktokCookie: '' };
  }
}

function saveSettings(settings) {
  try {
    fs.mkdirSync(path.dirname(getSettingsPath()), { recursive: true });
    fs.writeFileSync(getSettingsPath(), JSON.stringify(settings, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to save settings:', err);
  }
  return settings;
}

function setDownloadPath(newPath) {
  const current = loadSettings();
  if (newPath && fs.existsSync(newPath)) {
    current.downloadPath = newPath;
    saveSettings(current);
  }
  return current;
}

function setTiktokCookie(cookie) {
  const current = loadSettings();
  current.tiktokCookie = (cookie || '').trim();
  saveSettings(current);
  return current;
}

module.exports = {
  loadSettings,
  saveSettings,
  setDownloadPath,
  setTiktokCookie
};
