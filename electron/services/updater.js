const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const downloader = require('./downloader');

const REPO = 'yt-dlp/yt-dlp';
const GITHUB_API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;

/**
 * Fetches JSON from GitHub's API. GitHub requires a User-Agent header on
 * every request or it responds 403, so that's set explicitly here.
 */
function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { headers: { 'User-Agent': 'universal-video-downloader-app', Accept: 'application/vnd.github+json' } },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`GitHub API request failed (HTTP ${res.statusCode}).`));
          return;
        }
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')));
          } catch (err) {
            reject(err);
          }
        });
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('GitHub API request timed out.')));
  });
}

/** Downloads a URL straight to disk, following redirects (release assets are
 * served from a redirecting CDN URL). */
function downloadToFile(url, destPath, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'universal-video-downloader-app' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
        res.resume();
        downloadToFile(res.headers.location, destPath, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Failed to download yt-dlp (HTTP ${res.statusCode}).`));
        return;
      }
      const fileStream = fs.createWriteStream(destPath);
      res.pipe(fileStream);
      fileStream.on('finish', () => fileStream.close(() => resolve()));
      fileStream.on('error', reject);
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(120000, () => req.destroy(new Error('yt-dlp download timed out.')));
  });
}

function assetNameForPlatform() {
  if (process.platform === 'win32') return 'yt-dlp.exe';
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  return 'yt-dlp'; // linux
}

async function getLocalVersion(ytDlpPath) {
  try {
    if (!fs.existsSync(ytDlpPath)) return null;
    const YTDlpWrap = require('yt-dlp-wrap').default;
    const wrap = new YTDlpWrap(ytDlpPath);
    const version = await wrap.getVersion();
    return (version || '').trim() || null;
  } catch {
    // Binary exists but wouldn't run (corrupt download, wrong arch, etc.) —
    // treat that the same as "missing" so the update below repairs it.
    return null;
  }
}

/**
 * Checks GitHub for the latest yt-dlp release and, if the bundled binary is
 * missing or out of date, downloads the new one and swaps it in. Reports
 * progress via onStatus({ stage, message }) so the renderer's existing
 * "Checking for yt-dlp updates…" banner can show real progress instead of
 * just confirming the old binary still launches.
 */
async function checkAndUpdateYtDlp(onStatus) {
  const emit = (stage, message) => onStatus?.({ stage, message });

  emit('checking', 'Checking for yt-dlp updates…');

  const { ytDlpPath } = downloader.resolveBinaryPaths();

  let localVersion;
  let release;
  try {
    [localVersion, release] = await Promise.all([getLocalVersion(ytDlpPath), fetchJson(GITHUB_API_URL)]);
  } catch (err) {
    emit(
      'error',
      localVersion === undefined
        ? `Could not check for yt-dlp updates (no internet? ${err.message || err})`
        : `Could not check for yt-dlp updates: ${err.message || err}`
    );
    return { updated: false };
  }

  const latestVersion = (release.tag_name || '').trim();
  if (!latestVersion) {
    emit('error', 'Could not check for yt-dlp updates (no release info returned).');
    return { updated: false };
  }

  if (localVersion && localVersion === latestVersion) {
    emit('done', `yt-dlp is up to date (${localVersion}).`);
    return { updated: false, version: localVersion };
  }

  const assetName = assetNameForPlatform();
  const asset = (release.assets || []).find((a) => a.name === assetName);
  if (!asset) {
    emit('error', `Could not find a "${assetName}" file in the latest yt-dlp release.`);
    return { updated: false };
  }

  emit(
    'checking',
    localVersion ? `Updating yt-dlp ${localVersion} → ${latestVersion}…` : `Downloading yt-dlp ${latestVersion}…`
  );

  const tmpPath = path.join(os.tmpdir(), `${assetName}.download-${Date.now()}`);
  try {
    await downloadToFile(asset.browser_download_url, tmpPath);
    fs.mkdirSync(path.dirname(ytDlpPath), { recursive: true });
    fs.copyFileSync(tmpPath, ytDlpPath);
    if (process.platform !== 'win32') fs.chmodSync(ytDlpPath, 0o755);
    downloader.resetYtDlpInstance();
    emit('done', `yt-dlp updated to ${latestVersion}.`);
    return { updated: true, version: latestVersion };
  } catch (err) {
    emit('error', `yt-dlp update failed: ${err.message || err}`);
    return { updated: false };
  } finally {
    fs.unlink(tmpPath, () => {});
  }
}

module.exports = { checkAndUpdateYtDlp };
