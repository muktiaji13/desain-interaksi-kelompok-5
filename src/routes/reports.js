const express = require('express');
const pool = require('../config/db');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { writeLimiter } = require('../middleware/rateLimit');
const upload = require('../middleware/upload');
const { saveFile } = require('../utils/fileStore');
const { mapReportBadge } = require('../utils/statusMapper');
const {
  requireString,
  optionalString,
  parsePositiveInt,
  escapeLike,
  isValidDateString,
  signFileUrl,
} = require('../utils/security');

const router = express.Router();

const ALLOWED_REPORT_STATUSES = ['aktif', 'dalam_klaim', 'selesai', 'dibatalkan'];

// GET /api/reports?type=ketemu&category_id=1&location_id=2&q=dompet
router.get('/', async (req, res, next) => {
  try {
    const {
      type,
      category_id,
      category,
      location_id,
      status = 'aktif',
      q,
      page = 1,
      limit = 20,
    } = req.query;

    const conditions = ['r.deleted_at IS NULL'];
    const params = [];

    if (typeof type === 'string' && ['hilang', 'ketemu'].includes(type)) {
      conditions.push('r.type = ?');
      params.push(type);
    }

    if (typeof status === 'string' && status !== 'all') {
      if (!ALLOWED_REPORT_STATUSES.includes(status)) {
        return res.status(400).json({ message: 'Filter status tidak valid.' });
      }
      conditions.push('r.status = ?');
      params.push(status);
    }

    const catId = parsePositiveInt(category_id);
    const catName = optionalString(category, 'Kategori', { max: 80 });
    if (catId) {
      conditions.push('r.category_id = ?');
      params.push(catId);
    } else if (catName) {
      conditions.push("c.name LIKE ? ESCAPE '\\\\'");
      params.push(`%${escapeLike(catName)}%`);
    }

    const locId = parsePositiveInt(location_id);
    if (locId) {
      conditions.push('r.location_id = ?');
      params.push(locId);
    }

    const searchQ = optionalString(q, 'Kata kunci pencarian', { max: 120 });
    if (searchQ) {
      const keyword = `%${escapeLike(searchQ)}%`;
      conditions.push(
        "(r.title LIKE ? ESCAPE '\\\\' OR r.description LIKE ? ESCAPE '\\\\' OR r.location_detail LIKE ? ESCAPE '\\\\' OR l.name LIKE ? ESCAPE '\\\\')"
      );
      params.push(keyword, keyword, keyword, keyword);
    }

    const pageNum = Math.min(1000, Math.max(1, parsePositiveInt(page) || 1));
    const limitNum = Math.min(50, Math.max(1, parsePositiveInt(limit) || 20));
    const offset = (pageNum - 1) * limitNum;

    const sql = `
      SELECT
        r.id,
        CONCAT('#MBG-', r.id) AS report_code,
        r.type,
        r.title,
        r.description,
        r.location_detail,
        r.event_date,
        r.status,
        r.created_at,
        c.id AS category_id,
        c.name AS category_name,
        l.id AS location_id,
        l.name AS location_name,
        u.id AS reporter_id,
        u.name AS reporter_name,
        (
          SELECT path FROM report_images ri
          WHERE ri.report_id = r.id
          ORDER BY ri.is_primary DESC, ri.id ASC
          LIMIT 1
        ) AS primary_image
      FROM reports r
      JOIN categories c ON c.id = r.category_id
      JOIN locations l ON l.id = r.location_id
      JOIN users u ON u.id = r.user_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY r.created_at DESC
      LIMIT ? OFFSET ?
    `;

    const [rows] = await pool.query(sql, [...params, limitNum, offset]);
    const data = rows.map((row) => ({
      ...row,
      badge: mapReportBadge(row),
    }));

    res.json({ data, page: pageNum, limit: limitNum });
  } catch (err) {
    next(err);
  }
});

