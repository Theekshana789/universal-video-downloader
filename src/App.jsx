import React, { useState, useEffect, useCallback, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import CircularProgress from './components/CircularProgress';

const springy = { type: 'spring', stiffness: 260, damping: 22 };
const fadeSlide = {
  initial: { opacity: 0, y: 18, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -18, scale: 0.98 },
  transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] }
};

function stagger(delay = 0) {
  return {
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    transition: { ...springy, delay }
  };
}

function formatDuration(seconds) {
  if (!seconds && seconds !== 0) return '--:--';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function formatFileSize(bytes) {
  if (!bytes && bytes !== 0) return '--';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

// Formats an epoch-ms scheduled time as "Today at 11:30 PM" / "Tomorrow at
// 9:00 AM" / "Fri, Aug 21 at 6:00 AM" depending on how far out it is.
function formatScheduleLabel(ms) {
  if (!ms) return '';
  const target = new Date(ms);
  const now = new Date();
  const timeLabel = target.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfDay(target) - startOfDay(now)) / 86400000);
  if (dayDiff === 0) return `Today at ${timeLabel}`;
  if (dayDiff === 1) return `Tomorrow at ${timeLabel}`;
  const dateLabel = target.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  return `${dateLabel} at ${timeLabel}`;
}

// Converts an epoch-ms value into the string format <input type="datetime-local">
// expects/produces ("YYYY-MM-DDTHH:mm"), in local time.
function msToDatetimeLocal(ms) {
  const d = ms ? new Date(ms) : new Date(Date.now() + 60 * 60000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function makeQueueId() {
  return `dl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Mirrors electron/services/downloader.js's QUALITY_PRESETS — used for
// playlist/batch downloads, where probing every entry's exact formats up
// front (like the single-video flow does) isn't practical.
const QUALITY_PRESETS = [
  { id: 'best', label: 'Best Quality (4K/1080p)', isAudio: false },
  { id: '1080p', label: '1080p', isAudio: false },
  { id: '720p', label: '720p', isAudio: false },
  { id: 'audio', label: 'Audio Only (MP3)', isAudio: true }
];

const HISTORY_STORAGE_KEY = 'uvd-download-history';
const HISTORY_LIMIT = 200;

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveHistory(items) {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, HISTORY_LIMIT)));
  } catch {
    // Storage full or unavailable — history just won't persist this run.
  }
}

// Compact "1.2K" / "3.4M" formatting for view/like counts.
function formatCount(n) {
  if (n === null || n === undefined) return null;
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n % 1000 >= 100 ? 1 : 0)}K`;
  return `${(n / 1_000_000).toFixed(n % 1_000_000 >= 100_000 ? 1 : 0)}M`;
}

/* ---------- SVG Icon set ---------- */
const IconLink = (props) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className="link-icon" {...props}>
    <path d="M9.5 14.5l5-5M8 17l-2.5 2.5a3.54 3.54 0 01-5-5L3 12M16 7l2.5-2.5a3.54 3.54 0 015 5L21 12"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconPaste = (props) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" {...props}>
    <rect x="7" y="4" width="10" height="4" rx="1.4" stroke="currentColor" strokeWidth="1.8" />
    <path d="M7 6H6a2 2 0 00-2 2v11a2 2 0 002 2h12a2 2 0 002-2V8a2 2 0 00-2-2h-1"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M9 13h6M9 17h6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

const IconSparkAnalyze = (props) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M12 3l1.8 4.9L19 9.5l-4.9 1.8L12 16l-1.8-4.7L5 9.5l4.9-1.6L12 3z"
      stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" fill="currentColor" fillOpacity="0.15" />
    <path d="M19 15l.9 2.3L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.7L19 15z" fill="currentColor" />
  </svg>
);

const IconDownload = (props) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconFolder = (props) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"
      stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

const IconSettings = (props) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M19.4 13a7.5 7.5 0 000-2l2.1-1.6a.5.5 0 00.12-.64l-2-3.46a.5.5 0 00-.6-.22l-2.49 1a7.4 7.4 0 00-1.73-1L14.4 2.5a.5.5 0 00-.5-.5h-4a.5.5 0 00-.5.5l-.38 2.58a7.4 7.4 0 00-1.73 1l-2.49-1a.5.5 0 00-.6.22l-2 3.46a.5.5 0 00.12.64L4.6 11a7.5 7.5 0 000 2l-2.1 1.6a.5.5 0 00-.12.64l2 3.46a.5.5 0 00.6.22l2.49-1a7.4 7.4 0 001.73 1l.38 2.58a.5.5 0 00.5.5h4a.5.5 0 00.5-.5l.38-2.58a7.4 7.4 0 001.73-1l2.49 1a.5.5 0 00.6-.22l2-3.46a.5.5 0 00-.12-.64L19.4 13z"
      stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    <circle cx="12" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

const IconX = (props) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const IconBug = (props) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M9 5.5a3 3 0 016 0M8 8.5h8M6 12h2M16 12h2M6 17h2M16 17h2M9.5 21l-1-3M14.5 21l1-3"
      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="8" y="8.5" width="8" height="10" rx="4" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

const IconPaperclip = (props) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M17.5 6.5l-8 8a3 3 0 004.24 4.24l8-8a5 5 0 00-7.07-7.07l-8 8a7 7 0 009.9 9.9"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconClock = (props) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" {...props}>
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
    <path d="M12 7v5l3.5 2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconEdit = (props) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M4 20l.9-4.2L16.6 4.1a1.5 1.5 0 012.1 0l1.2 1.2a1.5 1.5 0 010 2.1L8.2 19.1 4 20z"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconQueue = (props) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M4 6h16M4 12h10M4 18h13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const IconCheck = (props) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M4 12.5l5 5L20 6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconAlert = (props) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M12 9v4m0 4h.01M10.3 3.9L2.6 17.5a1.5 1.5 0 001.3 2.25h16.2a1.5 1.5 0 001.3-2.25L13.7 3.9a1.5 1.5 0 00-2.6 0z"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconBrand = (props) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="brand-icon" {...props}>
    <defs>
      <linearGradient id="brandGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#7c5cff" />
        <stop offset="100%" stopColor="#22d3ee" />
      </linearGradient>
    </defs>
    <circle cx="12" cy="12" r="10" stroke="url(#brandGrad)" strokeWidth="2" />
    <path d="M10 8.5l6 3.5-6 3.5v-7z" fill="url(#brandGrad)" />
  </svg>
);

const IconSearch = (props) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" {...props}>
    <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
    <path d="M21 21l-4.35-4.35" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const IconRefresh = (props) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M20 11A8 8 0 105.5 16.5M4 4v6h6M20 20v-6h-6"
      stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconCompass = (props) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" {...props}>
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
    <path d="M15 9l-2 5-5 2 2-5 5-2z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" fill="currentColor" fillOpacity="0.15" />
  </svg>
);

const IconImage = (props) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" {...props}>
    <rect x="3" y="4" width="18" height="16" rx="2.4" stroke="currentColor" strokeWidth="1.7" />
    <circle cx="8.5" cy="9.5" r="1.6" stroke="currentColor" strokeWidth="1.5" />
    <path d="M4 17l5-5 3.5 3.5L16 12l4 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconPlay = (props) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M7 5.5v13l11-6.5-11-6.5z" fill="currentColor" />
  </svg>
);

const IconEye = (props) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <circle cx="12" cy="12" r="2.8" stroke="currentColor" strokeWidth="1.7" />
  </svg>
);

const IconHeart = (props) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M12 20.5s-7.6-4.6-10-9.3C.4 7.7 2.4 4.5 5.9 4.1c2-.2 3.7.8 4.9 2.4a5.6 5.6 0 011.2 0c1.2-1.6 2.9-2.6 4.9-2.4 3.5.4 5.5 3.6 3.9 7.1-2.4 4.7-10 9.3-10 9.3z"
      stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);

const IconLayers = (props) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M12 3l9 5-9 5-9-5 9-5z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M3 13l9 5 9-5M3 8l9 5 9-5" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

const IconHistory = (props) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M3 12a9 9 0 109-9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M3 4v5h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12 8v5l3.5 2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconTerminal = (props) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" {...props}>
    <rect x="3" y="4" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="1.8" />
    <path d="M7 9.5l3.5 3-3.5 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12.5 15.5h4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

const IconCopy = (props) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" {...props}>
    <rect x="9" y="9" width="12" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
    <path d="M5 15V5a2 2 0 012-2h10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

const IconTrash = (props) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M4 7h16M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m-8 0v12a2 2 0 002 2h6a2 2 0 002-2V7"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconMusic = (props) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M9 18V5l11-2v13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="6" cy="18" r="3" stroke="currentColor" strokeWidth="1.8" />
    <circle cx="17" cy="16" r="3" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

const IconFileVideo = (props) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V8l-6-5z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <path d="M14 3v5h6" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <path d="M9.5 12.5v5l4-2.5-4-2.5z" fill="currentColor" />
  </svg>
);

const IconUpload = (props) => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconSave = (props) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M5 4h11l3 3v13a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1z"
      stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <path d="M8 4v5h7V4M8 14h8v6H8z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
  </svg>
);

/* ---------- Animated mesh background ---------- */
function MeshBackground() {
  return (
    <>
      <div className="mesh-bg">
        <div className="mesh-blob b1" />
        <div className="mesh-blob b2" />
        <div className="mesh-blob b3" />
        <div className="mesh-blob b4" />
      </div>
      <div className="noise-overlay" />
    </>
  );
}

/* ---------- Queue item row (live progress) ---------- */
function QueueItemRow({ item, index, onCancel, onShowInFolder, onPlay, onEditSchedule }) {
  const isActive = item.status === 'downloading';
  const isCancelling = item.status === 'cancelling';
  const isDone = item.status === 'done';
  const isError = item.status === 'error';
  const isCancelled = item.status === 'cancelled';
  const isQueued = item.status === 'queued';
  const isScheduled = item.status === 'scheduled';

  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(() => msToDatetimeLocal(item.scheduledTime));

  let statusLine;
  if (isScheduled) statusLine = `Scheduled: ${formatScheduleLabel(item.scheduledTime)}`;
  else if (isQueued) statusLine = 'Queued…';
  else if (isCancelling) statusLine = 'Cancelling…';
  else if (isActive) {
    const bits = [`${Math.round(item.percent || 0)}%`];
    if (item.speedLabel) bits.push(item.speedLabel);
    if (item.etaLabel) bits.push(`ETA ${item.etaLabel}`);
    statusLine = bits.join(' · ');
  } else if (isDone) statusLine = 'Done';
  else if (isCancelled) statusLine = 'Cancelled';
  else if (isError) statusLine = item.errorMsg || 'Failed';

  const saveEdit = () => {
    const ms = new Date(editValue).getTime();
    if (!Number.isNaN(ms)) onEditSchedule?.(item, ms);
    setEditing(false);
  };

  return (
    <motion.div
      className={`queue-item ${isDone ? 'is-done' : ''} ${isError ? 'is-error' : ''} ${isCancelled ? 'is-cancelled' : ''} ${isScheduled ? 'is-scheduled' : ''}`}
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 10, height: 0 }}
      transition={{ ...springy, delay: 0.03 * index }}
      layout
    >
      <div className="queue-item-thumb">
        {item.thumbnail ? <img src={item.thumbnail} alt={item.title} /> : isScheduled ? <IconClock /> : <IconDownload />}
      </div>

      <div className="queue-item-body">
        <div className="queue-item-title">{item.title}</div>
        <div className="queue-item-meta">
          <span className="badge quality-badge">{item.qualityLabel}</span>
          <span className={`queue-status-text ${isError ? 'is-error' : ''} ${isDone ? 'is-done' : ''} ${isScheduled ? 'is-scheduled' : ''}`}>
            {isScheduled && <IconClock style={{ marginRight: 4, verticalAlign: '-2px' }} />}
            {statusLine}
          </span>
        </div>
        {(isActive || isCancelling) && (
          <div className="queue-progress-track">
            <motion.div
              className="queue-progress-fill"
              animate={{ width: `${Math.max(2, Math.min(100, item.percent || 0))}%` }}
              transition={{ type: 'spring', stiffness: 80, damping: 20 }}
            />
          </div>
        )}

        <AnimatePresence>
          {editing && (
            <motion.div {...fadeSlide} style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="datetime-local"
                className="preset-select"
                value={editValue}
                min={msToDatetimeLocal(Date.now())}
                onChange={(e) => setEditValue(e.target.value)}
              />
              <button className="btn ghost" style={{ padding: '6px 12px' }} onClick={saveEdit}>Save</button>
              <button className="btn ghost" style={{ padding: '6px 12px' }} onClick={() => setEditing(false)}>Cancel</button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="queue-item-actions">
        {isDone && (
          <>
            <motion.button
              whileTap={{ scale: 0.9 }}
              whileHover={{ scale: 1.08 }}
              className="icon-btn-round success"
              title="Play"
              onClick={() => onPlay?.(item.savedPath)}
            >
              <IconPlay />
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.9 }}
              whileHover={{ scale: 1.08 }}
              className="icon-btn-round success"
              title="Show in folder"
              onClick={() => onShowInFolder(item.savedPath)}
            >
              <IconFolder />
            </motion.button>
          </>
        )}
        {isError && <span className="icon-btn-round static error"><IconAlert /></span>}
        {isScheduled && (
          <motion.button
            whileTap={{ scale: 0.9 }}
            whileHover={{ scale: 1.08 }}
            className="icon-btn-round"
            title="Edit scheduled time"
            onClick={() => {
              setEditValue(msToDatetimeLocal(item.scheduledTime));
              setEditing((e) => !e);
            }}
          >
            <IconEdit />
          </motion.button>
        )}
        <motion.button
          whileTap={{ scale: 0.9 }}
          whileHover={{ scale: 1.08 }}
          className="icon-btn-round"
          title={isScheduled ? 'Cancel scheduled download' : isActive || isCancelling ? 'Cancel download' : 'Remove'}
          onClick={() => onCancel(item)}
          disabled={isCancelling}
        >
          <IconX />
        </motion.button>
      </div>
    </motion.div>
  );
}

