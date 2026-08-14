const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');
const http = require('http');
const { app } = require('electron');
const YTDlpWrap = require('yt-dlp-wrap').default;

/**
 * Resolves the correct yt-dlp and ffmpeg binary paths for both
 * development (node_modules / resources/bin) and the packaged app
 * (process.resourcesPath/bin), on Windows.
 */
function resolveBinaryPaths() {
  const isPackaged = app.isPackaged;
  const platformBinaryName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';

  const ytDlpPath = isPackaged
    ? path.join(process.resourcesPath, 'bin', platformBinaryName)
    : path.join(__dirname, '..', '..', 'resources', 'bin', platformBinaryName);

  let ffmpegPath = require('ffmpeg-static');
  if (isPackaged) {
    // ffmpeg-static's returned path lives inside asar in dev; in prod we
    // copy it next to yt-dlp under resources/bin via extraResources.
    const ffmpegName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    ffmpegPath = path.join(process.resourcesPath, 'bin', ffmpegName);
  }

  return { ytDlpPath, ffmpegPath };
}

let ytDlpWrapInstance = null;

function getYtDlp() {
  if (!ytDlpWrapInstance) {
    const { ytDlpPath } = resolveBinaryPaths();
    if (!fs.existsSync(ytDlpPath)) {
      throw new Error(
        `yt-dlp binary not found at ${ytDlpPath}. See README "Bundling Binaries" step.`
      );
    }
    ytDlpWrapInstance = new YTDlpWrap(ytDlpPath);
  }
  return ytDlpWrapInstance;
}

// Called after the updater swaps in a new yt-dlp binary, so the next call
// re-resolves it instead of continuing to use a stale cached wrapper.
function resetYtDlpInstance() {
  ytDlpWrapInstance = null;
}

function detectPlatform(url) {
  const u = url.toLowerCase();
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'YouTube';
  if (u.includes('tiktok.com')) return 'TikTok';
  if (u.includes('instagram.com')) return 'Instagram';
  if (u.includes('twitter.com') || u.includes('x.com')) return 'X / Twitter';
  if (u.includes('facebook.com')) return 'Facebook';
  return 'Web';
}

// IMPORTANT: don't force a specific --extractor-args youtube:player_client=
// list here. yt-dlp's own default client selection is actively maintained
// and updates constantly as YouTube changes its side; a hardcoded client
// order (e.g. forcing "tv" as a fallback) goes stale fast and can pin
// extraction onto a client YouTube has since started flagging as
// DRM-protected — which is exactly what was happening. Passing no
// --extractor-args at all and letting yt-dlp pick is what works reliably.
function youtubeExtractorArgs(_url) {
  return [];
}

