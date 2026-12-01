const path = require('path');
const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/auth');
const metaRoutes = require('./routes/meta');
const reportRoutes = require('./routes/reports');
const claimRoutes = require('./routes/claims');
const historyRoutes = require('./routes/history');
const fileRoutes = require('./routes/files');

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static assets (di Vercel, folder public/ juga otomatis dilayani oleh CDN)
// extensions: '/masuk' -> masuk.html (di Vercel ditangani oleh cleanUrls)
app.use(express.static(path.join(__dirname, '../public'), { extensions: ['html'] }));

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

// Centralized Error Handler
app.use((err, _req, res, _next) => {
  console.error(err);
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'Ukuran foto maksimal 5 MB.' });
  }
  if (err.name === 'MulterError') {
    return res.status(400).json({ message: err.message });
  }
  res.status(err.status || 500).json({
    message: err.message || 'Terjadi kesalahan pada server.',
  });
});

module.exports = app;
