const path = require('path');
const express = require('express');
const cors = require('cors');

const { apiLimiter } = require('./middleware/rateLimit');
const authRoutes = require('./routes/auth');
const metaRoutes = require('./routes/meta');
const reportRoutes = require('./routes/reports');
const claimRoutes = require('./routes/claims');
const historyRoutes = require('./routes/history');
const fileRoutes = require('./routes/files');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Header keamanan HTTP standar
app.use((_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.set('Cross-Origin-Opener-Policy', 'same-origin');
  next();
});

// Konfigurasi CORS terbatas (same-origin tidak mengirim Origin pada GET, dan tetap diizinkan pada POST)
const configuredOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, cb) {
      if (!origin) return cb(null, true);
      if (configuredOrigins.includes(origin)) return cb(null, true);
      if (process.env.VERCEL_URL && origin === `https://${process.env.VERCEL_URL}`) {
        return cb(null, true);
      }
      if (!process.env.VERCEL && process.env.NODE_ENV !== 'production') {
        if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
          return cb(null, true);
        }
      }
      return cb(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400,
  })
);

// Batasi ukuran payload JSON & form teks agar tidak disalahgunakan untuk memory exhaustion
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Static assets (di Vercel, folder public/ juga otomatis dilayani oleh CDN)
// extensions: '/masuk' -> masuk.html (di Vercel ditangani oleh cleanUrls)
app.use(express.static(path.join(__dirname, '../public'), { extensions: ['html'] }));

// Rate limiter global untuk seluruh endpoint API
app.use('/api', apiLimiter);

// API Routes
app.get('/api/health', (_req, res) => res.json({ status: 'ok', app: 'MyBarangGweh API' }));
app.use('/api/auth', authRoutes);
app.use('/api', metaRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api', claimRoutes);
app.use('/api/history', historyRoutes);
app.use('/api', fileRoutes);

// 404 untuk endpoint API yang tidak ada
app.use('/api', (_req, res) => res.status(404).json({ message: 'Endpoint tidak ditemukan.' }));

// Centralized Error Handler (tidak membocorkan detail error internal database/server)
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Format JSON tidak valid.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Ukuran data melebihi batas maksimum (100 KB).' });
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'Ukuran foto maksimal 5 MB.' });
  }
  if (err.name === 'MulterError') {
    return res.status(400).json({ message: 'Data unggahan file tidak valid.' });
  }

  const status = Number.isInteger(err.status) ? err.status : 500;
  if (status >= 500) {
    console.error('[SERVER ERROR]', err);
    return res.status(status).json({ message: 'Terjadi kesalahan pada server.' });
  }

  res.status(status).json({
    message: err.message || 'Permintaan tidak dapat diproses.',
  });
});

module.exports = app;
