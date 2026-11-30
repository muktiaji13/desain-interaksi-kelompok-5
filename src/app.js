const path = require('path');
const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/auth');
const metaRoutes = require('./routes/meta');
const reportRoutes = require('./routes/reports');
const claimRoutes = require('./routes/claims');
const historyRoutes = require('./routes/history');

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static assets & uploaded photos
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
app.use(express.static(path.join(__dirname, '../public')));

// API Routes
app.get('/api/health', (_req, res) => res.json({ status: 'ok', app: 'MyBarangGweh API' }));
app.use('/api/auth', authRoutes);
app.use('/api', metaRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api', claimRoutes);
app.use('/api/history', historyRoutes);

// Centralized Error Handler
app.use((err, _req, res, _next) => {
  console.error(err);
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'Ukuran foto maksimal 5 MB.' });
  }
  res.status(err.status || 500).json({
    message: err.message || 'Terjadi kesalahan pada server.',
  });
});

module.exports = app;
