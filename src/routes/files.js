const express = require('express');
const pool = require('../config/db');
const { optionalAuth } = require('../middleware/auth');
const { getFileByKey } = require('../utils/fileStore');
const { verifyFileSignature } = require('../utils/security');

const router = express.Router();

// GET /api/files/:key (menampilkan foto yang diunggah dengan proteksi akses untuk file privat)
router.get('/files/:key', optionalAuth, async (req, res, next) => {
  try {
    const rawKey = String(req.params.key || '').trim();
    if (!/^[a-f0-9]{32}$/i.test(rawKey) && !/^\d+$/.test(rawKey)) {
      return res.status(400).json({ message: 'ID file tidak valid.' });
    }

    const file = await getFileByKey(rawKey);
    if (!file) {
      return res.status(404).json({ message: 'File tidak ditemukan.' });
    }

    if (file.is_private) {
      const signedOk = verifyFileSignature(file.file_key, req.query.exp, req.query.sig);
      if (!signedOk) {
        if (!req.user) {
          return res.status(401).json({ message: 'Silakan masuk untuk mengakses bukti klaim ini.' });
        }
        const filePath = `/api/files/${file.file_key}`;
        const [allowed] = await pool.query(
          `SELECT cl.id
           FROM claims cl
           JOIN reports r ON r.id = cl.found_report_id
           WHERE cl.proof_image = ? AND (cl.claimant_id = ? OR r.user_id = ?)
           LIMIT 1`,
          [filePath, req.user.id, req.user.id]
        );
        if (!allowed.length) {
          return res.status(403).json({ message: 'Anda tidak memiliki akses ke file ini.' });
        }
      }
      res.set('Cache-Control', 'private, max-age=300');
    } else {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
    }

    res.set('Content-Type', file.mime_type);
    res.set('Content-Length', String(file.size));
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    res.send(file.data);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
