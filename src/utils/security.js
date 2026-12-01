const crypto = require('crypto');

let warnedWeakSecret = false;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  const isProd = Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';

  if (!secret || typeof secret !== 'string' || !secret.trim()) {
    throw httpError(500, 'Konfigurasi server belum lengkap.');
  }
  if (secret.length < 32) {
    if (isProd) {
      throw new Error('JWT_SECRET harus minimal 32 karakter di environment production.');
    }
    if (!warnedWeakSecret) {
      warnedWeakSecret = true;
      console.warn('[SECURITY WARNING] JWT_SECRET kurang dari 32 karakter. Gunakan string acak panjang di production.');
    }
  }
  return secret;
}

// Pastikan input bertipe string (tolak array/object untuk mencegah type confusion)
function requireString(val, fieldLabel, { min = 0, max = 1000, trim = true } = {}) {
  if (typeof val !== 'string') {
    throw httpError(400, `${fieldLabel} wajib berupa teks.`);
  }
  const out = trim ? val.trim() : val;
  if (out.length < min) {
    throw httpError(400, min === 1 ? `${fieldLabel} wajib diisi.` : `${fieldLabel} minimal ${min} karakter.`);
  }
  if (out.length > max) {
    throw httpError(400, `${fieldLabel} maksimal ${max} karakter.`);
  }
  return out;
}

function optionalString(val, fieldLabel, { max = 1000, trim = true } = {}) {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val !== 'string') {
    throw httpError(400, `${fieldLabel} harus berupa teks.`);
  }
  const out = trim ? val.trim() : val;
  if (!out) return null;
  if (out.length > max) {
    throw httpError(400, `${fieldLabel} maksimal ${max} karakter.`);
  }
  return out;
}

function parsePositiveInt(val) {
  if (val === undefined || val === null || val === '') return null;
  const str = String(val).trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num < 1) return null;
  return num;
}

// Escape karakter wildcard LIKE (% dan _) agar tidak disalahgunakan
function escapeLike(str) {
  return String(str).replace(/[\\%_]/g, '\\$&');
}

function isValidDateString(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// Deteksi tipe gambar asli berdasarkan magic bytes isi file (bukan hanya header Content-Type)
function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

// Buat signed URL berbatas waktu untuk akses file privat (mis. foto bukti klaim di tag <img>)
function signFileUrl(filePath, ttlSeconds = 900) {
  if (!filePath || typeof filePath !== 'string') return null;
  const match = filePath.match(/^\/api\/files\/([a-zA-Z0-9_-]+)$/);
  if (!match) return filePath;
  const key = match[1];
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`file:${key}:${exp}`)
    .digest('hex');
  return `/api/files/${key}?exp=${exp}&sig=${sig}`;
}

function verifyFileSignature(key, expRaw, sigRaw) {
  if (!key || !expRaw || typeof sigRaw !== 'string') return false;
  const exp = Number(expRaw);
  if (!Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) return false;

  const expected = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`file:${key}:${exp}`)
    .digest('hex');

  const a = Buffer.from(sigRaw, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

module.exports = {
  httpError,
  getJwtSecret,
  requireString,
  optionalString,
  parsePositiveInt,
  escapeLike,
  isValidDateString,
  detectImageMime,
  signFileUrl,
  verifyFileSignature,
};
