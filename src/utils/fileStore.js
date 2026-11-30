const pool = require('../config/db');

// Penyimpanan file berbasis database (cocok untuk Vercel yang read-only).
// Tabel dibuat otomatis saat pertama kali dipakai.
let ensurePromise = null;

function ensureFilesTable() {
  if (!ensurePromise) {
    ensurePromise = pool
      .query(
        `CREATE TABLE IF NOT EXISTS uploaded_files (
          id BIGINT AUTO_INCREMENT PRIMARY KEY,
          mime_type VARCHAR(100) NOT NULL,
          original_name VARCHAR(255) NULL,
          size INT NOT NULL,
          data LONGBLOB NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`
      )
      .catch((err) => {
        ensurePromise = null; // coba lagi di request berikutnya
        throw err;
      });
  }
  return ensurePromise;
}

// Simpan file hasil multer (memoryStorage); mengembalikan URL publiknya.
async function saveFile(conn, file) {
  await ensureFilesTable();
  const [res] = await conn.query(
    'INSERT INTO uploaded_files (mime_type, original_name, size, data) VALUES (?, ?, ?, ?)',
    [file.mimetype, (file.originalname || '').slice(0, 255), file.size, file.buffer]
  );
  return `/api/files/${res.insertId}`;
}

async function getFile(id) {
  await ensureFilesTable();
  const [rows] = await pool.query(
    'SELECT mime_type, size, data FROM uploaded_files WHERE id = ? LIMIT 1',
    [id]
  );
  return rows[0] || null;
}

module.exports = { saveFile, getFile };