const IconWifi = (props) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M2 8.5a17 17 0 0120 0M5.5 12.5a12 12 0 0113 0M9 16.5a6.5 6.5 0 016 0"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <circle cx="12" cy="20" r="1.4" fill="currentColor" />
  </svg>
);

const IconWifiOff = (props) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M2 2l20 20M2 8.5a17 17 0 015.5-3.6M9.8 5.2A17 17 0 0122 8.5M5.5 12.5a12 12 0 014-2.4M12.7 9.9a12 12 0 016.3 2.6M9 16.5a6.5 6.5 0 016 0"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <circle cx="12" cy="20" r="1.4" fill="currentColor" />
  </svg>
);

// Shows whether the app currently has an internet connection, updating live
// as the connection drops or comes back.
function NetworkStatus() {
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return (
    <motion.div
      className={`net-status ${online ? 'online' : 'offline'}`}
      animate={{ opacity: 1 }}
      initial={{ opacity: 0 }}
      transition={springy}
      title={online ? 'Connected to the internet' : 'No internet connection'}
    >
      <span className="dot" />
      {online ? <IconWifi /> : <IconWifiOff />}
      {online ? 'Online' : 'Offline'}
    </motion.div>
  );
}

const LOG_LEVEL_CLASS = {
  SUCCESS: 'log-success',
  ERROR: 'log-error',
  WARN: 'log-warn',
  INFO: 'log-info'
};

function logTimeLabel(iso) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour12: false });
  } catch {
    return '';
  }
}

function formatLogLine(entry) {
  return `[${entry.timestamp}] [${entry.level}] [${entry.source}] ${entry.message}`;
}

/* ---------- Debug Logs / Console tab: full-size glassmorphic terminal ---------- */
function LogsPanel({ logs, onClear }) {
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const [exportState, setExportState] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
  const scrollRef = useRef(null);

  // Auto-scroll to the newest line whenever logs change, unless the user
  // has turned it off (e.g. because they scrolled up to read something).
  useEffect(() => {
    if (!autoScroll || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [logs, autoScroll]);

  const handleCopy = useCallback(async () => {
    const text = logs.map(formatLogLine).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      console.error('Failed to copy logs:', err);
    }
  }, [logs]);

  const handleExport = useCallback(async () => {
    setExportState('saving');
    try {
      const text = logs.map(formatLogLine).join('\n');
      const result = await window.api.exportLogs(text);
      if (result?.success) {
        setExportState('saved');
        setTimeout(() => setExportState('idle'), 1800);
      } else if (!result?.cancelled) {
        setExportState('error');
        setTimeout(() => setExportState('idle'), 2200);
      } else {
        setExportState('idle');
      }
    } catch (err) {
      console.error('Failed to export logs:', err);
      setExportState('error');
      setTimeout(() => setExportState('idle'), 2200);
    }
  }, [logs]);

  return (
    <motion.div className="glass-card logs-panel" {...fadeSlide}>
      <div className="logs-toolbar">
        <div className="logs-toolbar-left">
          <IconTerminal />
          <span>Debug Console</span>
          <span className="badge" style={{ marginLeft: 2 }}>{logs.length}</span>
        </div>

        <div className="logs-toolbar-right">
          <label className="autoscroll-toggle" title="Keep the console scrolled to the newest line">
            <span className={`schedule-switch ${autoScroll ? 'on' : ''}`} onClick={() => setAutoScroll((a) => !a)}>
              <motion.span className="schedule-switch-knob" layout transition={springy} />
            </span>
            Auto-scroll
          </label>

          <motion.button
            whileTap={{ scale: 0.94 }}
            whileHover={{ scale: 1.03 }}
            className="btn ghost"
            style={{ padding: '7px 12px' }}
            onClick={handleCopy}
            disabled={!logs.length}
            title="Copy all logs to clipboard"
          >
            {copied ? <IconCheck /> : <IconCopy />}
            {copied ? 'Copied!' : 'Copy'}
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.94 }}
            whileHover={{ scale: 1.03 }}
            className="btn ghost"
            style={{ padding: '7px 12px' }}
            onClick={handleExport}
            disabled={!logs.length || exportState === 'saving'}
            title="Save logs as a .log/.txt file"
          >
            {exportState === 'saving' ? (
              <motion.span
                animate={{ rotate: 360 }}
                transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
                style={{ display: 'inline-flex' }}
              >
                <IconSave />
              </motion.span>
            ) : exportState === 'saved' ? (
              <IconCheck />
            ) : exportState === 'error' ? (
              <IconAlert />
            ) : (
              <IconSave />
            )}
            {exportState === 'saving' ? 'Saving…' : exportState === 'saved' ? 'Saved!' : exportState === 'error' ? 'Failed' : 'Export'}
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.94 }}
            whileHover={{ scale: 1.03 }}
            className="btn ghost"
            style={{ padding: '7px 12px', color: 'var(--error)' }}
            onClick={onClear}
            disabled={!logs.length}
            title="Clear the log buffer"
          >
            <IconTrash /> Clear
          </motion.button>
        </div>
      </div>

      <div className="terminal-window" ref={scrollRef}>
        {logs.length === 0 ? (
          <div className="terminal-empty">
            <IconTerminal />
            <span>Logs from yt-dlp and FFmpeg will stream in here as downloads run.</span>
          </div>
        ) : (
          logs.map((entry, i) => (
            <div key={i} className={`terminal-line ${LOG_LEVEL_CLASS[entry.level] || 'log-info'}`}>
              <span className="terminal-time">{logTimeLabel(entry.timestamp)}</span>
              <span className="terminal-level">{entry.level}</span>
              <span className="terminal-source">[{entry.source}]</span>
              <span className="terminal-message">{entry.message}</span>
            </div>
          ))
        )}
      </div>
    </motion.div>
  );
}

