const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, name: user.name, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

// POST /api/auth/register
router.post('/register', async (req, res, next) => {
  try {
    const {
      email,
      password,
      confirm_password,
      nim,
      name,
      phone = null,
      study_program = null,
      role = 'pencari',
    } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email dan kata sandi wajib diisi.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ message: 'Kata sandi minimal 8 karakter.' });
    }
    if (confirm_password !== undefined && password !== confirm_password) {
      return res.status(400).json({ message: 'Konfirmasi kata sandi tidak cocok.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const [existing] = await pool.query(
      'SELECT id FROM users WHERE email = ? OR (nim = ? AND ? IS NOT NULL)',
      [normalizedEmail, nim || null, nim || null]
    );
    if (existing.length > 0) {
      return res.status(409).json({ message: 'Email atau NIM sudah terdaftar.' });
    }

    // Fallback NIM & Name if frontend form only submits email + password
    const finalNim = (nim && nim.trim()) || `MHS${Date.now().toString().slice(-9)}`;
    const derivedName = normalizedEmail
      .split('@')[0]
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
    const finalName = (name && name.trim()) || derivedName;
    const finalRole = ['pencari', 'penemu'].includes(role) ? role : 'pencari';

    const hashedPassword = await bcrypt.hash(password, 10);

    const [result] = await pool.query(
      `INSERT INTO users (nim, name, email, password, phone, study_program, role)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [finalNim, finalName, normalizedEmail, hashedPassword, phone, study_program, finalRole]
    );

    const user = {
      id: result.insertId,
      nim: finalNim,
      name: finalName,
      email: normalizedEmail,
      phone,
      study_program,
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
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email dan kata sandi wajib diisi.' });
    }

    const [rows] = await pool.query(
      'SELECT id, nim, name, email, password, phone, study_program, role, avatar FROM users WHERE email = ? LIMIT 1',
      [email.trim().toLowerCase()]
    );
    const user = rows[0];

    if (!user || !(await bcrypt.compare(password, user.password))) {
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
