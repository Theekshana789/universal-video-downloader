const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { app } = require('electron');

/**
 * 100% offline. Resolves the same local ffmpeg binary the downloader
 * service already uses (bundled via ffmpeg-static / resources/bin) — no
 * network calls are ever made by this module.
 */
function resolveFfmpegPath() {
  const isPackaged = app.isPackaged;
  let ffmpegPath = require('ffmpeg-static');
  if (isPackaged) {
    const ffmpegName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    ffmpegPath = path.join(process.resourcesPath, 'bin', ffmpegName);
  }
  return ffmpegPath;
}

function ensureFfmpegExists() {
  const ffmpegPath = resolveFfmpegPath();
  if (!fs.existsSync(ffmpegPath)) {
    throw new Error(`ffmpeg binary not found at ${ffmpegPath}.`);
  }
  return ffmpegPath;
}

const SUPPORTED_VIDEO_EXTENSIONS = ['.mp4', '.mkv', '.avi', '.mov', '.webm', '.flv', '.m4v', '.wmv', '.ts'];

const AUDIO_FORMAT_CONFIG = {
  mp3: { ext: 'mp3', codec: 'libmp3lame', container: null, lossless: false },
  m4a: { ext: 'm4a', codec: 'aac', container: 'ipod', lossless: false },
  wav: { ext: 'wav', codec: 'pcm_s16le', container: null, lossless: true },
  flac: { ext: 'flac', codec: 'flac', container: null, lossless: true }
};

/**
 * Reads duration/size/format metadata for a local video file via
 * `ffmpeg -i` (no separate ffprobe binary required — ffmpeg itself prints
 * a stream/duration summary to stderr on a plain -i invocation, which is
 * enough for what the UI needs). Fully offline; only touches the local
 * filesystem and the local ffmpeg process.
 */
function probeVideo(filePath) {
  return new Promise((resolve, reject) => {
    let ffmpegPath;
    try {
      ffmpegPath = ensureFfmpegExists();
    } catch (err) {
      return reject(err);
    }

    if (!fs.existsSync(filePath)) {
      return reject(new Error('Selected file no longer exists.'));
    }

    const stat = fs.statSync(filePath);
    let stderr = '';
    const child = spawn(ffmpegPath, ['-hide_banner', '-i', filePath], { windowsHide: true });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    // ffmpeg always exits non-zero here since we gave it no -o target;
    // that's expected — we only care about the stderr metadata dump.
    child.on('close', () => {
      const durationMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}\.\d+)/);
      let durationSeconds = 0;
      if (durationMatch) {
        durationSeconds =
          parseInt(durationMatch[1], 10) * 3600 +
          parseInt(durationMatch[2], 10) * 60 +
          parseFloat(durationMatch[3]);
      }

      resolve({
        filePath,
        fileName: path.basename(filePath),
        fileSizeBytes: stat.size,
        durationSeconds
      });
    });

    child.on('error', (err) => reject(err));
  });
}

function buildOutputPath(inputPath, outDir, audioFormat) {
  const config = AUDIO_FORMAT_CONFIG[audioFormat];
  if (!config) throw new Error(`Unsupported audio format: ${audioFormat}`);

  const baseName = path.basename(inputPath, path.extname(inputPath));
  let candidate = path.join(outDir, `${baseName}.${config.ext}`);
  let counter = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(outDir, `${baseName} (${counter}).${config.ext}`);
    counter += 1;
  }
  return candidate;
}

/**
 * Converts a local video file to an audio file using the local ffmpeg
 * binary. Purely offline: input and output both live on the user's disk,
 * and ffmpeg is invoked as a local child process — nothing is uploaded or
 * fetched over the network.
 *
 * @param {Object} opts
 * @param {string} opts.inputPath - absolute path to the source video
 * @param {string} opts.outDir - destination folder for the audio file
 * @param {string} opts.audioFormat - 'mp3' | 'm4a' | 'wav' | 'flac'
 * @param {number} opts.bitrateKbps - 320 | 256 | 192 | 128 (ignored for lossless formats)
 * @param {number} [opts.durationSeconds] - used to compute % progress from ffmpeg's time= output
 * @param {(progress:{percent:number, currentSeconds:number}) => void} onProgress
 * @param {(level:string, message:string) => void} [onLog]
 */
