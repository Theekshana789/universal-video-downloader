/**
 * Downloads the yt-dlp.exe and ffmpeg.exe binaries into resources/bin
 * so electron-builder can bundle them into the final Windows .exe.
 *
 * Run with: node scripts/fetch-binaries.js
 */
const https = require('https');
const fs = require('fs');
const path = require('path');

const BIN_DIR = path.join(__dirname, '..', 'resources', 'bin');
const YT_DLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const request = (u) => {
      https.get(u, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          request(res.headers.location);
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`Failed to download ${u}: ${res.statusCode}`));
          return;
        }
        const file = fs.createWriteStream(dest);
        res.pipe(file);
        file.on('finish', () => file.close(resolve));
      }).on('error', reject);
    };
    request(url);
  });
}

async function main() {
  fs.mkdirSync(BIN_DIR, { recursive: true });

  console.log('Downloading yt-dlp.exe ...');
  await download(YT_DLP_URL, path.join(BIN_DIR, 'yt-dlp.exe'));
  console.log('yt-dlp.exe saved to resources/bin');

  console.log('Copying ffmpeg.exe from ffmpeg-static ...');
  const ffmpegStaticPath = require('ffmpeg-static');
  fs.copyFileSync(ffmpegStaticPath, path.join(BIN_DIR, 'ffmpeg.exe'));
  console.log('ffmpeg.exe saved to resources/bin');

  console.log('\nAll binaries are ready in /resources/bin');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