/* ---------- Search result card (masonry grid item) ---------- */
function SearchResultCard({ item, index, onDownload, onPreview, isDownloading, isQueued }) {
  const viewsLabel = formatCount(item.views);
  const likesLabel = formatCount(item.likes);

  return (
    <motion.div
      className="search-card glass-card"
      initial={{ opacity: 0, y: 16, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ ...springy, delay: Math.min(index, 12) * 0.035 }}
      whileHover={{ y: -4 }}
      layout
    >
      <div className="search-card-thumb">
        {item.thumbnail ? <img src={item.thumbnail} alt={item.title} loading="lazy" /> : <IconDownload />}
        <span className={`badge platform-badge ${item.platform === 'TikTok' ? 'tiktok' : 'youtube'}`}>
          {item.platform}
        </span>
        {item.durationLabel && <span className="duration-chip small">{item.durationLabel}</span>}
      </div>
      <div className="search-card-body">
        <div className="search-card-title" title={item.title}>{item.title}</div>
        <div className="search-card-creator">{item.creator}</div>
        {(viewsLabel || likesLabel) && (
          <div className="search-card-stats">
            {viewsLabel && (
              <span className="stat-chip" title={`${item.views.toLocaleString()} views`}>
                <IconEye /> {viewsLabel}
              </span>
            )}
            {likesLabel && (
              <span className="stat-chip" title={`${item.likes.toLocaleString()} likes`}>
                <IconHeart /> {likesLabel}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="search-card-actions">
        <motion.button
          whileTap={{ scale: 0.95 }}
          whileHover={{ scale: 1.02 }}
          className="btn ghost search-card-btn"
          onClick={() => onPreview(item)}
        >
          <IconPlay /> Preview
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.95 }}
          whileHover={{ scale: 1.02, boxShadow: '0 10px 34px rgba(124,92,255,0.5)' }}
          className={`btn search-card-btn ${isQueued ? 'ghost' : ''}`}
          onClick={() => onDownload(item)}
          disabled={isDownloading || isQueued}
        >
          <span className="btn-shimmer" />
          {isDownloading ? (
            <motion.span
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
              style={{ display: 'inline-flex' }}
            >
              <IconSparkAnalyze />
            </motion.span>
          ) : isQueued ? (
            <IconCheck />
          ) : (
            <IconDownload />
          )}
          {isDownloading ? 'Adding…' : isQueued ? 'In queue' : 'Download'}
        </motion.button>
      </div>
    </motion.div>
  );
}

/* ---------- Report a Bug / Feedback modal ---------- */
function ReportIssueModal({ onClose }) {
  const [issueType, setIssueType] = useState('Download Failed');
  const [description, setDescription] = useState('');
  const [filePath, setFilePath] = useState('');
  const [status, setStatus] = useState('idle'); // 'idle' | 'sending' | 'success' | 'error'
  const [toast, setToast] = useState(null); // { message, type }

  const showToast = (message, type) => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const handleAttach = async () => {
    const picked = await window.api.selectReportAttachment();
    if (picked) setFilePath(picked);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!description.trim()) {
      showToast('Please describe the issue first.', 'error');
      return;
    }
    setStatus('sending');
    const result = await window.api.sendReport({ issueType, description, filePath });
    if (result.success) {
      setStatus('success');
      showToast('Report sent — thank you!', 'success');
      setTimeout(onClose, 1100);
    } else {
      setStatus('error');
      showToast(result.error || 'Failed to send report.', 'error');
    }
  };

  return (
    <motion.div
      className="settings-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={status === 'sending' ? undefined : onClose}
    >
      <motion.form
        className="glass-card glow-border settings-modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 18, scale: 0.97 }}
        transition={springy}
      >
        <div className="settings-header">
          <div className="meta-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconBug /> Report Issue / Feedback
          </div>
          <button type="button" className="icon-btn" onClick={onClose} disabled={status === 'sending'}>
            <IconX />
          </button>
        </div>

        <div className="meta-sub" style={{ marginBottom: 8 }}>Issue type</div>
        <select
          className="preset-select"
          style={{ width: '100%', marginBottom: 18 }}
          value={issueType}
          onChange={(e) => setIssueType(e.target.value)}
          disabled={status === 'sending'}
        >
          <option>Download Failed</option>
          <option>UI Bug</option>
          <option>Feature Request</option>
        </select>

        <div className="meta-sub" style={{ marginBottom: 8 }}>Description</div>
        <textarea
          className="settings-cookie-input"
          style={{ fontFamily: 'inherit', fontSize: 12.5 }}
          rows={4}
          placeholder="What happened? Steps to reproduce, expected vs. actual…"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={status === 'sending'}
        />

        <div className="settings-path-row" style={{ marginTop: 14 }}>
          <div className="settings-path" title={filePath || ''} style={{ opacity: filePath ? 1 : 0.6 }}>
            {filePath ? filePath.split(/[/\\]/).pop() : 'No file attached'}
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            whileHover={{ scale: 1.02 }}
            className="btn ghost"
            onClick={handleAttach}
            disabled={status === 'sending'}
          >
            <IconPaperclip /> Attach
          </motion.button>
        </div>
        <div className="settings-cookie-help">
          A screenshot or log file helps a lot. The app's own diagnostic log is attached automatically.
        </div>

        <motion.button
          type="submit"
          whileTap={{ scale: 0.97 }}
          whileHover={{ scale: 1.01 }}
          className="btn"
          style={{ width: '100%', marginTop: 18 }}
          disabled={status === 'sending'}
        >
          {status === 'sending' ? (
            <>
              <motion.span
                animate={{ rotate: 360 }}
                transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
                style={{ display: 'inline-flex' }}
              >
                <IconRefresh />
              </motion.span>
              Sending report…
            </>
          ) : (
            'Send Report'
          )}
        </motion.button>

        <AnimatePresence>
          {toast && (
            <motion.div
              className={`report-toast ${toast.type}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
            >
              {toast.type === 'success' ? <IconCheck /> : <IconAlert />}
              {toast.message}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.form>
    </motion.div>
  );
}

/* ---------- Preview modal: embedded player for a search result ---------- */
function PreviewModal({ item, onClose }) {
  if (!item) return null;
  const embedUrl =
    item.platform === 'TikTok'
      ? `https://www.tiktok.com/embed/v2/${item.id}`
      : `https://www.youtube.com/embed/${item.id}?autoplay=1&rel=0`;

  return (
    <motion.div
      className="settings-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        className="glass-card glow-border preview-modal"
        onClick={(e) => e.stopPropagation()}
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 18, scale: 0.97 }}
        transition={springy}
      >
        <div className="settings-header">
          <div className="meta-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }} title={item.title}>
            <IconPlay /> {item.title}
          </div>
          <button className="icon-btn" onClick={onClose}>
            <IconX />
          </button>
        </div>
        <div className="preview-frame-wrap">
          <iframe
            src={embedUrl}
            title={item.title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            frameBorder="0"
          />
        </div>
        <div className="meta-sub" style={{ marginTop: 10 }}>{item.creator}</div>
      </motion.div>
    </motion.div>
  );
}

/* ---------- Download options modal: quality / audio / thumbnail picker
   for a Search & Explore result. Opened when the user hits Download on a
   search card; probes every format yt-dlp can find for that video
   (including 4K/8K when the source actually has it) plus an Audio Only
   option, and also offers a standalone thumbnail download — the same
   choices already available in the Direct Link tab. ---------- */
function SearchDownloadModal({ item, onClose, onQueue }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState(null);
  const [selectedFormat, setSelectedFormat] = useState(null);
  const [audioFormat, setAudioFormat] = useState('mp3');
  const [audioBitrate, setAudioBitrate] = useState('320');
  const [isDownloadingThumb, setIsDownloadingThumb] = useState(false);
  const [thumbSaved, setThumbSaved] = useState(false);
  const [isScheduling, setIsScheduling] = useState(false);
  const [scheduleTime, setScheduleTime] = useState(() => msToDatetimeLocal());
  const [scheduleError, setScheduleError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setMeta(null);
    setSelectedFormat(null);

    window.api
      .fetchMetadata(item.url)
      .then((result) => {
        if (cancelled) return;
        if (!result.success) {
          setError(result.error || 'Could not fetch download options for this video.');
          setLoading(false);
          return;
        }
        setMeta(result.data);
        const defaultFormat = result.data.formats.find((f) => f.recommended) || result.data.formats[0];
        setSelectedFormat(defaultFormat);
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(String(e?.message || e));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item.url]);

  const handleThumbnail = useCallback(async () => {
    setIsDownloadingThumb(true);
    setError('');
    try {
      const thumbUrl = meta?.thumbnail || item.thumbnail;
      const result = await window.api.downloadThumbnail({ url: thumbUrl, title: meta?.title || item.title });
      if (!result.success) throw new Error(result.error || 'Failed to download thumbnail.');
      setThumbSaved(true);
      setTimeout(() => setThumbSaved(false), 1800);
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      setIsDownloadingThumb(false);
    }
  }, [meta, item]);

  const handleQueue = useCallback(() => {
    if (!meta || !selectedFormat) return;

    let scheduledTime;
    if (isScheduling) {
      const targetMs = new Date(scheduleTime).getTime();
      if (Number.isNaN(targetMs) || targetMs <= Date.now()) {
        setScheduleError('Pick a valid time in the future to schedule this download.');
        return;
      }
      scheduledTime = targetMs;
    }

    onQueue({
      url: meta.originalUrl,
      formatId: selectedFormat.id,
      isAudio: selectedFormat.isAudio,
      audioFormat: selectedFormat.isAudio ? audioFormat : undefined,
      audioBitrate: selectedFormat.isAudio && audioFormat !== 'wav' ? audioBitrate : undefined,
      title: meta.title || item.title,
      thumbnail: meta.thumbnail || item.thumbnail,
      qualityLabel: selectedFormat.isAudio
        ? `${audioFormat.toUpperCase()}${audioFormat !== 'wav' ? ` ${audioBitrate}kbps` : ' (Lossless)'}`
        : selectedFormat.label,
      ...(scheduledTime ? { scheduledTime } : {})
    });
    onClose();
  }, [meta, selectedFormat, audioFormat, audioBitrate, item, onQueue, onClose, isScheduling, scheduleTime]);

  return (
    <motion.div
      className="settings-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        className="glass-card glow-border preview-modal"
        onClick={(e) => e.stopPropagation()}
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 18, scale: 0.97 }}
        transition={springy}
      >
        <div className="settings-header">
          <div className="meta-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }} title={item.title}>
            <IconDownload /> {item.title}
          </div>
          <button className="icon-btn" onClick={onClose}>
            <IconX />
          </button>
        </div>

        {loading && <div className="meta-sub" style={{ padding: '20px 0' }}>Fetching available qualities…</div>}

        {error && (
          <div className="error-banner" style={{ marginTop: 10 }}>
            <IconAlert /> {error}
          </div>
        )}

        {!loading && meta && (
          <>
            <div className="meta-sub" style={{ marginBottom: 8 }}>Choose quality</div>
            <div className="quality-list">
              {meta.formats.map((f, i) => (
                <motion.div
                  key={f.id}
                  className={`quality-option ${selectedFormat?.id === f.id ? 'selected' : ''}`}
                  onClick={() => setSelectedFormat(f)}
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ ...springy, delay: 0.04 * i }}
                  whileHover={{ x: 3 }}
                  whileTap={{ scale: 0.98 }}
                >
                  <span className="quality-radio">
                    {selectedFormat?.id === f.id && (
                      <motion.span className="quality-radio-dot" layoutId="searchModalRadioDot" transition={springy} />
                    )}
                  </span>
                  <div className="quality-option-text">
                    <div className="label">{f.label}</div>
                    <div className="sub">{f.sizeLabel || 'Size varies'}</div>
                  </div>
                  {f.recommended && <span className="badge">BEST</span>}
                </motion.div>
              ))}
            </div>

            <AnimatePresence>
              {selectedFormat?.isAudio && (
                <motion.div {...fadeSlide} style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                  <select
                    className="preset-select"
                    value={audioFormat}
                    onChange={(e) => setAudioFormat(e.target.value)}
                    title="Audio format"
                  >
                    <option value="mp3">MP3</option>
                    <option value="m4a">M4A</option>
                    <option value="wav">WAV</option>
                  </select>
                  {audioFormat !== 'wav' && (
                    <select
                      className="preset-select"
                      value={audioBitrate}
                      onChange={(e) => setAudioBitrate(e.target.value)}
                      title="Audio bitrate"
                    >
                      <option value="320">320 kbps — Ultra HQ</option>
                      <option value="192">192 kbps — Medium</option>
                      <option value="128">128 kbps — Standard</option>
                    </select>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            <div
              className={`schedule-toggle-row ${isScheduling ? 'active' : ''}`}
              style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16, cursor: 'pointer' }}
              onClick={() => { setIsScheduling((s) => !s); setScheduleError(''); }}
            >
              <span className={`schedule-switch ${isScheduling ? 'on' : ''}`}>
                <motion.span className="schedule-switch-knob" layout transition={springy} />
              </span>
              <span className="meta-sub" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <IconClock /> Schedule for later
              </span>
            </div>

            <AnimatePresence>
              {isScheduling && (
                <motion.div {...fadeSlide} style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  <input
                    type="datetime-local"
                    className="preset-select"
                    value={scheduleTime}
                    min={msToDatetimeLocal(Date.now())}
                    onChange={(e) => { setScheduleTime(e.target.value); setScheduleError(''); }}
                    style={{ flex: 1, minWidth: 200 }}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {scheduleError && (
              <div className="error-banner" style={{ marginTop: 10 }}>
                <IconAlert /> {scheduleError}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
              <motion.button
                whileTap={{ scale: 0.95 }}
                whileHover={{ scale: 1.02, boxShadow: '0 10px 34px rgba(124,92,255,0.55)' }}
                className="btn"
                style={{ flex: 1, minWidth: 180 }}
                onClick={handleQueue}
              >
                <span className="btn-shimmer" />
                {isScheduling ? <IconClock /> : <IconQueue />}
                {isScheduling
                  ? `Schedule — ${formatScheduleLabel(new Date(scheduleTime).getTime())}`
                  : `Add to Queue — ${selectedFormat?.isAudio ? audioFormat.toUpperCase() : selectedFormat?.label}`}
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.95 }}
                whileHover={{ scale: 1.02 }}
                className="btn ghost"
                onClick={handleThumbnail}
                disabled={isDownloadingThumb || !(meta?.thumbnail || item.thumbnail)}
                title="Save the high-resolution thumbnail to your PC"
              >
                {isDownloadingThumb ? (
                  <motion.span
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
                    style={{ display: 'inline-flex' }}
                  >
                    <IconSparkAnalyze />
                  </motion.span>
                ) : thumbSaved ? (
                  <IconCheck />
                ) : (
                  <IconImage />
                )}
                {isDownloadingThumb ? 'Saving…' : thumbSaved ? 'Saved!' : 'Download Thumbnail'}
              </motion.button>
              <motion.button whileTap={{ scale: 0.95 }} whileHover={{ scale: 1.02 }} className="btn ghost" onClick={onClose}>
                Cancel
              </motion.button>
            </div>
          </>
        )}
      </motion.div>
    </motion.div>
  );
}

export default function App() {
  const [url, setUrl] = useState('');
  const [stage, setStage] = useState('idle');
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState('');
  const [selectedFormat, setSelectedFormat] = useState(null);
  const [justPasted, setJustPasted] = useState(false);
  const [justQueued, setJustQueued] = useState(false);

  // ---------- HQ Audio Extractor options (single-video "Audio Only") ----------
  const [audioFormat, setAudioFormat] = useState('mp3'); // 'mp3' | 'm4a' | 'wav'
  const [audioBitrate, setAudioBitrate] = useState('320'); // '320' | '192' | '128'

  // ---------- Download Scheduler (main preview tab) ----------
  const [isScheduling, setIsScheduling] = useState(false);
  const [scheduleTime, setScheduleTime] = useState(() => msToDatetimeLocal());

  // ---------- Clipboard Auto-Detect ----------
  const [clipboardToast, setClipboardToast] = useState(null); // { url } | null
  const lastImportedClipboardUrl = React.useRef('');

  const [queue, setQueue] = useState([]);

  // ---------- Playlist & Batch Downloading ----------
  const [playlistEntries, setPlaylistEntries] = useState([]);
  const [playlistSelected, setPlaylistSelected] = useState({}); // entry.id -> bool
  const [playlistPreset, setPlaylistPreset] = useState('best');
  const [playlistAudioFormat, setPlaylistAudioFormat] = useState('mp3');
  const [playlistAudioBitrate, setPlaylistAudioBitrate] = useState('320');

  // ---------- Downloads / History tab ----------
  const [history, setHistory] = useState(loadHistory);
  useEffect(() => {
    saveHistory(history);
  }, [history]);

  const [updateStatus, setUpdateStatus] = useState({ stage: 'checking', message: 'Checking for yt-dlp updates…' });
  const [showUpdateBanner, setShowUpdateBanner] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [downloadPath, setDownloadPath] = useState('');

  // ---------- Search & Explore ----------
  // TikTok search has been removed (TikTok has no anonymous search API and
  // required a pasted login cookie) — YouTube search only, going forward.
  const SEARCH_PAGE_SIZE = 24;
  const [activeTab, setActiveTab] = useState('downloader'); // 'downloader' | 'converter' | 'search' | 'downloads' | 'logs'

  // ---------- Debug Logs / Console ----------
  const MAX_LOGS = 2000; // cap the in-memory buffer so a long-running app can't grow this unbounded
  const [logs, setLogs] = useState([]);

  useEffect(() => {
    if (!window.api?.onLogEntry) return;
    const off = window.api.onLogEntry((entry) => {
      setLogs((l) => {
        const next = [...l, entry];
        return next.length > MAX_LOGS ? next.slice(next.length - MAX_LOGS) : next;
      });
    });
    return off; // unsubscribes the IPC listener on unmount — no leaked listeners
  }, []);

  const clearLogs = useCallback(() => setLogs([]), []);
  const searchPlatform = 'youtube';
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchQueuedIds, setSearchQueuedIds] = useState({});
  const [searchPage, setSearchPage] = useState(1);
  const [hasMoreResults, setHasMoreResults] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [previewItem, setPreviewItem] = useState(null);
  const [downloadModalItem, setDownloadModalItem] = useState(null);

  // ---------- Thumbnail download (Direct Link tab) ----------
  const [isDownloadingThumb, setIsDownloadingThumb] = useState(false);
  const [thumbSaved, setThumbSaved] = useState(false);

  // ---------- Local Video → Audio Converter (100% offline) ----------
  const [convVideo, setConvVideo] = useState(null); // { filePath, fileName, fileSizeBytes, durationSeconds }
  const [convAudioFormat, setConvAudioFormat] = useState('mp3'); // 'mp3' | 'm4a' | 'wav' | 'flac'
  const [convBitrate, setConvBitrate] = useState('320'); // '320' | '256' | '192' | '128'
  const [convOutputFolder, setConvOutputFolder] = useState('');
  const [convIsDragging, setConvIsDragging] = useState(false);
  const [convError, setConvError] = useState('');
  const [convIsConverting, setConvIsConverting] = useState(false);
  const [convPercent, setConvPercent] = useState(0);
  const [convResult, setConvResult] = useState(null); // { outputPath } | null
  const [convToast, setConvToast] = useState(null); // { message, type } | null

  useEffect(() => {
    // Default the destination folder to whatever the user's downloads
    // folder currently is, so there's always a sensible default.
    if (downloadPath && !convOutputFolder) setConvOutputFolder(downloadPath);
  }, [downloadPath, convOutputFolder]);

  useEffect(() => {
    if (!window.api?.onConverterProgress) return;
    const off = window.api.onConverterProgress(({ inputPath, percent }) => {
      if (convVideo && inputPath !== convVideo.filePath) return;
      setConvPercent(typeof percent === 'number' ? percent : 0);
    });
    return off;
  }, [convVideo]);

  const showConvToast = (message, type) => {
    setConvToast({ message, type });
    setTimeout(() => setConvToast(null), 5000);
  };

  const CONVERTER_VIDEO_EXTENSIONS = ['.mp4', '.mkv', '.avi', '.mov', '.webm', '.flv', '.m4v', '.wmv', '.ts'];

  const resetConverterFile = () => {
    setConvVideo(null);
    setConvResult(null);
    setConvPercent(0);
    setConvError('');
  };

  const handleConverterSelectFile = useCallback(async () => {
    setConvError('');
    setConvResult(null);
    const result = await window.api.selectVideoFile();
    if (!result) return; // user cancelled the native dialog
    if (!result.success) {
      setConvError(result.error || 'Could not read that video file.');
      return;
    }
    setConvVideo(result);
    setConvPercent(0);
  }, []);

  const handleConverterDrop = useCallback(async (e) => {
    e.preventDefault();
    setConvIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const filePath = file.path;
    if (!filePath) {
      setConvError('Could not resolve the dropped file\u2019s path. Please use "Select Video File" instead.');
      return;
    }
    const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
    if (!CONVERTER_VIDEO_EXTENSIONS.includes(ext)) {
      setConvError(`Unsupported file type "${ext}". Try MP4, MKV, AVI, MOV, WEBM, or FLV.`);
      return;
    }
    setConvError('');
    setConvResult(null);
    const result = await window.api.probeVideoPath(filePath);
    if (!result.success) {
      setConvError(result.error || 'Could not read that video file.');
      return;
    }
    setConvVideo(result);
    setConvPercent(0);
  }, []);

  const handleConverterChooseOutputFolder = useCallback(async () => {
    const result = await window.api.chooseConverterOutputFolder();
    if (result?.cancelled) return;
    if (result?.folder) setConvOutputFolder(result.folder);
  }, []);

  const startConversion = useCallback(async () => {
    if (!convVideo) return;
    setConvError('');
    setConvResult(null);
    setConvPercent(0);
    setConvIsConverting(true);
    try {
      const response = await window.api.convertLocalVideo({
        inputPath: convVideo.filePath,
        fileName: convVideo.fileName,
        outDir: convOutputFolder,
        audioFormat: convAudioFormat,
        bitrateKbps: Number(convBitrate),
        durationSeconds: convVideo.durationSeconds
      });
      if (response.success) {
        setConvPercent(100);
        setConvResult({ outputPath: response.outputPath });
      } else if (response.cancelled) {
        showConvToast('Conversion cancelled.', 'error');
      } else {
        setConvError(response.error || 'Conversion failed.');
        showConvToast(response.error || 'Conversion failed.', 'error');
      }
    } catch (err) {
      setConvError(err.message || 'Conversion failed.');
      showConvToast(err.message || 'Conversion failed.', 'error');
    } finally {
      setConvIsConverting(false);
    }
  }, [convVideo, convOutputFolder, convAudioFormat, convBitrate]);

  const cancelConversion = useCallback(async () => {
    if (!convVideo) return;
    await window.api.cancelConversion(convVideo.filePath);
  }, [convVideo]);

  const openConvertedFolder = useCallback(() => {
    if (convResult?.outputPath) window.api.showInFolder(convResult.outputPath);
  }, [convResult]);

  // Live progress from the main process, routed to the matching queue item
  // by id so multiple queued downloads never mix up their percentages.
  useEffect(() => {
    const off = window.api.onProgress(({ id, percent, speed, eta }) => {
      if (!id) return;
      setQueue((q) =>
        q.map((it) =>
          it.id === id
            ? {
                ...it,
                percent: typeof percent === 'number' ? percent : it.percent,
                speedLabel: speed ?? it.speedLabel,
                etaLabel: eta ?? it.etaLabel
              }
            : it
        )
      );
    });
    return off;
  }, []);

  // Listens for main-process clipboard-watcher events and surfaces a
  // dismissible "Video Link Detected!" toast so the user can one-click
  // import the copied link into the URL bar instead of pasting manually.
  useEffect(() => {
    if (!window.api?.onClipboardUrl) return;
    const off = window.api.onClipboardUrl((detectedUrl) => {
      // Don't re-prompt for a link we just imported ourselves, and don't
      // interrupt an in-progress analysis/preview with a new toast.
      if (detectedUrl === lastImportedClipboardUrl.current) return;
      setClipboardToast({ url: detectedUrl });
    });
    return off;
  }, []);

  const dismissClipboardToast = useCallback(() => {
    setClipboardToast(null);
  }, []);

  const importClipboardUrl = useCallback(() => {
    if (!clipboardToast?.url) return;
    lastImportedClipboardUrl.current = clipboardToast.url;
    setUrl(clipboardToast.url);
    setClipboardToast(null);
    setJustPasted(true);
    setTimeout(() => setJustPasted(false), 900);
    analyze(clipboardToast.url);
  }, [clipboardToast]);

  useEffect(() => {
    // window.api.onUpdateStatus is always defined by preload.js, but this
    // guard keeps the app from breaking if an older preload build is ever
    // loaded (e.g. mismatched cache during development).
    if (!window.api?.onUpdateStatus) return;
    const off = window.api.onUpdateStatus((status) => {
      setUpdateStatus(status);
      setShowUpdateBanner(true);
      if (status.stage === 'done') {
        const timer = setTimeout(() => setShowUpdateBanner(false), 3500);
        return () => clearTimeout(timer);
      }
    });

    // Only now that the listener above is actually attached do we ask the
    // main process to run the yt-dlp check — otherwise the event can fire
    // before this component has mounted (e.g. during the splash screen)
    // and get missed entirely, leaving the banner stuck on "Checking…".
    window.api.notifyReadyForUpdates?.();

    // Defensive fallback: if for any reason we never hear back within 10s,
    // stop showing "Checking…" instead of leaving it stuck indefinitely.
    const fallback = setTimeout(() => {
      setUpdateStatus((s) => (s.stage === 'checking' ? { stage: 'done', message: 'Ready.' } : s));
      setShowUpdateBanner((show) => {
        setTimeout(() => setShowUpdateBanner(false), 2000);
        return show;
      });
    }, 10000);

    return () => {
      off();
      clearTimeout(fallback);
    };
  }, []);

  // ---------- App Auto-Updater (electron-updater + GitHub Releases) ----------
  const [appUpdate, setAppUpdate] = useState({ stage: 'idle' }); // 'idle'|'checking'|'available'|'downloading'|'downloaded'|'error'|'not-available'
  const [showAppUpdateBanner, setShowAppUpdateBanner] = useState(false);

  useEffect(() => {
    if (!window.api?.onAppUpdateStatus) return;
    const off = window.api.onAppUpdateStatus((status) => {
      setAppUpdate(status);
      if (status.stage === 'available' || status.stage === 'downloading' || status.stage === 'downloaded' || status.stage === 'error') {
        setShowAppUpdateBanner(true);
      }
    });
    return off;
  }, []);

  const installAppUpdate = useCallback(() => {
    window.api.quitAndInstallUpdate?.();
  }, []);

  useEffect(() => {
    window.api.getSettings().then((s) => {
      setDownloadPath(s.downloadPath);
    });
  }, []);

  // Manual "Check now" in Settings — reuses the same status flow (and
  // banner) as the automatic startup check.
  const checkForYtDlpUpdate = useCallback(async () => {
    setShowUpdateBanner(true);
    setUpdateStatus({ stage: 'checking', message: 'Checking for yt-dlp updates…' });
    try {
      await window.api.checkYtDlpUpdate();
    } catch (e) {
      setUpdateStatus({ stage: 'error', message: String(e?.message || e) });
    }
  }, []);

  // Block copying/cutting the app's own text and the right-click context
  // menu (which would otherwise offer "Copy"/"Inspect"). Text inputs are
  // left alone so pasting a URL in and editing it still works normally.
  useEffect(() => {
    const isEditable = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);

    const blockCopyCut = (e) => {
      if (!isEditable(e.target)) e.preventDefault();
    };
    const blockContextMenu = (e) => {
      e.preventDefault();
    };
    const blockSelectShortcuts = (e) => {
      const key = e.key?.toLowerCase();
      const isCopy = (e.ctrlKey || e.metaKey) && (key === 'c' || key === 'x');
      const isSelectAll = (e.ctrlKey || e.metaKey) && key === 'a';
      if ((isCopy || isSelectAll) && !isEditable(e.target)) {
        e.preventDefault();
      }
    };

    document.addEventListener('copy', blockCopyCut);
    document.addEventListener('cut', blockCopyCut);
    document.addEventListener('contextmenu', blockContextMenu);
    document.addEventListener('keydown', blockSelectShortcuts);

    return () => {
      document.removeEventListener('copy', blockCopyCut);
      document.removeEventListener('cut', blockCopyCut);
      document.removeEventListener('contextmenu', blockContextMenu);
      document.removeEventListener('keydown', blockSelectShortcuts);
    };
  }, []);

  const chooseDownloadFolder = useCallback(async () => {
    const result = await window.api.chooseDownloadFolder();
    if (!result.cancelled) setDownloadPath(result.downloadPath);
  }, []);

  // ---------- Queue engine ----------
  // Runs one download at a time, in the order items were added. Whenever
  // the queue changes (an item finishes, gets cancelled, or a new one is
  // added) this checks whether it should kick off the next queued item.
  useEffect(() => {
    const busy = queue.some((q) => q.status === 'downloading' || q.status === 'cancelling');
    if (busy) return;
    const next = queue.find((q) => q.status === 'queued');
    if (!next) return;

    setQueue((q) => q.map((it) => (it.id === next.id ? { ...it, status: 'downloading', percent: 0 } : it)));

    window.api
      .downloadVideo({
        id: next.id,
        url: next.url,
        formatId: next.formatId,
        isAudio: next.isAudio,
        preset: next.preset,
        audioFormat: next.audioFormat,
        audioBitrate: next.audioBitrate,
        title: next.title
      })
      .then((result) => {
        setQueue((q) =>
          q.map((it) => {
            if (it.id !== next.id) return it;
            if (!result.success) {
              return result.cancelled
                ? { ...it, status: 'cancelled' }
                : { ...it, status: 'error', errorMsg: result.error || 'Download failed.' };
            }
            return { ...it, status: 'done', percent: 100, savedPath: result.filePath };
          })
        );
        if (result.success) {
          addHistoryEntry({ ...next, status: 'done', savedPath: result.filePath });
        } else if (!result.cancelled) {
          addHistoryEntry({ ...next, status: 'error', errorMsg: result.error || 'Download failed.' });
        }
      })
      .catch((e) => {
        const errorMsg = String(e?.message || e);
        setQueue((q) =>
          q.map((it) => (it.id === next.id ? { ...it, status: 'error', errorMsg } : it))
        );
        addHistoryEntry({ ...next, status: 'error', errorMsg });
      });
  }, [queue]);

  // ---------- Scheduler: hydrate + live events ----------

  // On mount, pull any tasks the main process already has persisted (e.g.
  // from before an app restart) and merge them into the queue as
  // 'scheduled' items so they show up in the Queue/Downloads lists.
  useEffect(() => {
    if (!window.api?.getScheduledDownloads) return;
    window.api.getScheduledDownloads().then((tasks) => {
      if (!Array.isArray(tasks) || !tasks.length) return;
      setQueue((q) => {
        const existingIds = new Set(q.map((it) => it.id));
        const toAdd = tasks
          .filter((t) => !existingIds.has(t.id))
          .map((t) => ({
            ...t,
            status: 'scheduled',
            percent: 0,
            speedLabel: '',
            etaLabel: '',
            savedPath: '',
            errorMsg: ''
          }));
        return toAdd.length ? [...q, ...toAdd] : q;
      });
    });
  }, []);

  // Fired by main.js the instant a scheduled task's timer goes off — flips
  // the matching queue row from 'scheduled' to 'downloading' so it starts
  // showing live progress (the actual yt-dlp process was started by main.js
  // directly, not via the renderer's queue engine, so this never double-fires it).
  useEffect(() => {
    if (!window.api?.onScheduleStarted) return;
    const off = window.api.onScheduleStarted((task) => {
      setQueue((q) => {
        const exists = q.some((it) => it.id === task.id);
        if (!exists) {
          return [...q, { ...task, status: 'downloading', percent: 0, speedLabel: '', etaLabel: '', savedPath: '', errorMsg: '' }];
        }
        return q.map((it) => (it.id === task.id ? { ...it, status: 'downloading', percent: 0 } : it));
      });
    });
    return off;
  }, []);

  // Fired by main.js once a fired scheduled task's download resolves —
  // mirrors the resolution handling of the regular queue engine below.
  useEffect(() => {
    if (!window.api?.onScheduleFinished) return;
    const off = window.api.onScheduleFinished(({ id, success, filePath, error }) => {
      setQueue((q) => {
        const target = q.find((it) => it.id === id);
        if (!target) return q;
        const updated = success
          ? { ...target, status: 'done', percent: 100, savedPath: filePath }
          : { ...target, status: 'error', errorMsg: error || 'Download failed.' };
        // Scheduling a state update from inside an updater is safe here since
        // addHistoryEntry only touches the separate `history` state, never `queue`.
        addHistoryEntry(updated);
        return q.map((it) => (it.id === id ? updated : it));
      });
    });
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Prepends a completed/failed download to the persisted history list
  // shown in the "Downloads" tab.
  const addHistoryEntry = useCallback((item) => {
    setHistory((h) => [
      {
        id: item.id,
        title: item.title,
        thumbnail: item.thumbnail,
        qualityLabel: item.qualityLabel,
        status: item.status,
        savedPath: item.savedPath || '',
        errorMsg: item.errorMsg || '',
        completedAt: Date.now()
      },
      ...h
    ]);
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
  }, []);

  const playFile = useCallback((filePath) => {
    if (!filePath) return;
    window.api.openPath(filePath);
  }, []);

  const cancelQueueItem = useCallback((item) => {
    if (item.status === 'downloading') {
      setQueue((q) => q.map((it) => (it.id === item.id ? { ...it, status: 'cancelling' } : it)));
      window.api.cancelDownload(item.id);
    } else if (item.status === 'scheduled') {
      // Tell main.js to drop the persisted task, then remove it locally.
      window.api.cancelScheduledDownload(item.id).then((result) => {
        if (result?.success !== false) {
          setQueue((q) => q.filter((it) => it.id !== item.id));
        }
      });
    } else {
      setQueue((q) => q.filter((it) => it.id !== item.id));
    }
  }, []);

  // Updates a scheduled item's target time — both on disk (via main.js) and
  // in the local queue state so the badge reflects it immediately.
  const editScheduleTime = useCallback((item, newTimeMs) => {
    window.api.updateScheduledDownload(item.id, newTimeMs).then((result) => {
      if (result?.success) {
        setQueue((q) => q.map((it) => (it.id === item.id ? { ...it, scheduledTime: newTimeMs } : it)));
      }
    });
  }, []);

  const analyze = useCallback(async (overrideUrl) => {
    const targetUrl = (typeof overrideUrl === 'string' ? overrideUrl : url).trim();
    if (!targetUrl) return;
    setError('');
    setStage('analyzing');
    setMeta(null);
    setPlaylistEntries([]);
    setPlaylistSelected({});
    try {
      const result = await window.api.fetchMetadata(targetUrl);
      if (!result.success) {
        setError(result.error || 'Could not analyze this URL.');
        setStage('idle');
        return;
      }
      if (result.data.isPlaylist) {
        setMeta(result.data);
        setPlaylistEntries(result.data.entries);
        // Everything selected by default — the user can uncheck entries
        // they don't want before hitting "Download All".
        setPlaylistSelected(Object.fromEntries(result.data.entries.map((e) => [e.id, true])));
        setStage('playlist');
        return;
      }
      setMeta(result.data);
      const defaultFormat = result.data.formats.find((f) => f.recommended) || result.data.formats[0];
      setSelectedFormat(defaultFormat);
      setStage('preview');
    } catch (e) {
      setError(String(e?.message || e));
      setStage('idle');
    }
  }, [url]);

  const reset = () => {
    setUrl('');
    setMeta(null);
    setSelectedFormat(null);
    setError('');
    setStage('idle');
    setIsDownloadingThumb(false);
    setThumbSaved(false);
    setPlaylistEntries([]);
    setPlaylistSelected({});
    setIsScheduling(false);
    setScheduleTime(msToDatetimeLocal());
  };

  const togglePlaylistEntry = useCallback((id) => {
    setPlaylistSelected((s) => ({ ...s, [id]: !s[id] }));
  }, []);

  const toggleAllPlaylistEntries = useCallback((selectAll) => {
    setPlaylistSelected(Object.fromEntries(playlistEntries.map((e) => [e.id, selectAll])));
  }, [playlistEntries]);

  // Queues every checked playlist entry at once, using the chosen quality
  // preset. Reuses the same one-at-a-time queue engine as single downloads.
  const downloadAllPlaylist = useCallback(() => {
    const preset = QUALITY_PRESETS.find((p) => p.id === playlistPreset) || QUALITY_PRESETS[0];
    const selectedEntries = playlistEntries.filter((e) => playlistSelected[e.id]);
    if (!selectedEntries.length) return;

    const items = selectedEntries.map((entry) => ({
      id: makeQueueId(),
      url: entry.url,
      preset: preset.id,
      isAudio: preset.isAudio,
      audioFormat: preset.isAudio ? playlistAudioFormat : undefined,
      audioBitrate: preset.isAudio && playlistAudioFormat !== 'wav' ? playlistAudioBitrate : undefined,
      title: entry.title,
      thumbnail: entry.thumbnail,
      qualityLabel: preset.isAudio
        ? `${playlistAudioFormat.toUpperCase()}${playlistAudioFormat !== 'wav' ? ` ${playlistAudioBitrate}kbps` : ' (Lossless)'}`
        : preset.label,
      status: 'queued',
      percent: 0,
      speedLabel: '',
      etaLabel: '',
      savedPath: '',
      errorMsg: ''
    }));
    setQueue((q) => [...q, ...items]);
    setJustQueued(true);
    setTimeout(() => setJustQueued(false), 1600);
    reset();
  }, [playlistEntries, playlistSelected, playlistPreset, playlistAudioFormat, playlistAudioBitrate]);

  // Saves the analyzed video's thumbnail, at its original resolution, to
  // the user's Downloads (or configured) folder as a .jpg/.png/.webp file.
  const downloadCurrentThumbnail = useCallback(async () => {
    if (!meta?.thumbnail) return;
    setIsDownloadingThumb(true);
    setError('');
    try {
      const result = await window.api.downloadThumbnail({ url: meta.thumbnail, title: meta.title });
      if (!result.success) throw new Error(result.error || 'Failed to download thumbnail.');
      setThumbSaved(true);
      setTimeout(() => setThumbSaved(false), 1800);
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      setIsDownloadingThumb(false);
    }
  }, [meta]);

  const addToQueue = useCallback(() => {
    if (!meta || !selectedFormat) return;
    const base = {
      url: meta.originalUrl,
      formatId: selectedFormat.id,
      isAudio: selectedFormat.isAudio,
      audioFormat: selectedFormat.isAudio ? audioFormat : undefined,
      audioBitrate: selectedFormat.isAudio && audioFormat !== 'wav' ? audioBitrate : undefined,
      title: meta.title,
      thumbnail: meta.thumbnail,
      qualityLabel: selectedFormat.isAudio
        ? `${audioFormat.toUpperCase()}${audioFormat !== 'wav' ? ` ${audioBitrate}kbps` : ' (Lossless)'}`
        : selectedFormat.label
    };

    if (isScheduling) {
      const targetMs = new Date(scheduleTime).getTime();
      if (Number.isNaN(targetMs) || targetMs <= Date.now()) {
        setError('Pick a valid time in the future to schedule this download.');
        return;
      }
      const payload = { ...base, id: makeQueueId(), scheduledTime: targetMs };
      window.api.scheduleDownload(payload).then((result) => {
        if (!result.success) {
          setError(result.error || 'Could not schedule this download.');
          return;
        }
        setQueue((q) => [
          ...q,
          { ...payload, status: 'scheduled', percent: 0, speedLabel: '', etaLabel: '', savedPath: '', errorMsg: '' }
        ]);
        setJustQueued(true);
        setTimeout(() => setJustQueued(false), 1600);
        reset();
      });
      return;
    }

    const item = {
      ...base,
      id: makeQueueId(),
      status: 'queued',
      percent: 0,
      speedLabel: '',
      etaLabel: '',
      savedPath: '',
      errorMsg: ''
    };
    setQueue((q) => [...q, item]);
    setJustQueued(true);
    setTimeout(() => setJustQueued(false), 1600);
    reset();
  }, [meta, selectedFormat, audioFormat, audioBitrate, isScheduling, scheduleTime]);

  const pasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
        setJustPasted(true);
        setTimeout(() => setJustPasted(false), 900);
      }
    } catch {
      setError('Could not read clipboard. Grant clipboard permission and try again.');
    }
  }, []);

  const runSearch = useCallback(async () => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    setIsSearching(true);
    setSearchError('');
    setSearchResults([]);
    setSearchPage(1);
    setHasMoreResults(false);
    try {
      const result = await window.api.search(searchPlatform, trimmed, 1);
      if (!result.success) {
        setSearchError(result.error || 'Search failed. Please try again.');
        return;
      }
      const results = result.results || [];
      setSearchResults(results);
      setHasMoreResults(results.length === SEARCH_PAGE_SIZE);
      if (!results.length) setSearchError('No results found. Try a different keyword.');
    } catch (e) {
      setSearchError(String(e?.message || e));
    } finally {
      setIsSearching(false);
    }
  }, [searchQuery, searchPlatform]);

  // Fetches and appends the next page of results to the existing grid,
  // deduping anything that happens to reappear across pages.
  const loadMoreResults = useCallback(async () => {
    const trimmed = searchQuery.trim();
    if (!trimmed || isLoadingMore) return;
    const nextPage = searchPage + 1;
    setIsLoadingMore(true);
    setSearchError('');
    try {
      const result = await window.api.search(searchPlatform, trimmed, nextPage);
      if (!result.success) {
        setSearchError(result.error || 'Could not load more results.');
        return;
      }
      const newItems = result.results || [];
      setSearchResults((prev) => {
        const seen = new Set(prev.map((p) => `${p.platform}-${p.id}`));
        const deduped = newItems.filter((it) => !seen.has(`${it.platform}-${it.id}`));
        return [...prev, ...deduped];
      });
      setSearchPage(nextPage);
      setHasMoreResults(newItems.length === SEARCH_PAGE_SIZE);
    } catch (e) {
      setSearchError(String(e?.message || e));
    } finally {
      setIsLoadingMore(false);
    }
  }, [searchQuery, searchPlatform, searchPage, isLoadingMore]);

  // Clicking Download on a search result opens SearchDownloadModal, which
  // probes all available formats (including any 4K/8K ones yt-dlp finds)
  // plus thumbnail/audio-only options. This callback fires once the user
  // has actually picked a quality inside that modal, and drops the result
  // straight into the same download queue used by the direct-link tab.
  const queueFromSearchModal = useCallback((sourceItem, entry) => {
    const { scheduledTime, ...rest } = entry;

    if (scheduledTime) {
      const payload = { id: makeQueueId(), scheduledTime, ...rest };
      window.api.scheduleDownload(payload).then((result) => {
        if (!result.success) return;
        setQueue((q) => [
          ...q,
          { ...payload, status: 'scheduled', percent: 0, speedLabel: '', etaLabel: '', savedPath: '', errorMsg: '' }
        ]);
        setSearchQueuedIds((s) => ({ ...s, [sourceItem.id]: true }));
        setJustQueued(true);
        setTimeout(() => setJustQueued(false), 1600);
      });
      return;
    }

    const qitem = {
      id: makeQueueId(),
      status: 'queued',
      percent: 0,
      speedLabel: '',
      etaLabel: '',
      savedPath: '',
      errorMsg: '',
      ...rest
    };
    setQueue((q) => [...q, qitem]);
    setSearchQueuedIds((s) => ({ ...s, [sourceItem.id]: true }));
    setJustQueued(true);
    setTimeout(() => setJustQueued(false), 1600);
  }, []);

  const activeCount = queue.filter((q) => q.status === 'downloading' || q.status === 'cancelling' || q.status === 'queued').length;

  return (
    <div className="app-shell">
      <MeshBackground />

      <div className="titlebar">
        <div className="brand">
          <motion.span
            animate={{ rotate: [0, 8, -8, 0] }}
            transition={{ repeat: Infinity, duration: 5, ease: 'easeInOut' }}
            style={{ display: 'inline-flex' }}
          >
            <IconBrand />
          </motion.span>
          UNIVERSAL VIDEO DOWNLOADER
        </div>
        <div className="window-controls">
          <NetworkStatus />
          <button title="Report Issue / Feedback" onClick={() => setShowReport(true)}><IconBug /></button>
          <button title="Settings" onClick={() => setShowSettings(true)}><IconSettings /></button>
          <button onClick={() => window.api.windowControl('minimize')}>&#8211;</button>
          <button onClick={() => window.api.windowControl('maximize')}>&#9723;</button>
          <button className="close-btn" onClick={() => window.api.windowControl('close')}>&#10005;</button>
        </div>
      </div>

      <AnimatePresence>
        {showAppUpdateBanner && appUpdate.stage !== 'idle' && appUpdate.stage !== 'not-available' && (
          <motion.div
            key="app-update-banner"
            className="glass-card glow-border app-update-banner"
            initial={{ opacity: 0, y: -24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -24, scale: 0.96 }}
            transition={springy}
          >
            {appUpdate.stage === 'available' && (
              <>
                <motion.span
                  animate={{ scale: [1, 1.15, 1] }}
                  transition={{ repeat: Infinity, duration: 1.6, ease: 'easeInOut' }}
                  style={{ display: 'inline-flex', color: 'var(--accent-2)' }}
                >
                  <IconDownload />
                </motion.span>
                <div className="app-update-text">
                  <div className="app-update-title">Update available{appUpdate.version ? ` — v${appUpdate.version}` : ''}</div>
                  <div className="app-update-sub">Downloading in the background…</div>
                </div>
                <button className="icon-btn" onClick={() => setShowAppUpdateBanner(false)}>Dismiss</button>
              </>
            )}

            {appUpdate.stage === 'downloading' && (
              <>
                <div className="app-update-progress-ring">
                  <svg width="34" height="34" viewBox="0 0 34 34">
                    <circle cx="17" cy="17" r="14" stroke="rgba(255,255,255,0.12)" strokeWidth="4" fill="none" />
                    <motion.circle
                      cx="17" cy="17" r="14"
                      stroke="url(#brandGrad)"
                      strokeWidth="4"
                      fill="none"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 14}
                      animate={{ strokeDashoffset: 2 * Math.PI * 14 * (1 - (appUpdate.percent || 0) / 100) }}
                      transform="rotate(-90 17 17)"
                      transition={{ type: 'spring', stiffness: 60, damping: 16 }}
                    />
                  </svg>
                </div>
                <div className="app-update-text">
                  <div className="app-update-title">Downloading update…</div>
                  <div className="app-update-sub">{Math.round(appUpdate.percent || 0)}%</div>
                </div>
              </>
            )}

            {appUpdate.stage === 'downloaded' && (
              <>
                <span style={{ color: 'var(--success)', display: 'inline-flex' }}><IconCheck /></span>
                <div className="app-update-text">
                  <div className="app-update-title">Update ready{appUpdate.version ? ` — v${appUpdate.version}` : ''}</div>
                  <div className="app-update-sub">Restart to install the new version.</div>
                </div>
                <motion.button
                  className="btn"
                  whileTap={{ scale: 0.96 }}
                  whileHover={{ scale: 1.02 }}
                  onClick={installAppUpdate}
                >
                  <IconRefresh /> Restart &amp; Install Update
                </motion.button>
              </>
            )}

            {appUpdate.stage === 'error' && (
              <>
                <span style={{ color: 'var(--error)', display: 'inline-flex' }}><IconAlert /></span>
                <div className="app-update-text">
                  <div className="app-update-title">Update check failed</div>
                  <div className="app-update-sub">{appUpdate.message || 'Please try again later.'}</div>
                </div>
                <button className="icon-btn" onClick={() => setShowAppUpdateBanner(false)}>Dismiss</button>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showSettings && (
          <motion.div
            className="settings-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowSettings(false)}
          >
            <motion.div
              className="glass-card glow-border settings-modal"
              onClick={(e) => e.stopPropagation()}
              initial={{ opacity: 0, y: 18, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 18, scale: 0.97 }}
              transition={springy}
            >
              <div className="settings-header">
                <div className="meta-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <IconSettings /> Settings
                </div>
                <button className="icon-btn" onClick={() => setShowSettings(false)}><IconX /></button>
              </div>

              <div className="meta-sub" style={{ marginBottom: 8 }}>Download folder</div>
              <div className="settings-path-row">
                <div className="settings-path" title={downloadPath}>{downloadPath || 'Loading…'}</div>
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  whileHover={{ scale: 1.02 }}
                  className="btn ghost"
                  onClick={chooseDownloadFolder}
                >
                  <IconFolder /> Change
                </motion.button>
              </div>

              <div className="meta-sub" style={{ marginTop: 20, marginBottom: 8 }}>yt-dlp engine</div>
              <div className="settings-path-row">
                <div className="settings-path" style={{ flex: 1 }}>
                  {updateStatus.stage === 'checking' ? updateStatus.message : updateStatus.message || 'Checked automatically on launch.'}
                </div>
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  whileHover={{ scale: 1.02 }}
                  className="btn ghost"
                  onClick={checkForYtDlpUpdate}
                  disabled={updateStatus.stage === 'checking'}
                >
                  {updateStatus.stage === 'checking' ? (
                    <motion.span
                      animate={{ rotate: 360 }}
                      transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
                      style={{ display: 'inline-flex' }}
                    >
                      <IconRefresh />
                    </motion.span>
                  ) : (
                    <IconRefresh />
                  )}
                  Check now
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {previewItem && <PreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />}
      </AnimatePresence>

      <AnimatePresence>
        {downloadModalItem && (
          <SearchDownloadModal
            item={downloadModalItem}
            onClose={() => setDownloadModalItem(null)}
            onQueue={(entry) => queueFromSearchModal(downloadModalItem, entry)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showReport && <ReportIssueModal onClose={() => setShowReport(false)} />}
      </AnimatePresence>

      <div className="tab-nav">
        <motion.button
          className={`tab-btn ${activeTab === 'downloader' ? 'active' : ''}`}
          onClick={() => setActiveTab('downloader')}
          whileTap={{ scale: 0.96 }}
        >
          <IconLink /> Direct Link
          {activeTab === 'downloader' && <motion.div className="tab-underline" layoutId="tabUnderline" transition={springy} />}
        </motion.button>
        <motion.button
          className={`tab-btn ${activeTab === 'converter' ? 'active' : ''}`}
          onClick={() => setActiveTab('converter')}
          whileTap={{ scale: 0.96 }}
        >
          <IconMusic /> Converter
          {activeTab === 'converter' && <motion.div className="tab-underline" layoutId="tabUnderline" transition={springy} />}
        </motion.button>
        <motion.button
          className={`tab-btn ${activeTab === 'search' ? 'active' : ''}`}
          onClick={() => setActiveTab('search')}
          whileTap={{ scale: 0.96 }}
        >
          <IconCompass /> Search &amp; Explore
          {activeTab === 'search' && <motion.div className="tab-underline" layoutId="tabUnderline" transition={springy} />}
        </motion.button>
        <motion.button
          className={`tab-btn ${activeTab === 'downloads' ? 'active' : ''}`}
          onClick={() => setActiveTab('downloads')}
          whileTap={{ scale: 0.96 }}
        >
          <IconHistory /> Downloads
          {activeCount > 0 && <span className="badge" style={{ marginLeft: 4 }}>{activeCount}</span>}
          {activeTab === 'downloads' && <motion.div className="tab-underline" layoutId="tabUnderline" transition={springy} />}
        </motion.button>
        <motion.button
          className={`tab-btn ${activeTab === 'logs' ? 'active' : ''}`}
          onClick={() => setActiveTab('logs')}
          whileTap={{ scale: 0.96 }}
        >
          <IconTerminal /> Logs
          {activeTab === 'logs' && <motion.div className="tab-underline" layoutId="tabUnderline" transition={springy} />}
        </motion.button>
      </div>

      {activeTab === 'downloader' && (
      <div className="content">
        <AnimatePresence>
          {showUpdateBanner && (
            <motion.div
              key="update-banner"
              className="glass-card update-banner"
              style={{ marginTop: 8, marginBottom: 4 }}
              initial={{ opacity: 0, y: -14, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -14, scale: 0.97 }}
              transition={springy}
            >
              {updateStatus.stage === 'checking' && (
                <motion.span
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
                  style={{ display: 'inline-flex', width: 14, height: 14 }}
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none">
                    <circle cx="12" cy="12" r="9" stroke="rgba(255,255,255,0.15)" strokeWidth="3" />
                    <path d="M21 12a9 9 0 0 0-9-9" stroke="#7c5cff" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                </motion.span>
              )}
              {updateStatus.stage === 'done' && <span style={{ color: 'var(--success)' }}>✓</span>}
              {updateStatus.stage === 'error' && <span style={{ color: 'var(--error)' }}>⚠</span>}
              <span style={{ color: 'var(--text-secondary)', flex: 1 }}>{updateStatus.message}</span>
              {updateStatus.stage !== 'checking' && (
                <button className="icon-btn" onClick={() => setShowUpdateBanner(false)}>Dismiss</button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div className="hero" {...stagger(0)}>
          <h1>Download any video. Instantly.</h1>
          <p>Paste a link from YouTube, TikTok, Instagram, and more — 100% local, no watermark.</p>
        </motion.div>

        <motion.div className="glass-card glow-border url-bar" {...stagger(0.08)}>
          <div className="input-wrap">
            <IconLink />
            <input
              placeholder="Paste video URL here…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && analyze()}
              disabled={stage === 'analyzing'}
            />
            <motion.button
              type="button"
              className="paste-btn"
              onClick={pasteFromClipboard}
              whileTap={{ scale: 0.88, rotate: -8 }}
              whileHover={{ scale: 1.08 }}
              animate={justPasted ? { scale: [1, 1.25, 1] } : {}}
              transition={springy}
              title="Paste from clipboard"
            >
              <IconPaste />
            </motion.button>
          </div>
          <motion.button
            whileTap={{ scale: 0.94 }}
            whileHover={{ scale: 1.03, boxShadow: '0 10px 34px rgba(124,92,255,0.55)' }}
            className="btn"
            onClick={analyze}
            disabled={stage === 'analyzing' || !url.trim()}
          >
            <span className="btn-shimmer" />
            {stage === 'analyzing' ? (
              <motion.span
                animate={{ rotate: 360 }}
                transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
                style={{ display: 'inline-flex' }}
              >
                <IconSparkAnalyze />
              </motion.span>
            ) : (
              <IconSparkAnalyze />
            )}
            {stage === 'analyzing' ? 'Analyzing…' : 'Analyze'}
          </motion.button>
        </motion.div>

        <AnimatePresence>
          {error && (
            <motion.div className="error-banner" {...fadeSlide}>
              <IconAlert />
              {error}
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {stage === 'preview' && meta && (
            <motion.div key="preview" className="glass-card media-grid" {...fadeSlide}>
              <motion.div {...stagger(0.05)}>
                <div className="thumb-wrap">
                  {selectedFormat && !selectedFormat.isAudio ? (
                    <video src={meta.streamUrl} poster={meta.thumbnail} controls />
                  ) : (
                    <img src={meta.thumbnail} alt={meta.title} />
                  )}
                  <div className="duration-chip">{formatDuration(meta.duration)}</div>
                </div>
                <div className="meta-title">{meta.title}</div>
                <div className="meta-sub">{meta.uploader} · {meta.platform}</div>
              </motion.div>

              <motion.div {...stagger(0.15)}>
                <div className="meta-sub" style={{ marginBottom: 8 }}>Choose quality</div>
                <div className="quality-list">
                  {meta.formats.map((f, i) => (
                    <motion.div
                      key={f.id}
                      className={`quality-option ${selectedFormat?.id === f.id ? 'selected' : ''}`}
                      onClick={() => setSelectedFormat(f)}
                      initial={{ opacity: 0, x: 12 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ ...springy, delay: 0.05 * i }}
                      whileHover={{ x: 3 }}
                      whileTap={{ scale: 0.98 }}
                    >
                      <span className="quality-radio">
                        {selectedFormat?.id === f.id && (
                          <motion.span
                            className="quality-radio-dot"
                            layoutId="radioDot"
                            transition={springy}
                          />
                        )}
                      </span>
                      <div className="quality-option-text">
                        <div className="label">{f.label}</div>
                        <div className="sub">{f.sizeLabel || 'Size varies'}</div>
                      </div>
                      {f.recommended && <span className="badge">BEST</span>}
                    </motion.div>
                  ))}
                </div>

                <AnimatePresence>
                  {selectedFormat?.isAudio && (
                    <motion.div
                      {...fadeSlide}
                      style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}
                    >
                      <select
                        className="preset-select"
                        value={audioFormat}
                        onChange={(e) => setAudioFormat(e.target.value)}
                        title="Audio format"
                      >
                        <option value="mp3">MP3</option>
                        <option value="m4a">M4A</option>
                        <option value="wav">WAV</option>
                      </select>
                      {audioFormat !== 'wav' && (
                        <select
                          className="preset-select"
                          value={audioBitrate}
                          onChange={(e) => setAudioBitrate(e.target.value)}
                          title="Audio bitrate"
                        >
                          <option value="320">320 kbps — Ultra HQ</option>
                          <option value="192">192 kbps — Medium</option>
                          <option value="128">128 kbps — Standard</option>
                        </select>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>

                <div
                  className={`schedule-toggle-row ${isScheduling ? 'active' : ''}`}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16, cursor: 'pointer' }}
                  onClick={() => setIsScheduling((s) => !s)}
                >
                  <span className={`schedule-switch ${isScheduling ? 'on' : ''}`}>
                    <motion.span className="schedule-switch-knob" layout transition={springy} />
                  </span>
                  <span className="meta-sub" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <IconClock /> Schedule for later
                  </span>
                </div>

                <AnimatePresence>
                  {isScheduling && (
                    <motion.div {...fadeSlide} style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                      <input
                        type="datetime-local"
                        className="preset-select"
                        value={scheduleTime}
                        min={msToDatetimeLocal(Date.now())}
                        onChange={(e) => setScheduleTime(e.target.value)}
                        style={{ flex: 1, minWidth: 200 }}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>

                <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    whileHover={{ scale: 1.02, boxShadow: '0 10px 34px rgba(124,92,255,0.55)' }}
                    className="btn"
                    style={{ flex: 1, minWidth: 180 }}
                    onClick={addToQueue}
                    animate={justQueued ? { scale: [1, 1.04, 1] } : {}}
                    transition={springy}
                  >
                    <span className="btn-shimmer" />
                    {isScheduling ? <IconClock /> : <IconQueue />}
                    {isScheduling
                      ? `Schedule — ${formatScheduleLabel(new Date(scheduleTime).getTime())}`
                      : `Add to Queue — ${selectedFormat?.isAudio ? audioFormat.toUpperCase() : selectedFormat?.label}`}
                  </motion.button>
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    whileHover={{ scale: 1.02 }}
                    className="btn ghost"
                    onClick={downloadCurrentThumbnail}
                    disabled={isDownloadingThumb || !meta?.thumbnail}
                    title="Save the high-resolution thumbnail to your PC"
                  >
                    {isDownloadingThumb ? (
                      <motion.span
                        animate={{ rotate: 360 }}
                        transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
                        style={{ display: 'inline-flex' }}
                      >
                        <IconSparkAnalyze />
                      </motion.span>
                    ) : thumbSaved ? (
                      <IconCheck />
                    ) : (
                      <IconImage />
                    )}
                    {isDownloadingThumb ? 'Saving…' : thumbSaved ? 'Saved!' : 'Download Thumbnail'}
                  </motion.button>
                  <motion.button whileTap={{ scale: 0.95 }} whileHover={{ scale: 1.02 }} className="btn ghost" onClick={reset}>
                    Cancel
                  </motion.button>
                </div>
              </motion.div>
            </motion.div>
          )}

          {stage === 'playlist' && meta && (
            <motion.div key="playlist" className="glass-card" {...fadeSlide}>
              <div className="meta-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <IconLayers /> {meta.playlistTitle || 'Playlist'}
              </div>
              <div className="meta-sub">{playlistEntries.length} videos found</div>

              <div className="playlist-toolbar">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <button className="btn ghost" style={{ padding: '7px 12px' }} onClick={() => toggleAllPlaylistEntries(true)}>
                    Select all
                  </button>
                  <button className="btn ghost" style={{ padding: '7px 12px' }} onClick={() => toggleAllPlaylistEntries(false)}>
                    Select none
                  </button>
                </div>
                <select
                  className="preset-select"
                  value={playlistPreset}
                  onChange={(e) => setPlaylistPreset(e.target.value)}
                >
                  {QUALITY_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </div>

              {playlistPreset === 'audio' && (
                <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  <select
                    className="preset-select"
                    value={playlistAudioFormat}
                    onChange={(e) => setPlaylistAudioFormat(e.target.value)}
                    title="Audio format"
                  >
                    <option value="mp3">MP3</option>
                    <option value="m4a">M4A</option>
                    <option value="wav">WAV</option>
                  </select>
                  {playlistAudioFormat !== 'wav' && (
                    <select
                      className="preset-select"
                      value={playlistAudioBitrate}
                      onChange={(e) => setPlaylistAudioBitrate(e.target.value)}
                      title="Audio bitrate"
                    >
                      <option value="320">320 kbps — Ultra HQ</option>
                      <option value="192">192 kbps — Medium</option>
                      <option value="128">128 kbps — Standard</option>
                    </select>
                  )}
                </div>
              )}

              <div className="playlist-grid">
                {playlistEntries.map((entry) => {
                  const selected = !!playlistSelected[entry.id];
                  return (
                    <motion.div
                      key={entry.id}
                      className={`playlist-item ${selected ? 'selected' : ''}`}
                      onClick={() => togglePlaylistEntry(entry.id)}
                      whileTap={{ scale: 0.98 }}
                      layout
                    >
                      <div className="playlist-item-thumb">
                        {entry.thumbnail ? <img src={entry.thumbnail} alt={entry.title} /> : null}
                        <div className="playlist-item-check">{selected && <IconCheck />}</div>
                        <div className="playlist-item-duration">{formatDuration(entry.duration)}</div>
                      </div>
                      <div className="playlist-item-title" title={entry.title}>{entry.title}</div>
                      <div className="playlist-item-sub">{entry.uploader}</div>
                    </motion.div>
                  );
                })}
              </div>

              <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  whileHover={{ scale: 1.02, boxShadow: '0 10px 34px rgba(124,92,255,0.55)' }}
                  className="btn"
                  style={{ flex: 1, minWidth: 220 }}
                  onClick={downloadAllPlaylist}
                  disabled={!playlistEntries.some((e) => playlistSelected[e.id])}
                  animate={justQueued ? { scale: [1, 1.04, 1] } : {}}
                  transition={springy}
                >
                  <span className="btn-shimmer" />
                  <IconQueue />
                  Download All ({playlistEntries.filter((e) => playlistSelected[e.id]).length})
                </motion.button>
                <motion.button whileTap={{ scale: 0.95 }} whileHover={{ scale: 1.02 }} className="btn ghost" onClick={reset}>
                  Cancel
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div style={{ marginTop: 30 }} {...stagger(0.1)}>
          <div className="meta-sub" style={{ marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconQueue /> Queue {queue.length > 0 && <span style={{ opacity: 0.6 }}>· {activeCount} pending</span>}
          </div>

          {queue.length === 0 ? (
            <div className="glass-card queue-empty">
              <IconDownload />
              <span>Downloads you queue will line up here.</span>
            </div>
          ) : (
            <div className="glass-card queue-list-card">
              <AnimatePresence initial={false}>
                {queue.map((item, i) => (
                  <QueueItemRow
                    key={item.id}
                    item={item}
                    index={i}
                    onCancel={cancelQueueItem}
                    onShowInFolder={(p) => window.api.showInFolder(p)}
                    onPlay={playFile}
                    onEditSchedule={editScheduleTime}
                  />
                ))}
              </AnimatePresence>
            </div>
          )}
        </motion.div>
      </div>
      )}

      {activeTab === 'converter' && (
      <div className="content">
        <motion.div className="hero" {...stagger(0)}>
          <h1>Local Video → Audio Converter</h1>
          <p>Convert any video file on your PC into high-quality audio — 100% offline, zero data usage.</p>
        </motion.div>

        <motion.div className="glass-card glow-border" style={{ padding: 24 }} {...stagger(0.08)}>
          {!convVideo && (
            <div
              className={`converter-dropzone ${convIsDragging ? 'dragging' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setConvIsDragging(true); }}
              onDragLeave={() => setConvIsDragging(false)}
              onDrop={handleConverterDrop}
            >
              <motion.div
                animate={{ y: convIsDragging ? [-2, 2, -2] : 0 }}
                transition={{ repeat: convIsDragging ? Infinity : 0, duration: 1.1, ease: 'easeInOut' }}
                style={{ color: 'var(--accent-2)' }}
              >
                <IconUpload />
              </motion.div>
              <div className="converter-dropzone-title">Drag &amp; drop a video file here</div>
              <div className="converter-dropzone-sub">MP4 · MKV · AVI · MOV · WEBM · FLV — fully offline, nothing leaves your PC</div>
              <motion.button
                type="button"
                className="btn"
                whileTap={{ scale: 0.97 }}
                whileHover={{ scale: 1.02 }}
                onClick={handleConverterSelectFile}
              >
                <IconFolder /> Select Video File
              </motion.button>
            </div>
          )}

          <AnimatePresence>
            {convVideo && (
              <motion.div key="conv-file" {...fadeSlide}>
                <div className="converter-file-card">
                  <div className="converter-file-icon"><IconFileVideo /></div>
                  <div className="converter-file-info">
                    <div className="converter-file-name" title={convVideo.fileName}>{convVideo.fileName}</div>
                    <div className="converter-file-meta">
                      <span><IconClock /> {formatDuration(convVideo.durationSeconds)}</span>
                      <span>•</span>
                      <span>{formatFileSize(convVideo.fileSizeBytes)}</span>
                    </div>
                  </div>
                  {!convIsConverting && (
                    <button className="icon-btn" onClick={resetConverterFile} title="Choose a different file">
                      <IconX />
                    </button>
                  )}
                </div>

                {!convIsConverting && !convResult && (
                  <motion.div {...fadeSlide} style={{ marginTop: 18 }}>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      <select
                        className="preset-select"
                        value={convAudioFormat}
                        onChange={(e) => setConvAudioFormat(e.target.value)}
                        title="Output audio format"
                      >
                        <option value="mp3">MP3</option>
                        <option value="m4a">M4A</option>
                        <option value="wav">WAV (Lossless)</option>
                        <option value="flac">FLAC (Lossless)</option>
                      </select>
                      {convAudioFormat !== 'wav' && convAudioFormat !== 'flac' && (
                        <select
                          className="preset-select"
                          value={convBitrate}
                          onChange={(e) => setConvBitrate(e.target.value)}
                          title="Audio bitrate"
                        >
                          <option value="320">320 kbps (Ultra HQ)</option>
                          <option value="256">256 kbps</option>
                          <option value="192">192 kbps (Standard)</option>
                          <option value="128">128 kbps (Low)</option>
                        </select>
                      )}
                    </div>

                    <div className="converter-output-row">
                      <IconFolder />
                      <span className="converter-output-path" title={convOutputFolder}>{convOutputFolder || 'Choose an output folder…'}</span>
                      <button className="icon-btn" onClick={handleConverterChooseOutputFolder}>Change</button>
                    </div>

                    {convError && (
                      <div className="error-banner" style={{ marginTop: 14 }}>
                        <IconAlert /> {convError}
                      </div>
                    )}

                    <motion.button
                      type="button"
                      className="btn"
                      style={{ width: '100%', marginTop: 16 }}
                      whileTap={{ scale: 0.97 }}
                      whileHover={{ scale: 1.01 }}
                      onClick={startConversion}
                      disabled={!convOutputFolder}
                    >
                      <IconMusic /> Convert to {convAudioFormat.toUpperCase()}
                    </motion.button>
                  </motion.div>
                )}

                {convIsConverting && (
                  <motion.div {...fadeSlide} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, marginTop: 22 }}>
                    <CircularProgress percent={convPercent} size={170} stroke={11} />
                    <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                      Converting to {convAudioFormat.toUpperCase()}…
                    </div>
                    <motion.button
                      type="button"
                      className="btn ghost cancel-download-btn"
                      whileTap={{ scale: 0.97 }}
                      onClick={cancelConversion}
                    >
                      <IconX /> Cancel
                    </motion.button>
                  </motion.div>
                )}

                <AnimatePresence>
                  {convResult && (
                    <motion.div
                      key="conv-toast"
                      className={`report-toast ${convToast?.type === 'error' ? 'error' : 'success'}`}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                    >
                      <IconCheck />
                      <span style={{ flex: 1 }}>Conversion complete — saved as {convResult.outputPath.split(/[\\/]/).pop()}</span>
                      <button className="icon-btn" onClick={openConvertedFolder}><IconFolder /> Open Folder</button>
                      <button className="icon-btn" onClick={resetConverterFile}>Convert another</button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {!convVideo && convError && (
              <motion.div key="conv-drop-error" className="error-banner" {...fadeSlide} style={{ marginTop: 14 }}>
                <IconAlert /> {convError}
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {convToast && (
              <motion.div
                key="conv-generic-toast"
                className={`report-toast ${convToast.type}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                {convToast.type === 'success' ? <IconCheck /> : <IconAlert />}
                {convToast.message}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
      )}

      {activeTab === 'search' && (
      <div className="content">
        <motion.div className="hero" {...stagger(0)}>
          <h1>Search &amp; Explore</h1>
          <p>Find YouTube videos without leaving the app, then pick a quality and download.</p>
        </motion.div>

        <motion.div className="glass-card glow-border url-bar search-bar" {...stagger(0.08)}>
          <div className="input-wrap">
            <IconSearch />
            <input
              placeholder="Search YouTube…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runSearch()}
              disabled={isSearching}
            />
          </div>
          <motion.button
            whileTap={{ scale: 0.94 }}
            whileHover={{ scale: 1.03, boxShadow: '0 10px 34px rgba(124,92,255,0.55)' }}
            className="btn"
            onClick={runSearch}
            disabled={isSearching || !searchQuery.trim()}
          >
            <span className="btn-shimmer" />
            {isSearching ? (
              <motion.span
                animate={{ rotate: 360 }}
                transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
                style={{ display: 'inline-flex' }}
              >
                <IconSparkAnalyze />
              </motion.span>
            ) : (
              <IconSearch />
            )}
            {isSearching ? 'Searching…' : 'Search'}
          </motion.button>
        </motion.div>

        <AnimatePresence>
          {searchError && (
            <motion.div className="error-banner" {...fadeSlide}>
              <IconAlert />
              {searchError}
            </motion.div>
          )}
        </AnimatePresence>

        {searchResults.length > 0 && (
          <>
            <motion.div className="search-grid" {...stagger(0.1)}>
              <AnimatePresence>
                {searchResults.map((item, i) => (
                  <SearchResultCard
                    key={`${item.platform}-${item.id}`}
                    item={item}
                    index={i}
                    onDownload={setDownloadModalItem}
                    onPreview={setPreviewItem}
                    isDownloading={false}
                    isQueued={!!searchQueuedIds[item.id]}
                  />
                ))}
              </AnimatePresence>
            </motion.div>

            {hasMoreResults && (
              <motion.div
                style={{ display: 'flex', justifyContent: 'center', marginTop: 24 }}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={springy}
              >
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  whileHover={{ scale: 1.03 }}
                  className="btn ghost"
                  onClick={loadMoreResults}
                  disabled={isLoadingMore}
                >
                  {isLoadingMore ? (
                    <motion.span
                      animate={{ rotate: 360 }}
                      transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
                      style={{ display: 'inline-flex' }}
                    >
                      <IconSparkAnalyze />
                    </motion.span>
                  ) : (
                    <IconCompass />
                  )}
                  {isLoadingMore ? 'Loading…' : 'Load More'}
                </motion.button>
              </motion.div>
            )}
          </>
        )}

        {!isSearching && !searchResults.length && !searchError && (
          <div className="glass-card queue-empty" style={{ marginTop: 24 }}>
            <IconCompass />
            <span>Search results will appear here as a browsable grid.</span>
          </div>
        )}
      </div>
      )}

      {activeTab === 'downloads' && (
      <div className="content">
        <motion.div className="hero" {...stagger(0)}>
          <h1>Downloads</h1>
          <p>Active downloads and your download history, all in one place.</p>
        </motion.div>

        <div className="section-heading">
          <IconQueue /> Active {activeCount > 0 && <span>· {activeCount}</span>}
        </div>
        {queue.length === 0 ? (
          <div className="glass-card queue-empty">
            <IconDownload />
            <span>Nothing downloading right now.</span>
          </div>
        ) : (
          <div className="glass-card queue-list-card">
            <AnimatePresence initial={false}>
              {queue.map((item, i) => (
                <QueueItemRow
                  key={item.id}
                  item={item}
                  index={i}
                  onCancel={cancelQueueItem}
                  onShowInFolder={(p) => window.api.showInFolder(p)}
                  onPlay={playFile}
                  onEditSchedule={editScheduleTime}
                />
              ))}
            </AnimatePresence>
          </div>
        )}

        <div className="section-heading" style={{ justifyContent: 'space-between' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconHistory /> History
          </span>
          {history.length > 0 && (
            <button className="icon-btn" onClick={clearHistory}>Clear</button>
          )}
        </div>
        {history.length === 0 ? (
          <div className="glass-card history-empty">
            <IconHistory />
            <span>Completed downloads will show up here.</span>
          </div>
        ) : (
          <div className="glass-card queue-list-card">
            <AnimatePresence initial={false}>
              {history.map((item, i) => (
                <motion.div
                  key={`${item.id}-${item.completedAt}`}
                  className="history-item"
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10, height: 0 }}
                  transition={{ ...springy, delay: 0.02 * i }}
                  layout
                >
                  <div className="history-item-thumb">
                    {item.thumbnail ? <img src={item.thumbnail} alt={item.title} /> : null}
                  </div>
                  <div className="history-item-body">
                    <div className="history-item-title" title={item.title}>{item.title}</div>
                    <div className="history-item-sub">
                      {item.status === 'done' ? (
                        <>
                          <span className="badge quality-badge">{item.qualityLabel}</span>{' '}
                          {new Date(item.completedAt).toLocaleString()}
                        </>
                      ) : (
                        <span style={{ color: 'var(--error)' }}>{item.errorMsg || 'Failed'}</span>
                      )}
                    </div>
                  </div>
                  <div className="queue-item-actions">
                    {item.status === 'done' && (
                      <>
                        <motion.button
                          whileTap={{ scale: 0.9 }}
                          whileHover={{ scale: 1.08 }}
                          className="icon-btn-round success"
                          title="Play"
                          onClick={() => playFile(item.savedPath)}
                        >
                          <IconPlay />
                        </motion.button>
                        <motion.button
                          whileTap={{ scale: 0.9 }}
                          whileHover={{ scale: 1.08 }}
                          className="icon-btn-round success"
                          title="Show in folder"
                          onClick={() => window.api.showInFolder(item.savedPath)}
                        >
                          <IconFolder />
                        </motion.button>
                      </>
                    )}
                    {item.status === 'error' && <span className="icon-btn-round static error"><IconAlert /></span>}
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
      )}

      {activeTab === 'logs' && (
      <div className="content">
        <motion.div className="hero" {...stagger(0)}>
          <h1>Debug Logs / Console</h1>
          <p>Live stdout/stderr from yt-dlp and FFmpeg, streamed in real time as downloads run.</p>
        </motion.div>

        <LogsPanel logs={logs} onClear={clearLogs} />
      </div>
      )}

      <AnimatePresence>
        {clipboardToast && (
          <motion.div
            key="clipboard-toast"
            className="report-toast"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.96 }}
            transition={springy}
          >
            <IconLink />
            <span style={{ flex: 1 }}>Video Link Detected! Import to Download?</span>
            <button
              className="icon-btn"
              style={{ background: 'var(--accent)', color: '#fff' }}
              onClick={importClipboardUrl}
            >
              Import
            </button>
            <button className="icon-btn" onClick={dismissClipboardToast}>Dismiss</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
