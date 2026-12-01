const crypto = require('crypto');
const pool = require('../config/db');
const { detectImageMime, httpError } = require('./security');

// Penyimpanan file berbasis database (cocok untuk Vercel yang read-only).
// Tabel & kolom keamanan baru dibuat/dimigrasikan otomatis saat pertama kali dipakai.
let ensurePromise = null;

async function initTable() {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS uploaded_files (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      file_key VARCHAR(64) NULL,
      is_private TINYINT(1) NOT NULL DEFAULT 0,
      mime_type VARCHAR(100) NOT NULL,
      original_name VARCHAR(255) NULL,
      size INT NOT NULL,
      data LONGBLOB NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_uploaded_files_key (file_key)
    )`
  );

  // Migrasi ringan bila tabel sudah telanjur dibuat dengan skema lama
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'uploaded_files'
       AND COLUMN_NAME IN ('file_key', 'is_private')`
  );
  const existing = new Set(cols.map((c) => c.COLUMN_NAME));

  if (!existing.has('file_key')) {
    await pool
      .query('ALTER TABLE uploaded_files ADD COLUMN file_key VARCHAR(64) NULL')
      .catch((e) => {
        if (e.errno !== 1060) throw e;
      });
    await pool
      .query('ALTER TABLE uploaded_files ADD UNIQUE KEY uq_uploaded_files_key (file_key)')
      .catch((e) => {
        if (e.errno !== 1061) throw e;
      });
  }

  if (!existing.has('is_private')) {
    await pool
      .query('ALTER TABLE uploaded_files ADD COLUMN is_private TINYINT(1) NOT NULL DEFAULT 0')
      .catch((e) => {
        if (e.errno !== 1060) throw e;
      });
  }
}

function ensureFilesTable() {
  if (!ensurePromise) {
    ensurePromise = initTable().catch((err) => {
      ensurePromise = null; // coba lagi di request berikutnya
      throw err;
    });
  }
  return ensurePromise;
}

// Simpan file hasil multer (memoryStorage); verifikasi magic bytes & kembalikan path dengan kunci acak.
async function saveFile(conn, file, { isPrivate = false } = {}) {
  const actualMime = detectImageMime(file?.buffer);
  if (!actualMime) {
    throw httpError(400, 'Isi file bukan gambar JPG, PNG, atau WEBP yang valid.');
  }

  await ensureFilesTable();
  const fileKey = crypto.randomBytes(16).toString('hex');
  const safeName = String(file.originalname || '')
    .replace(/[^\w.\- ]+/g, '_')
    .slice(0, 255);

  await conn.query(
    `INSERT INTO uploaded_files (file_key, is_private, mime_type, original_name, size, data)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [fileKey, isPrivate ? 1 : 0, actualMime, safeName || null, file.buffer.length, file.buffer]
  );
  return `/api/files/${fileKey}`;
}

async function getFileByKey(key) {
  await ensureFilesTable();
  if (/^[a-f0-9]{32}$/i.test(key)) {
    const [rows] = await pool.query(
      'SELECT id, file_key, is_private, mime_type, size, data FROM uploaded_files WHERE file_key = ? LIMIT 1',
      [key.toLowerCase()]
    );
    return rows[0] || null;
  }

  // Dukungan mundur terbatas hanya untuk foto laporan publik lama yang belum memiliki file_key
  if (/^\d+$/.test(key)) {
    const numId = Number(key);
    if (Number.isSafeInteger(numId) && numId >= 1) {
      const [rows] = await pool.query(
        'SELECT id, file_key, is_private, mime_type, size, data FROM uploaded_files WHERE id = ? AND file_key IS NULL AND is_private = 0 LIMIT 1',
        [numId]
      );
      return rows[0] || null;
    }
  }

  return null;
}

module.exports = { saveFile, getFileByKey };
