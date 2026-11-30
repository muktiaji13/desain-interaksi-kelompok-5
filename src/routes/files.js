const express = require('express');
const { getFile } = require('../utils/fileStore');

const router = express.Router();

// GET /api/files/:id  (menampilkan foto yang diunggah)
router.get('/files/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ message: 'ID file tidak valid.' });
    }
    const file = await getFile(id);
    if (!file) {
      return res.status(404).json({ message: 'File tidak ditemukan.' });
    }
    res.set('Content-Type', file.mime_type);
    res.set('Content-Length', String(file.size));
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(file.data);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