// GET /api/reports/:id (Detail Barang + Barang Cocok? helper)
router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const reportId = parsePositiveInt(req.params.id);
    if (!reportId) {
      return res.status(400).json({ message: 'ID laporan tidak valid.' });
    }

    const [rows] = await pool.query(
      `SELECT
        r.id,
        r.user_id,
        r.category_id,
        r.location_id,
        r.type,
        r.title,
        r.description,
        r.location_detail,
        r.event_date,
        r.status,
        r.created_at,
        CONCAT('#MBG-', r.id) AS report_code,
        c.name AS category_name,
        l.name AS location_name,
        u.name AS reporter_name,
        u.study_program AS reporter_study_program,
        u.role AS reporter_role
      FROM reports r
      JOIN categories c ON c.id = r.category_id
      JOIN locations l ON l.id = r.location_id
      JOIN users u ON u.id = r.user_id
      WHERE r.id = ? AND r.deleted_at IS NULL
      LIMIT 1`,
      [reportId]
    );

    const report = rows[0];
    if (!report) {
      return res.status(404).json({ message: 'Laporan tidak ditemukan.' });
    }

    const [images] = await pool.query(
      'SELECT id, path, is_primary FROM report_images WHERE report_id = ? ORDER BY is_primary DESC, id ASC',
      [reportId]
    );

    const [rawLogs] = await pool.query(
      `SELECT rsl.id, rsl.changed_by, rsl.old_status, rsl.new_status, rsl.note, rsl.created_at, u.name AS changed_by_name
       FROM report_status_logs rsl
       JOIN users u ON u.id = rsl.changed_by
       WHERE rsl.report_id = ?
       ORDER BY rsl.created_at ASC`,
      [reportId]
    );

    const isOwner = Boolean(req.user && req.user.id === report.user_id);
    // Samarkan identitas pengklaim pada log publik kecuali dilihat oleh pemilik laporan atau pelaku sendiri
    const logs = rawLogs.map((l) => {
      const canSeeActor =
        isOwner || l.changed_by === report.user_id || (req.user && req.user.id === l.changed_by);
      return {
        id: l.id,
        old_status: l.old_status,
        new_status: l.new_status,
        note: l.note,
        created_at: l.created_at,
        changed_by_name: canSeeActor ? l.changed_by_name : 'Pengguna Terdaftar',
      };
    });

    let userClaim = null;
    let matchingLostReports = [];
    let incomingClaims = [];

    if (req.user) {
      // Cek apakah pengguna yang login sudah pernah mengajukan klaim untuk laporan ini
      const [claimRows] = await pool.query(
        'SELECT id, status, proof_description, proof_image, review_note, created_at FROM claims WHERE found_report_id = ? AND claimant_id = ? LIMIT 1',
        [reportId, req.user.id]
      );
      if (claimRows[0]) {
        userClaim = {
          ...claimRows[0],
          proof_image: signFileUrl(claimRows[0].proof_image),
        };
      }

      // Sarankan laporan 'hilang' aktif milik user dengan kategori serupa saat melihat barang 'ketemu'
      if (report.type === 'ketemu' && report.user_id !== req.user.id) {
        const [lostRows] = await pool.query(
          `SELECT id, title, event_date, location_detail
           FROM reports
           WHERE user_id = ? AND type = 'hilang' AND status = 'aktif' AND category_id = ? AND deleted_at IS NULL
           ORDER BY created_at DESC`,
          [req.user.id, report.category_id]
        );
        matchingLostReports = lostRows;
      }

      // Jika pembuat laporan membuka detail, sertakan klaim masuk (nomor telepon hanya dibuka saat klaim disetujui)
      if (isOwner) {
        const [claims] = await pool.query(
          `SELECT
             cl.id,
             cl.found_report_id,
             cl.claimant_id,
             cl.lost_report_id,
             cl.proof_description,
             cl.proof_image,
             cl.status,
             cl.review_note,
             cl.reviewed_at,
             cl.created_at,
             u.name AS claimant_name,
             u.nim AS claimant_nim,
             u.phone AS claimant_phone
           FROM claims cl
           JOIN users u ON u.id = cl.claimant_id
           WHERE cl.found_report_id = ?
           ORDER BY cl.created_at DESC`,
          [reportId]
        );
        incomingClaims = claims.map((c) => ({
          ...c,
          claimant_phone: c.status === 'disetujui' ? c.claimant_phone : null,
          proof_image: signFileUrl(c.proof_image),
        }));
      }
    }

    res.json({
      data: {
        ...report,
        badge: mapReportBadge(report),
        images,
        status_logs: logs,
        user_claim: userClaim,
        matching_lost_reports: matchingLostReports,
        incoming_claims: incomingClaims,
        can_claim:
          report.type === 'ketemu' &&
          ['aktif', 'dalam_klaim'].includes(report.status) &&
          (!req.user || (req.user.id !== report.user_id && !userClaim)),
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/reports (Laporkan Barang Hilang / Ditemukan)
router.post('/', requireAuth, writeLimiter, upload.single('image'), async (req, res, next) => {
  let conn;
  try {
    const rawBody = req.body && typeof req.body === 'object' ? req.body : {};
    const type = optionalString(rawBody.type, 'Tipe laporan', { max: 20 }) || 'hilang';
    if (!['hilang', 'ketemu'].includes(type)) {
      return res.status(400).json({ message: 'Tipe laporan harus hilang atau ketemu.' });
    }

    if (!rawBody.title) {
      return res.status(400).json({ message: 'Nama barang wajib diisi.' });
    }
    const title = requireString(rawBody.title, 'Nama barang', { min: 1, max: 180 });

    if (!rawBody.event_date) {
      return res.status(400).json({ message: 'Tanggal kejadian wajib diisi.' });
    }
    const eventDate = requireString(rawBody.event_date, 'Tanggal kejadian', { min: 10, max: 10 });
    if (!isValidDateString(eventDate)) {
      return res.status(400).json({ message: 'Format tanggal kejadian tidak valid (YYYY-MM-DD).' });
    }

    const eventTime = optionalString(rawBody.event_time, 'Perkiraan waktu', { max: 10 });
    if (eventTime && !/^\d{2}:\d{2}(:\d{2})?$/.test(eventTime)) {
      return res.status(400).json({ message: 'Format waktu kejadian tidak valid (HH:MM).' });
    }

    const description = optionalString(rawBody.description, 'Deskripsi', { max: 3000 }) || '';
    const categoryName = optionalString(rawBody.category_name, 'Nama kategori', { max: 80 });
    const rawLocation =
      optionalString(rawBody.location_detail, 'Detail lokasi', { max: 255 }) ||
      optionalString(rawBody.location_text, 'Lokasi', { max: 255 }) ||
      '';

    conn = await pool.getConnection();

    // Resolve category_id
    let resolvedCategoryId = parsePositiveInt(rawBody.category_id);
    if (resolvedCategoryId) {
      const [validCat] = await conn.query('SELECT id FROM categories WHERE id = ? LIMIT 1', [
        resolvedCategoryId,
      ]);
      if (!validCat.length) resolvedCategoryId = null;
    }
    if (!resolvedCategoryId && categoryName) {
      const [catRows] = await conn.query(
        "SELECT id FROM categories WHERE name LIKE ? ESCAPE '\\\\' LIMIT 1",
        [`%${escapeLike(categoryName)}%`]
      );
      resolvedCategoryId = catRows[0]?.id || null;
    }
    if (!resolvedCategoryId) {
      const [fallbackCat] = await conn.query(
        "SELECT id FROM categories WHERE name = 'Lainnya' LIMIT 1"
      );
      resolvedCategoryId = fallbackCat[0]?.id || 1;
    }

    // Resolve location_id
    let resolvedLocationId = parsePositiveInt(rawBody.location_id);
    if (resolvedLocationId) {
      const [validLoc] = await conn.query('SELECT id FROM locations WHERE id = ? LIMIT 1', [
        resolvedLocationId,
      ]);
      if (!validLoc.length) resolvedLocationId = null;
    }
    if (!resolvedLocationId && rawLocation) {
      const [locRows] = await conn.query(
        'SELECT id FROM locations WHERE ? LIKE CONCAT("%", name, "%") ORDER BY LENGTH(name) DESC LIMIT 1',
        [rawLocation]
      );
      resolvedLocationId = locRows[0]?.id || null;
    }
    if (!resolvedLocationId) {
      const [fallbackLoc] = await conn.query(
        "SELECT id FROM locations WHERE name = 'Lainnya' LIMIT 1"
      );
      resolvedLocationId = fallbackLoc[0]?.id || 1;
    }

    const fullDescription = eventTime
      ? `${description}\n[Perkiraan waktu: ${eventTime.slice(0, 5)} WIB]`.trim()
      : description;

    await conn.beginTransaction();

    const [insertRes] = await conn.query(
      `INSERT INTO reports (user_id, category_id, location_id, type, title, description, location_detail, event_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'aktif')`,
      [
        req.user.id,
        resolvedCategoryId,
        resolvedLocationId,
        type,
        title,
        fullDescription || null,
        rawLocation || null,
        eventDate,
      ]
    );

    const reportId = insertRes.insertId;

    let imagePath = null;
    if (req.file) {
      imagePath = await saveFile(conn, req.file, { isPrivate: false });
      await conn.query(
        'INSERT INTO report_images (report_id, path, is_primary) VALUES (?, ?, 1)',
        [reportId, imagePath]
      );
    }

    await conn.query(
      `INSERT INTO report_status_logs (report_id, changed_by, old_status, new_status, note)
       VALUES (?, ?, NULL, 'aktif', ?)`,
      [
        reportId,
        req.user.id,
        type === 'hilang' ? 'Laporan barang hilang dibuat' : 'Laporan barang ditemukan dibuat',
      ]
    );

    await conn.commit();

    res.status(201).json({
      message: 'Laporan berhasil dikirim.',
      data: {
        id: reportId,
        report_code: `#MBG-${reportId}`,
        type,
        title,
        status: 'aktif',
        image: imagePath,
      },
    });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    next(err);
  } finally {
    if (conn) conn.release();
  }
});

// PATCH /api/reports/:id/status (Owner cancels or marks report completed)
router.patch('/:id/status', requireAuth, writeLimiter, async (req, res, next) => {
  let conn;
  try {
    const reportId = parsePositiveInt(req.params.id);
    if (!reportId) {
      return res.status(400).json({ message: 'ID laporan tidak valid.' });
    }

    const rawBody = req.body && typeof req.body === 'object' ? req.body : {};
    const status = optionalString(rawBody.status, 'Status', { max: 20 });
    const note = optionalString(rawBody.note, 'Catatan', { max: 500 });

    if (!status || !['aktif', 'selesai', 'dibatalkan'].includes(status)) {
      return res.status(400).json({ message: 'Status tidak valid.' });
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [rows] = await conn.query(
      'SELECT id, user_id, status FROM reports WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
      [reportId]
    );
    const report = rows[0];

    if (!report) {
      await conn.rollback();
      return res.status(404).json({ message: 'Laporan tidak ditemukan.' });
    }
    if (report.user_id !== req.user.id) {
      await conn.rollback();
      return res.status(403).json({ message: 'Anda tidak memiliki akses ke laporan ini.' });
    }
    if (['selesai', 'dibatalkan'].includes(report.status)) {
      await conn.rollback();
      return res
        .status(400)
        .json({ message: 'Laporan yang sudah selesai atau dibatalkan tidak dapat diubah kembali.' });
    }
    if (report.status === 'dalam_klaim' && status === 'aktif') {
      await conn.rollback();
      return res
        .status(400)
        .json({ message: 'Verifikasi klaim yang sedang menunggu terlebih dahulu.' });
    }

    await conn.query('UPDATE reports SET status = ? WHERE id = ?', [status, reportId]);

    // Sinkronkan klaim yang masih menunggu apabila pemilik membatalkan/menyelesaikan laporan
    if (['selesai', 'dibatalkan'].includes(status)) {
      const autoClaimStatus = status === 'dibatalkan' ? 'dibatalkan' : 'ditolak';
      const autoClaimNote =
        status === 'dibatalkan'
          ? 'Laporan dibatalkan oleh pembuat laporan'
          : 'Laporan telah ditandai selesai oleh pembuat laporan';
      await conn.query(
        `UPDATE claims
         SET status = ?, review_note = ?, reviewed_at = NOW()
         WHERE found_report_id = ? AND status = 'menunggu'`,
        [autoClaimStatus, autoClaimNote, reportId]
      );
    }

    await conn.query(
      `INSERT INTO report_status_logs (report_id, changed_by, old_status, new_status, note)
       VALUES (?, ?, ?, ?, ?)`,
      [reportId, req.user.id, report.status, status, note || `Status diubah menjadi ${status}`]
    );

    await conn.commit();
    res.json({ message: 'Status laporan diperbarui.', status });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    next(err);
  } finally {
    if (conn) conn.release();
  }
});

module.exports = router;
