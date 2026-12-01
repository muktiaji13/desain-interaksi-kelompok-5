const express = require('express');
const pool = require('../config/db');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { saveFile } = require('../utils/fileStore');
const { mapReportBadge } = require('../utils/statusMapper');

const router = express.Router();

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

    if (type && ['hilang', 'ketemu'].includes(type)) {
      conditions.push('r.type = ?');
      params.push(type);
    }

    if (status && status !== 'all') {
      conditions.push('r.status = ?');
      params.push(status);
    }

    if (category_id) {
      conditions.push('r.category_id = ?');
      params.push(Number(category_id));
    } else if (category) {
      conditions.push('c.name LIKE ?');
      params.push(`%${category.trim()}%`);
    }

    if (location_id) {
      conditions.push('r.location_id = ?');
      params.push(Number(location_id));
    }

    if (q && q.trim()) {
      const keyword = `%${q.trim()}%`;
      conditions.push('(r.title LIKE ? OR r.description LIKE ? OR r.location_detail LIKE ? OR l.name LIKE ?)');
      params.push(keyword, keyword, keyword, keyword);
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(50, Math.max(1, Number(limit) || 20));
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
    const reportId = Number(req.params.id);
    const [rows] = await pool.query(
      `SELECT
        r.*,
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

    const [logs] = await pool.query(
      `SELECT rsl.id, rsl.old_status, rsl.new_status, rsl.note, rsl.created_at, u.name AS changed_by_name
       FROM report_status_logs rsl
       JOIN users u ON u.id = rsl.changed_by
       WHERE rsl.report_id = ?
       ORDER BY rsl.created_at ASC`,
      [reportId]
    );

    let userClaim = null;
    let matchingLostReports = [];
    let incomingClaims = [];

    if (req.user) {
      // Check if logged-in user already claimed this report
      const [claimRows] = await pool.query(
        'SELECT id, status, proof_description, review_note, created_at FROM claims WHERE found_report_id = ? AND claimant_id = ? LIMIT 1',
        [reportId, req.user.id]
      );
      userClaim = claimRows[0] || null;

      // Suggest user's active 'hilang' reports in the same category when viewing a 'ketemu' item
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

      // If logged-in user is the owner of this report, include incoming claims for verification
      if (report.user_id === req.user.id) {
        const [claims] = await pool.query(
          `SELECT cl.*, u.name AS claimant_name, u.nim AS claimant_nim, u.phone AS claimant_phone
           FROM claims cl
           JOIN users u ON u.id = cl.claimant_id
           WHERE cl.found_report_id = ?
           ORDER BY cl.created_at DESC`,
          [reportId]
        );
        incomingClaims = claims;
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
router.post('/', requireAuth, upload.single('image'), async (req, res, next) => {
  let conn;
  try {
    conn = await pool.getConnection();
    const {
      type = 'hilang',
      title,
      category_id,
      category_name,
      location_id,
      location_text,
      location_detail,
      event_date,
      event_time,
      description = '',
    } = req.body;

    if (!['hilang', 'ketemu'].includes(type)) {
      return res.status(400).json({ message: 'Tipe laporan harus hilang atau ketemu.' });
    }
    if (!title || !title.trim()) {
      return res.status(400).json({ message: 'Nama barang wajib diisi.' });
    }
    if (!event_date) {
      return res.status(400).json({ message: 'Tanggal kejadian wajib diisi.' });
    }

    // Resolve category_id (supports either numeric ID or category label from <select>)
    let resolvedCategoryId = Number(category_id) || null;
    if (!resolvedCategoryId && category_name) {
      const [catRows] = await conn.query(
        'SELECT id FROM categories WHERE name LIKE ? LIMIT 1',
        [`%${category_name.trim()}%`]
      );
      resolvedCategoryId = catRows[0]?.id || null;
    }
    if (!resolvedCategoryId) {
      const [fallbackCat] = await conn.query("SELECT id FROM categories WHERE name = 'Lainnya' LIMIT 1");
      resolvedCategoryId = fallbackCat[0]?.id || 1;
    }

    // Resolve location_id + location_detail (supports numeric ID or free-text input from HTML form)
    let resolvedLocationId = Number(location_id) || null;
    const rawLocation = (location_detail || location_text || '').trim();
    if (!resolvedLocationId && rawLocation) {
      const [locRows] = await conn.query(
        'SELECT id FROM locations WHERE ? LIKE CONCAT("%", name, "%") ORDER BY LENGTH(name) DESC LIMIT 1',
        [rawLocation]
      );
      resolvedLocationId = locRows[0]?.id || null;
    }
    if (!resolvedLocationId) {
      const [fallbackLoc] = await conn.query("SELECT id FROM locations WHERE name = 'Lainnya' LIMIT 1");
      resolvedLocationId = fallbackLoc[0]?.id || 1;
    }

    const fullDescription = event_time
      ? `${description.trim()}\n[Perkiraan waktu: ${event_time} WIB]`.trim()
      : description.trim();

    await conn.beginTransaction();

    const [insertRes] = await conn.query(
      `INSERT INTO reports (user_id, category_id, location_id, type, title, description, location_detail, event_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'aktif')`,
      [
        req.user.id,
        resolvedCategoryId,
        resolvedLocationId,
        type,
        title.trim(),
        fullDescription || null,
        rawLocation || null,
        event_date,
      ]
    );

    const reportId = insertRes.insertId;

    let imagePath = null;
    if (req.file) {
      imagePath = await saveFile(conn, req.file);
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
        title: title.trim(),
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
router.patch('/:id/status', requireAuth, async (req, res, next) => {
  let conn;
  try {
    conn = await pool.getConnection();
    const reportId = Number(req.params.id);
    const { status, note } = req.body;

    if (!['aktif', 'selesai', 'dibatalkan'].includes(status)) {
      return res.status(400).json({ message: 'Status tidak valid.' });
    }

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

    await conn.query('UPDATE reports SET status = ? WHERE id = ?', [status, reportId]);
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
