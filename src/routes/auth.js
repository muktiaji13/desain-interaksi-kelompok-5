const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');
const { getJwtSecret, requireString, optionalString } = require('../utils/security');

const router = express.Router();

// Hash dummy untuk menyamakan waktu respons login saat email tidak ditemukan (mencegah timing enumeration)
const DUMMY_PASSWORD_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, name: user.name, role: user.role },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: process.env.JWT_EXPIRES_IN || '24h',
    }
  );
}

// POST /api/auth/register
router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const rawBody = req.body && typeof req.body === 'object' ? req.body : {};
    if (!rawBody.email || !rawBody.password) {
      return res.status(400).json({ message: 'Email dan kata sandi wajib diisi.' });
    }

    const normalizedEmail = requireString(rawBody.email, 'Email', { min: 5, max: 190 }).toLowerCase();
    if (!EMAIL_RE.test(normalizedEmail)) {
      return res.status(400).json({ message: 'Format email tidak valid.' });
    }

    // Batas 72 karakter mengikuti batas efektif algoritma bcrypt
    const password = requireString(rawBody.password, 'Kata sandi', { min: 8, max: 72, trim: false });

    if (rawBody.confirm_password !== undefined) {
      const confirmPw = requireString(rawBody.confirm_password, 'Konfirmasi kata sandi', {
        min: 1,
        max: 72,
        trim: false,
      });
      if (password !== confirmPw) {
        return res.status(400).json({ message: 'Konfirmasi kata sandi tidak cocok.' });
      }
    }

    const nim = optionalString(rawBody.nim, 'NIM', { max: 30 });
    const name = optionalString(rawBody.name, 'Nama', { max: 120 });
    const phone = optionalString(rawBody.phone, 'Nomor telepon', { max: 30 });
    const studyProgram = optionalString(rawBody.study_program, 'Program studi', { max: 120 });
    const roleInput = optionalString(rawBody.role, 'Peran', { max: 20 }) || 'pencari';

    const [existing] = await pool.query(
      'SELECT id FROM users WHERE email = ? OR (nim = ? AND ? IS NOT NULL) LIMIT 1',
      [normalizedEmail, nim, nim]
    );
    if (existing.length > 0) {
      return res.status(409).json({ message: 'Email atau NIM sudah terdaftar.' });
    }

    // Fallback NIM & Name jika form frontend hanya mengirim email + password
    const finalNim = nim || `MHS${Date.now().toString().slice(-9)}${Math.floor(Math.random() * 90 + 10)}`;
    const derivedName = normalizedEmail
      .split('@')[0]
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .slice(0, 120);
    const finalName = name || derivedName || 'Pengguna';
    const finalRole = ['pencari', 'penemu'].includes(roleInput) ? roleInput : 'pencari';

    const hashedPassword = await bcrypt.hash(password, 10);

    let result;
    try {
      [result] = await pool.query(
        `INSERT INTO users (nim, name, email, password, phone, study_program, role)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [finalNim, finalName, normalizedEmail, hashedPassword, phone, studyProgram, finalRole]
      );
    } catch (dbErr) {
      if (dbErr.code === 'ER_DUP_ENTRY' || dbErr.errno === 1062) {
        return res.status(409).json({ message: 'Email atau NIM sudah terdaftar.' });
      }
      throw dbErr;
    }

    const user = {
      id: result.insertId,
      nim: finalNim,
      name: finalName,
      email: normalizedEmail,
      phone,
      study_program: studyProgram,
      role: finalRole,
      avatar: null,
    };

    res.status(201).json({
      message: 'Registrasi berhasil.',
      token: signToken(user),
      user,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const rawBody = req.body && typeof req.body === 'object' ? req.body : {};
    if (!rawBody.email || !rawBody.password) {
      return res.status(400).json({ message: 'Email dan kata sandi wajib diisi.' });
    }

    const email = requireString(rawBody.email, 'Email', { min: 3, max: 190 }).toLowerCase();
    const password = requireString(rawBody.password, 'Kata sandi', { min: 1, max: 72, trim: false });

    const [rows] = await pool.query(
      'SELECT id, nim, name, email, password, phone, study_program, role, avatar FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    const user = rows[0];

    const passwordValid = user
      ? await bcrypt.compare(password, user.password)
      : (await bcrypt.compare(password, DUMMY_PASSWORD_HASH), false);

    if (!user || !passwordValid) {
      return res.status(401).json({ message: 'Email atau kata sandi salah.' });
    }

    delete user.password;
    res.json({
      message: 'Login berhasil.',
      token: signToken(user),
      user,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, nim, name, email, phone, study_program, role, avatar, created_at FROM users WHERE id = ?',
      [req.user.id]
    );
    if (!rows[0]) {
      return res.status(404).json({ message: 'Pengguna tidak ditemukan.' });
    }
    res.json({ user: rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
