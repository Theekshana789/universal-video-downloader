const downloader = require('./downloader');
const settings = require('./settings');

/**
 * In-app "Search & Explore" service.
 *
 * YouTube: uses yt-dlp's built-in `ytsearchN:` extractor with
 * --flat-playlist, which is fast (no per-video network round trip) and
 * ships with the yt-dlp binary you already bundle — zero new dependencies.
 *
 * TikTok: TikTok's search only works for a genuine logged-in session — it
 * rejects anonymous/automated requests outright, which is why a raw fetch
 * (HTTP 403) and a hidden-browser scrape (stuck on their "verify you're
 * human" challenge) both failed. There's no way around that requirement;
 * any working approach needs a real TikTok account's session cookie. This
 * uses the small, actively-maintained `@tobyg74/tiktok-api-dl` package,
 * which calls TikTok's actual search endpoint correctly once given that
 * cookie (pasted once in Settings — see MISSING_COOKIE_MESSAGE below).
 *
 *   npm install @tobyg74/tiktok-api-dl
 */

const YTDLP_TIMEOUT_MS = 20000;

function getYtDlpWrap() {
  // Reuses the same lazily-created yt-dlp-wrap instance / binary path
  // resolution that the downloader service already sets up.
  const { ytDlpPath } = downloader.resolveBinaryPaths();
  const YTDlpWrap = require('yt-dlp-wrap').default;
  return new YTDlpWrap(ytDlpPath);
}

function formatDuration(seconds) {
  if (!seconds && seconds !== 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Searches YouTube for `query` and returns lightweight cards (no format
 * probing yet — that happens on-demand when the user hits Download).
 *
 * Pagination: yt-dlp's `ytsearchN:` extractor has no offset parameter, so
 * "page 2" is implemented by asking for `page * limit` results (in the same
 * relevance order YouTube already returns them in) and slicing off just the
 * new page's worth. Page 1 is unaffected — it fetches exactly `limit` items,
 * same as before.
 */
async function searchYouTube(query, page = 1, limit = 24) {
  const ytDlp = getYtDlpWrap();
  const total = page * limit;
  const args = [
    `ytsearch${total}:${query}`,
    '--flat-playlist',
    '--dump-json',
    '--no-warnings',
    '--skip-download'
  ];

  const stdout = await Promise.race([
    ytDlp.execPromise(args),
    new Promise((_, reject) => setTimeout(() => reject(new Error('YouTube search timed out.')), YTDLP_TIMEOUT_MS))
  ]);

  const all = stdout
    .split('\n')
    .map((line) => line.trim())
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
      platform: 'YouTube',
      url: d.url || d.webpage_url || `https://www.youtube.com/watch?v=${d.id}`,
      title: d.title || 'Untitled video',
      creator: d.uploader || d.channel || 'Unknown',
      thumbnail:
        d.thumbnail ||
        (Array.isArray(d.thumbnails) && d.thumbnails.length ? d.thumbnails[d.thumbnails.length - 1].url : ''),
      durationLabel: formatDuration(d.duration),
      // --flat-playlist skips the full per-video extraction, so view_count
      // is usually present but like_count generally isn't — the UI treats
      // a null value as "unavailable" and simply omits that stat.
      views: typeof d.view_count === 'number' ? d.view_count : null,
      likes: typeof d.like_count === 'number' ? d.like_count : null
    }));

  const offset = (page - 1) * limit;
  return all.slice(offset, offset + limit);
}

const MISSING_COOKIE_MESSAGE =
  'TikTok search needs your TikTok login cookie — it blocks all search requests without one. ' +
  'Add it once in Settings → TikTok cookie (open tiktok.com in your normal browser while logged in, ' +
  'open DevTools → Network tab, click any request to tiktok.com, and copy the full "cookie" request header).';

/**
 * TikTok search via the user's own logged-in session cookie. TikTok has no
 * anonymous search path, so without a cookie this fails fast with a message
 * telling the person exactly where to add one, instead of retrying blind.
 */
async function searchTikTok(query, page = 1, limit = 24) {
  const { tiktokCookie } = settings.loadSettings();
  if (!tiktokCookie) {
    throw new Error(MISSING_COOKIE_MESSAGE);
  }

  const Tiktok = require('@tobyg74/tiktok-api-dl');

  // The underlying API is natively paginated, so "Load More" just asks for
  // the next page directly instead of re-fetching everything up to it.
  const response = await Promise.race([
    Tiktok.Search(query, { type: 'video', page, cookie: tiktokCookie }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('TikTok search timed out.')), YTDLP_TIMEOUT_MS))
  ]);

  if (response.status !== 'success') {
    // A stale/expired cookie is the most common cause of failure here, so
    // steer the person straight back to fixing that instead of guessing.
    throw new Error(
      response.message
        ? `TikTok search failed: ${response.message}. Your saved cookie may have expired — try grabbing a fresh one.`
        : 'TikTok search failed. Your saved cookie may have expired — try grabbing a fresh one from Settings.'
    );
  }

  const items = Array.isArray(response.result) ? response.result : [];

  const toNumber = (v) => {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
    return null;
  };

  return items
    .slice(0, limit)
    .map((item) => {
      const author = item.author || {};
      const video = item.video || {};
      const stats = item.stats || item.statistics || {};
      if (!item.id || !author.uniqueId) return null;

      return {
        id: item.id,
        platform: 'TikTok',
        url: `https://www.tiktok.com/@${author.uniqueId}/video/${item.id}`,
        title: (item.desc || '').trim() || 'TikTok video',
        creator: author.nickname || `@${author.uniqueId}`,
        thumbnail: video.cover || video.originCover || video.dynamicCover || '',
        durationLabel: formatDuration(video.duration),
        views: toNumber(stats.playCount),
        likes: toNumber(stats.diggCount)
      };
    })
    .filter(Boolean);
}

async function search(platform, query, page = 1, limit = 24) {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];

  const safePage = Number.isInteger(page) && page > 0 ? page : 1;

  if (platform === 'youtube') return searchYouTube(trimmed, safePage, limit);
  if (platform === 'tiktok') return searchTikTok(trimmed, safePage, limit);
  throw new Error(`Unknown search platform: ${platform}`);
}

module.exports = { search, searchYouTube, searchTikTok, MISSING_COOKIE_MESSAGE };
