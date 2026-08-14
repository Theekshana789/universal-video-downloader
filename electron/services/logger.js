const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const LOG_DIR = () => path.join(app.getPath('userData'), 'logs');
const LOG_FILE = () => path.join(LOG_DIR(), 'app.log');
const MAX_LOG_BYTES = 2 * 1024 * 1024; // 2MB — rotate before it gets huge

function ensureLogDir() {
  const dir = LOG_DIR();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Appends a timestamped line to the rolling app log. Used for yt-dlp
 * run summaries, download failures, update-checker results, etc. so a
 * bug report has real context attached instead of just what the user
 * remembers to type.
 */
function logEvent(message) {
  try {
    ensureLogDir();
    const file = LOG_FILE();
    const line = `[${new Date().toISOString()}] ${message}\n`;

    if (fs.existsSync(file) && fs.statSync(file).size > MAX_LOG_BYTES) {
      fs.truncateSync(file, 0); // simple rotation: start fresh once it gets too big
    }
    fs.appendFileSync(file, line);
  } catch (err) {
    console.error('logger: failed to write log:', err);
  }
}

/** Returns the log file path, creating an empty file if none exists yet. */
function getLogFilePath() {
  ensureLogDir();
  const file = LOG_FILE();
  if (!fs.existsSync(file)) fs.writeFileSync(file, `[${new Date().toISOString()}] Log started\n`);
  return file;
}

module.exports = { logEvent, getLogFilePath };
