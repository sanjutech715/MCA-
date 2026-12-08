const { Chess } = require('chess.js');

function canonicalJson(val) {
  if (val === null || typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) {
    return '[' + val.map((v) => canonicalJson(v === undefined ? null : v)).join(',') + ']';
  }
  const keys = Object.keys(val)
    .filter((k) => val[k] !== undefined)
    .sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(val[k])).join(',') + '}';
}

function parsePositiveId(raw, label = 'ID') {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    const e = new Error(`Invalid ${label}`);
    e.status = 400;
    throw e;
  }
  return n;
}

/**
 * Validates and sanitizes profile photo URLs to block javascript:, data:text/html,
 * and SVG XSS vectors while allowing https/http URLs and small safe raster data URIs.
 */
function sanitizePhotoUrl(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const s = String(raw).trim();
  if (s.length > 550000) {
    const e = new Error('Profile photo exceeds maximum allowed size');
    e.status = 400;
    throw e;
  }
  if (/^https?:\/\/[^\s<>"]+$/i.test(s)) {
    return s;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(s)) {
    return s;
  }
  const e = new Error('Photo must be an http(s) URL or PNG/JPEG/WEBP/GIF image upload');
  e.status = 400;
  throw e;
}

/**
 * Quote-aware RFC-4180 CSV line parser.
 */
function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

/**
 * Prevents Excel/LibreOffice formula injection in CSV exports.
 */
function csvFormulaSafe(val) {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = "'" + s;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function replayMatch(sanList) {
  const g = new Chess();
  const moves = Array.isArray(sanList) ? sanList : [];
  for (const m of moves) {
    g.move(m);
  }
  return g;
}

function clockKeyForSan(sanList) {
  return (Array.isArray(sanList) ? sanList.length : 0) % 2 === 1 ? 'black_ms' : 'white_ms';
}

function createRateLimiter({ windowMs, max, message }) {
  const buckets = new Map();
  const cleanup = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) buckets.delete(key);
      else buckets.set(key, fresh);
    }
  }, Math.min(windowMs, 60000));
  cleanup.unref();

  return (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const list = (buckets.get(key) || []).filter((t) => t > cutoff);
    if (list.length >= max) {
      return res.status(429).json({ error: message || 'Too many requests, please wait briefly' });
    }
    list.push(now);
    buckets.set(key, list);
    next();
  };
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

module.exports = {
  canonicalJson,
  parsePositiveId,
  sanitizePhotoUrl,
  parseCsvLine,
  csvFormulaSafe,
  replayMatch,
  clockKeyForSan,
  createRateLimiter,
  securityHeaders,
};