function bytesToLabel(bytes) {
  if (!bytes) return null;
  const mb = bytes / (1024 * 1024);
  if (mb > 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

/**
 * Quality presets used for the simplified dropdown in the UI (single-video
 * downloads still use the exact per-resolution format IDs probed by
 * fetchMetadata; these presets are for playlist/batch downloads, where
 * probing every single entry up front would be slow).
 */
const QUALITY_PRESETS = {
  best: { id: 'best', label: 'Best Quality (4K/1080p)', isAudio: false },
  '1080p': { id: '1080p', label: '1080p', isAudio: false },
  '720p': { id: '720p', label: '720p', isAudio: false },
  audio: { id: 'audio', label: 'Audio Only (MP3)', isAudio: true }
};

function formatArgsForPreset(preset) {
  switch (preset) {
    case 'audio':
      return { audio: true, formatArgs: [] };
    case '1080p':
      return { audio: false, formatArgs: ['-f', 'bv*[height<=1080]+ba/b[height<=1080]'] };
    case '720p':
      return { audio: false, formatArgs: ['-f', 'bv*[height<=720]+ba/b[height<=720]'] };
    case 'best':
    default:
      return { audio: false, formatArgs: ['-f', 'bv*+ba/b'] };
  }
}

/**
 * Cheap heuristic — good enough to decide whether to run the (slower)
 * flat-playlist listing instead of a single-video probe. yt-dlp itself is
 * the source of truth either way since fetchPlaylistMetadata falls back
 * gracefully if the URL turns out to only have one entry.
 */
// Supported HQ audio extraction options for the "Audio Only" download path.
// WAV is lossless (PCM), so it has no meaningful bitrate — the UI hides the
// bitrate selector for it and no --audio-quality flag is passed.
const AUDIO_FORMATS = ['mp3', 'm4a', 'wav'];
const AUDIO_BITRATES = ['320', '192', '128'];

/**
 * Builds the ffmpeg-facing yt-dlp args for HQ audio extraction. Bitrate is
 * passed as an explicit "<n>K" value (e.g. "320K") rather than yt-dlp's 0-10
 * VBR quality scale, so the requested bitrate (320/192/128kbps) is applied
 * as an exact CBR target instead of an approximate VBR band.
 */
function audioExtractionArgs(audioFormat, audioBitrate) {
  const fmt = AUDIO_FORMATS.includes(audioFormat) ? audioFormat : 'mp3';
  const args = ['-x', '--audio-format', fmt];
  if (fmt !== 'wav') {
    const bitrate = AUDIO_BITRATES.includes(String(audioBitrate)) ? String(audioBitrate) : '320';
    args.push('--audio-quality', `${bitrate}K`);
  }
  return { args, ext: fmt };
}

function looksLikePlaylistUrl(url) {
  return /[?&]list=/i.test(url) || /\/(playlist|sets)\//i.test(url);
}

/**
 * Lists every video in a playlist using --flat-playlist (fast — no per-
 * video network round trip). Used to populate the "Playlist & Batch
 * Downloading" UI; each entry's exact formats are only probed later, at
 * actual download time, using the chosen quality preset.
 */
async function fetchPlaylistMetadata(url) {
  const ytDlp = getYtDlp();
  const args = [url, '--flat-playlist', '--dump-json', '--no-warnings', ...youtubeExtractorArgs(url)];
  const stdout = await ytDlp.execPromise(args);

  const entries = stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .map((d) => ({
      id: d.id,
      url: d.url || d.webpage_url || `https://www.youtube.com/watch?v=${d.id}`,
      title: d.title || 'Untitled video',
      uploader: d.uploader || d.channel || 'Unknown',
      duration: d.duration || 0,
      thumbnail:
        d.thumbnail ||
        (Array.isArray(d.thumbnails) && d.thumbnails.length ? d.thumbnails[d.thumbnails.length - 1].url : '')
    }));

  return {
    isPlaylist: entries.length > 1,
    originalUrl: url,
    platform: detectPlatform(url),
    playlistTitle: entries.length > 1 ? 'Playlist' : entries[0]?.title || 'Video',
    formats: Object.values(QUALITY_PRESETS),
    entries
  };
}

/**
 * Fetches metadata (title, thumbnail, duration, available formats)
 * for a given URL using `yt-dlp --dump-json`.
 */
async function fetchMetadata(url) {
  if (looksLikePlaylistUrl(url)) {
    const playlist = await fetchPlaylistMetadata(url);
    if (playlist.isPlaylist) return playlist;
    // Fell through to a single entry (e.g. a "watch?v=...&list=..." link
    // that only resolves to one video) — fetch it the normal, richer way.
  }

  const ytDlp = getYtDlp();
  // No explicit -f here — let yt-dlp use its own default format selection
  // for --dump-json. Forcing a format was fighting yt-dlp's own (constantly
  // updated) client/format logic and contributed to spurious DRM failures.
  const args = [url, ...youtubeExtractorArgs(url)];
  const raw = await ytDlp.getVideoInfo(args);

  const videoFormats = (raw.formats || [])
    .filter((f) => f.vcodec && f.vcodec !== 'none' && f.height)
    .reduce((acc, f) => {
      // Keep the best entry per resolution height
      const existing = acc.find((x) => x.height === f.height);
      if (!existing || (f.tbr || 0) > (existing._tbr || 0)) {
        return [
          ...acc.filter((x) => x.height !== f.height),
          { ...f, _tbr: f.tbr || 0 }
        ];
      }
      return acc;
    }, [])
    .sort((a, b) => b.height - a.height)
    .slice(0, 5)
    .map((f, idx) => ({
      id: f.format_id,
      label: `${f.height}p${f.fps && f.fps > 30 ? f.fps : ''} MP4`,
      sizeLabel: bytesToLabel(f.filesize || f.filesize_approx),
      isAudio: false,
      recommended: idx === 0
    }));

  const formats = [
    ...videoFormats,
    {
      id: 'bestaudio/best',
      label: 'MP3 (Audio only)',
      sizeLabel: null,
      isAudio: true,
      recommended: false
    }
  ];

  return {
    originalUrl: url,
    title: raw.title || 'Untitled video',
    uploader: raw.uploader || raw.channel || 'Unknown',
    duration: raw.duration || 0,
    thumbnail: raw.thumbnail || (raw.thumbnails?.[raw.thumbnails.length - 1]?.url ?? ''),
    streamUrl: raw.url || raw.formats?.find((f) => f.url && f.vcodec !== 'none')?.url || '',
    platform: detectPlatform(url),
    formats: formats.length ? formats : [{ id: 'best', label: 'Best available', isAudio: false, recommended: true }]
  };
}

function getDownloadsDir() {
  const dir = app.getPath('downloads');
  return dir || path.join(os.homedir(), 'Downloads');
}

function sanitizeFilename(name) {
  return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '').trim().slice(0, 150) || 'video';
}

// Tracks currently running yt-dlp child processes, keyed by the renderer-
// generated download id, so each queued item can be cancelled independently.
const activeProcs = new Map(); // id -> { proc, cancelled }

/**
 * Downloads (and if needed, merges + transcodes with ffmpeg) the chosen
 * format, reporting progress via the onProgress callback. `id` identifies
 * this specific queue entry so progress/cancel can be routed correctly
 * when multiple downloads exist in the renderer's queue.
 *
 * Accepts EITHER:
 *   - `formatId` (+ `isAudio`) — an exact format id from fetchMetadata's
 *     per-resolution probe, used for single-video downloads.
 *   - `preset` — one of QUALITY_PRESETS' keys ('best' | '1080p' | '720p' |
 *     'audio'), used for playlist/batch downloads where probing every
 *     entry's exact formats up front isn't practical.
 */
/**
 * Cheap heuristic classification of a raw yt-dlp/ffmpeg output line into a
 * severity level for the Logs/Console tab. yt-dlp interleaves its own
 * status lines with ffmpeg's on stdout/stderr depending on verbosity, so
 * this looks at line content rather than trying to track which process
 * "owns" a given stream.
 */
function classifyLogLine(line, stream) {
  if (/\berror\b/i.test(line)) return 'ERROR';
  if (/\bwarning\b/i.test(line)) return 'WARN';
  if (stream === 'stderr') return 'ERROR';
  if (/100%|has already been downloaded|merging formats into|\[ffmpeg\]|\[merger\]/i.test(line)) return 'SUCCESS';
  return 'INFO';
}

function downloadVideo({ id, url, formatId, isAudio, preset, audioFormat, audioBitrate, title, outDir }, onProgress, onLog) {
  return new Promise((resolve, reject) => {
    const ytDlp = getYtDlp();
    const { ffmpegPath } = resolveBinaryPaths();
    const targetDir = outDir && fs.existsSync(outDir) ? outDir : getDownloadsDir();
    const safeTitle = sanitizeFilename(title || 'video');

    const usingPreset = !!preset;
    const resolvedIsAudio = usingPreset ? formatArgsForPreset(preset).audio : !!isAudio;
    const resolvedAudioExtraction = resolvedIsAudio ? audioExtractionArgs(audioFormat, audioBitrate) : null;
    const ext = resolvedAudioExtraction ? resolvedAudioExtraction.ext : 'mp4';
    const outputTemplate = path.join(targetDir, `${safeTitle}.%(ext)s`);
    const finalPath = path.join(targetDir, `${safeTitle}.${ext}`);

    const args = [
      url,
      '--ffmpeg-location', ffmpegPath,
      '-o', outputTemplate,
      '--no-playlist',
      '--newline',
      ...youtubeExtractorArgs(url)
    ];

    if (resolvedIsAudio) {
      // Covers both the single-video "Audio Only" format and the batch/
      // playlist "audio" preset — same HQ extraction path either way.
      args.push(...resolvedAudioExtraction.args);
    } else if (usingPreset) {
      const { formatArgs } = formatArgsForPreset(preset);
      args.push(...formatArgs, '--merge-output-format', 'mp4');
    } else {
      args.push('-f', `${formatId}+bestaudio/best`, '--merge-output-format', 'mp4');
    }

    const proc = ytDlp.exec(args);
    const entry = { proc, cancelled: false };
    activeProcs.set(id, entry);

    // Pipe the raw child process's stdout/stderr line-by-line to the Logs
    // tab. yt-dlp-wrap's own EventEmitter (proc) only surfaces parsed
    // progress/event data — the real ChildProcess with the actual streams
    // lives on proc.ytDlpProcess (same object cancelDownload() uses below
    // to get a killable PID). ffmpeg is spawned as yt-dlp's own child, so
    // its console output arrives here too, folded into yt-dlp's streams.
    if (onLog) {
      const rawProc = proc.ytDlpProcess;
      const pipeLines = (stream) => (chunk) => {
        chunk
          .toString()
          .split(/\r|\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .forEach((line) => onLog(classifyLogLine(line, stream), line));
      };
      rawProc?.stdout?.on('data', pipeLines('stdout'));
      rawProc?.stderr?.on('data', pipeLines('stderr'));
    }

    proc.on('progress', (p) => {
      onProgress?.({
        percent: p.percent || 0,
        speed: p._speed_str || '',
        eta: p._eta_str || '',
        label: `${p.percent?.toFixed?.(1) ?? 0}% · ${p._speed_str || ''} · ETA ${p._eta_str || '--'}`
      });
    });

    proc.on('ytDlpEvent', (eventType, eventData) => {
      if (eventType === 'download' && eventData?.includes('Merger')) {
        onProgress?.({ percent: 98, label: 'Merging audio + video…', speed: '', eta: '' });
      }
    });

    proc.on('error', (err) => {
      activeProcs.delete(id);
      if (entry.cancelled) {
        reject(new Error('CANCELLED'));
        return;
      }
      reject(err);
    });

    proc.on('close', (code) => {
      activeProcs.delete(id);
      if (entry.cancelled) {
        reject(new Error('CANCELLED'));
        return;
      }
      if (code !== 0 && code !== null) {
        reject(new Error(`yt-dlp exited with code ${code}`));
        return;
      }
      onProgress?.({ percent: 100, label: 'Done!', speed: '', eta: '' });
      const resolvedPath = fs.existsSync(finalPath)
        ? finalPath
        : findLatestMatchingFile(targetDir, safeTitle);
      resolve(resolvedPath || finalPath);
    });
  });
}

/**
 * Cancels a specific in-progress download by id. Kills the yt-dlp process
 * tree so partially-merged ffmpeg children are also stopped.
 */
function cancelDownload(id) {
  const entry = activeProcs.get(id);
  if (!entry) return false;
  entry.cancelled = true;
  try {
    // IMPORTANT: yt-dlp-wrap's exec() returns an EventEmitter wrapper, not
    // the actual child process — the real ChildProcess (with .pid/.kill())
    // lives on `.ytDlpProcess`. Killing the wrapper itself is a silent no-op,
    // which is why cancel used to appear stuck at "Cancelling…" forever.
    const child = entry.proc.ytDlpProcess;
    if (child?.pid) {
      if (process.platform === 'win32') {
        // Force-kill the whole process tree on Windows (ffmpeg is spawned
        // as a child of yt-dlp, so a plain kill() can leave it running).
        require('child_process').spawn('taskkill', ['/pid', String(child.pid), '/f', '/t']);
      } else {
        child.kill('SIGKILL');
      }
    }
  } catch (err) {
    console.error('Failed to cancel download:', err);
  }
  activeProcs.delete(id);
  return true;
}

function findLatestMatchingFile(dir, baseName) {
  try {
    const candidates = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith(baseName))
      .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    return candidates.length ? path.join(dir, candidates[0].f) : null;
  } catch {
    return null;
  }
}

/**
 * Follows redirects (thumbnail CDNs frequently 301/302) and buffers the
 * response body. No new dependency — just Node's built-in http(s).
 */
function fetchBuffer(url, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('http://') ? http : https;
    const req = lib.get(url, (res) => {
      if (
        res.statusCode >= 300 &&
        res.statusCode < 400 &&
        res.headers.location &&
        redirectsLeft > 0
      ) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString();
        fetchBuffer(nextUrl, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Failed to fetch thumbnail (HTTP ${res.statusCode}).`));
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ buffer: Buffer.concat(chunks), contentType: res.headers['content-type'] || '' }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(20000, () => req.destroy(new Error('Thumbnail download timed out.')));
  });
}

function extFromContentType(contentType) {
  if (contentType.includes('png')) return 'png';
  if (contentType.includes('webp')) return 'webp';
  if (contentType.includes('jpeg') || contentType.includes('jpg')) return 'jpg';
  return null;
}

function extFromUrl(url) {
  const clean = url.split('?')[0].split('#')[0];
  const m = clean.match(/\.(jpg|jpeg|png|webp)$/i);
  return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
}

/**
 * Downloads a video's thumbnail at its original (highest available)
 * resolution and saves it to the user's Downloads folder (or the
 * configured download folder) as a .jpg/.png/.webp file.
 */
async function downloadThumbnail({ url, title, outDir } = {}) {
  if (!url) throw new Error('No thumbnail URL available for this video.');

  const { buffer, contentType } = await fetchBuffer(url);
  const ext = extFromContentType(contentType) || extFromUrl(url);

  const targetDir = outDir && fs.existsSync(outDir) ? outDir : getDownloadsDir();
  const safeTitle = sanitizeFilename(`${title || 'video'}-thumbnail`);

  let finalPath = path.join(targetDir, `${safeTitle}.${ext}`);
  let counter = 1;
  while (fs.existsSync(finalPath)) {
    finalPath = path.join(targetDir, `${safeTitle}-${counter}.${ext}`);
    counter += 1;
  }

  fs.writeFileSync(finalPath, buffer);
  return finalPath;
}

/**
 * yt-dlp's raw error output is verbose CLI stderr, not something to show a
 * person directly. This maps the common, expected failure cases to a short
 * one-line explanation; anything unrecognized falls through to the raw
 * message so nothing gets silently swallowed.
 */
function explainYtDlpError(err) {
  const msg = String(err?.message || err || '');

  if (/drm protected/i.test(msg)) {
    return 'This video is DRM-protected by YouTube and can\'t be downloaded — that\'s a restriction on YouTube\'s side, not something this app can work around. Try a different video.';
  }
  if (/sign in to confirm/i.test(msg) || /age[- ]restrict/i.test(msg)) {
    return 'This video is age-restricted and requires a signed-in YouTube session — it can\'t be downloaded anonymously.';
  }
  if (/private video/i.test(msg)) {
    return 'This video is private and isn\'t accessible.';
  }
  if (/video unavailable/i.test(msg) || /this video is not available/i.test(msg)) {
    return 'This video is unavailable — it may be region-locked, removed, or temporarily inaccessible on YouTube\'s side.';
  }
  if (/members[- ]only/i.test(msg)) {
    return 'This is a members-only video and requires a subscriber\'s signed-in session to access.';
  }

  return msg || 'Failed to fetch this video. Check the URL and try again.';
}

module.exports = {
  fetchMetadata,
  fetchPlaylistMetadata,
  downloadVideo,
  downloadThumbnail,
  cancelDownload,
  getDownloadsDir,
  resolveBinaryPaths,
  resetYtDlpInstance,
  explainYtDlpError,
  QUALITY_PRESETS,
  AUDIO_FORMATS,
  AUDIO_BITRATES
};
