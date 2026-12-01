const multer = require('multer');

// Filesystem Vercel bersifat read-only, jadi file TIDAK ditulis ke disk.
// File ditahan di memori, diverifikasi magic bytes-nya, lalu disimpan lewat utils/fileStore.js.
const storage = multer.memoryStorage();

const fileFilter = (_req, file, cb) => {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.mimetype)) {
    const err = new Error('Format file harus JPG, PNG, atau WEBP.');
    err.status = 400;
    return cb(err, false);
  }
  cb(null, true);
};

// Matches UI rule: "Format JPG atau PNG, maksimal 5 MB"
const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
    fields: 20,
    fieldSize: 32 * 1024,
  },
});

module.exports = upload;
