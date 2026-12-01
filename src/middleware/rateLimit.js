// Rate limiter ringan berbasis memori dengan batas kapasitas map (aman untuk Express & Serverless)

function getClientKey(req, byUser) {
  if (byUser && req.user && req.user.id) {
    return `user:${req.user.id}`;
  }
  const xff = req.headers['x-forwarded-for'];
  const ip =
    (typeof xff === 'string' && xff.split(',')[0].trim()) ||
    req.ip ||
    req.socket?.remoteAddress ||
    'unknown';
  return `ip:${ip}`;
}

function createRateLimiter({
  windowMs = 60 * 1000,
  max = 60,
  byUser = false,
  message = 'Terlalu banyak permintaan. Silakan coba lagi beberapa saat.',
  maxEntries = 5000,
} = {}) {
  const hits = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(k);
    }
  }, Math.min(windowMs, 60 * 1000));
  if (typeof cleanup.unref === 'function') cleanup.unref();

  return function rateLimiter(req, res, next) {
    const now = Date.now();
    const key = getClientKey(req, byUser);
    let entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      if (hits.size >= maxEntries) {
        // Hapus entri paling lama agar memori tidak membengkak
        const oldestKey = hits.keys().next().value;
        if (oldestKey !== undefined) hits.delete(oldestKey);
      }
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(remaining));
    res.set('RateLimit-Reset', String(retryAfterSec));

    if (entry.count > max) {
      res.set('Retry-After', String(retryAfterSec));
      return res.status(429).json({ message });
    }

    next();
  };
}

const apiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Terlalu banyak permintaan ke server. Silakan tunggu sebentar.',
});

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Terlalu banyak percobaan autentikasi. Silakan coba lagi dalam 15 menit.',
});

const writeLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  byUser: true,
  message: 'Batas pengiriman laporan/klaim tercapai. Silakan tunggu beberapa saat.',
});

module.exports = { createRateLimiter, apiLimiter, authLimiter, writeLimiter };