function convertVideoToAudio({ inputPath, outDir, audioFormat, bitrateKbps, durationSeconds }, onProgress, onLog) {
  return new Promise((resolve, reject) => {
    let ffmpegPath;
    try {
      ffmpegPath = ensureFfmpegExists();
    } catch (err) {
      return reject(err);
    }

    const ext = path.extname(inputPath).toLowerCase();
    if (!SUPPORTED_VIDEO_EXTENSIONS.includes(ext)) {
      return reject(new Error(`Unsupported video format: ${ext || 'unknown'}`));
    }
    if (!fs.existsSync(inputPath)) {
      return reject(new Error('Selected video file no longer exists.'));
    }

    const config = AUDIO_FORMAT_CONFIG[audioFormat];
    if (!config) return reject(new Error(`Unsupported audio format: ${audioFormat}`));

    fs.mkdirSync(outDir, { recursive: true });
    const outputPath = buildOutputPath(inputPath, outDir, audioFormat);

    const args = ['-y', '-i', inputPath, '-vn'];

    if (config.lossless) {
      // WAV / FLAC: bitrate selector doesn't apply, just pick the codec.
      args.push('-acodec', config.codec);
    } else {
      args.push('-acodec', config.codec, '-ab', `${bitrateKbps}k`);
    }

    args.push('-ar', '44100', '-ac', '2');

    // Let ffmpeg use all available CPU threads — big win on 2GB+ files.
    args.push('-threads', String(Math.max(1, os.cpus().length)));

    if (config.container) args.push('-f', config.container);

    args.push(outputPath);

    onLog?.('INFO', `Starting conversion: ${path.basename(inputPath)} → ${audioFormat.toUpperCase()} @ ${config.lossless ? 'lossless' : bitrateKbps + 'kbps'}`);

    const child = spawn(ffmpegPath, args, { windowsHide: true });
    let stderrTail = '';
    let killedByUser = false;

    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderrTail = (stderrTail + text).slice(-4000);

      const timeMatch = text.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/);
      if (timeMatch && durationSeconds > 0) {
        const currentSeconds =
          parseInt(timeMatch[1], 10) * 3600 +
          parseInt(timeMatch[2], 10) * 60 +
          parseFloat(timeMatch[3]);
        const percent = Math.min(99.5, (currentSeconds / durationSeconds) * 100);
        onProgress?.({ percent, currentSeconds });
      }
    });

    child.on('error', (err) => {
      reject(err);
    });

    child.on('close', (code) => {
      if (killedByUser) {
        return reject(new Error('CANCELLED'));
      }
      if (code === 0) {
        onProgress?.({ percent: 100, currentSeconds: durationSeconds });
        onLog?.('SUCCESS', `Conversion complete: ${path.basename(outputPath)}`);
        resolve(outputPath);
      } else {
        onLog?.('ERROR', `ffmpeg exited with code ${code}: ${stderrTail.split('\n').slice(-5).join(' ')}`);
        reject(new Error(`ffmpeg failed (exit code ${code}). ${stderrTail.split('\n').filter(Boolean).slice(-1)[0] || ''}`));
      }
    });

    activeConversions.set(inputPath, {
      kill: () => {
        killedByUser = true;
        child.kill('SIGTERM');
      }
    });
  });
}

const activeConversions = new Map();

function cancelConversion(inputPath) {
  const entry = activeConversions.get(inputPath);
  if (!entry) return false;
  entry.kill();
  activeConversions.delete(inputPath);
  return true;
}

module.exports = {
  SUPPORTED_VIDEO_EXTENSIONS,
  AUDIO_FORMAT_CONFIG,
  probeVideo,
  convertVideoToAudio,
  cancelConversion
};
