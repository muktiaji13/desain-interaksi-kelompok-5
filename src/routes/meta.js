const express = require('express');
const pool = require('../config/db');

const router = express.Router();

// GET /api/categories
router.get('/categories', async (_req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT id, name, icon FROM categories ORDER BY id ASC');
    res.json({ data: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/locations
router.get('/locations', async (_req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT id, name, description FROM locations ORDER BY id ASC');
    res.json({ data: rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
