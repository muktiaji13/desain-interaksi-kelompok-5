const express = require('express');
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { mapReportBadge, mapClaimBadge } = require('../utils/statusMapper');
const { optionalString, escapeLike } = require('../utils/security');

const router = express.Router();

// GET /api/history?q=dompet
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const q = optionalString(req.query.q, 'Kata kunci pencarian', { max: 120 }) || '';
    const keyword = `%${escapeLike(q)}%`;

    // 1. User's own reports (hilang & ketemu)
    const [myReports] = await pool.query(
      `SELECT
        r.id,
        CONCAT('#MBG-', r.id) AS report_code,
        r.type,
        r.title,
        r.location_detail,
        r.status,
        r.created_at,
        l.name AS location_name,
        (
          SELECT path FROM report_images ri
          WHERE ri.report_id = r.id
          ORDER BY ri.is_primary DESC, ri.id ASC
          LIMIT 1
        ) AS image
      FROM reports r
      JOIN locations l ON l.id = r.location_id
      WHERE r.user_id = ? AND r.deleted_at IS NULL
        ${q ? "AND (r.title LIKE ? ESCAPE '\\\\' OR r.location_detail LIKE ? ESCAPE '\\\\' OR l.name LIKE ? ESCAPE '\\\\')" : ''}
      ORDER BY r.created_at DESC`,
      q ? [req.user.id, keyword, keyword, keyword] : [req.user.id]
    );

    // 2. User's submitted claims (Klaim Barang)
    const [myClaims] = await pool.query(
      `SELECT
        cl.id AS claim_id,
        cl.found_report_id AS report_id,
        CONCAT('#MBG-', cl.found_report_id) AS report_code,
        cl.status AS claim_status,
        cl.review_note,
        cl.created_at,
        r.title,
        r.location_detail,
        l.name AS location_name,
        (
          SELECT path FROM report_images ri
          WHERE ri.report_id = r.id
          ORDER BY ri.is_primary DESC, ri.id ASC
          LIMIT 1
        ) AS image
      FROM claims cl
      JOIN reports r ON r.id = cl.found_report_id
      JOIN locations l ON l.id = r.location_id
      WHERE cl.claimant_id = ? AND r.deleted_at IS NULL
        ${q ? "AND (r.title LIKE ? ESCAPE '\\\\' OR r.location_detail LIKE ? ESCAPE '\\\\' OR l.name LIKE ? ESCAPE '\\\\')" : ''}
      ORDER BY cl.created_at DESC`,
      q ? [req.user.id, keyword, keyword, keyword] : [req.user.id]
    );

    const reportItems = myReports.map((r) => ({
      entry_type: 'report',
      id: r.id,
      report_id: r.id,
      report_code: r.report_code,
      category_label: r.type === 'hilang' ? 'Barang Hilang' : 'Barang Ditemukan',
      title: r.title,
      subtitle: `Lokasi: ${r.location_detail || r.location_name}`,
      image: r.image,
      badge: mapReportBadge(r),
      created_at: r.created_at,
    }));

    const claimItems = myClaims.map((c) => ({
      entry_type: 'claim',
      id: c.claim_id,
      report_id: c.report_id,
      report_code: c.report_code,
      category_label: 'Klaim Barang',
      title: c.title,
      subtitle:
        c.claim_status === 'ditolak' && c.review_note
          ? c.review_note
          : `Lokasi: ${c.location_detail || c.location_name}`,
      image: c.image,
      badge: mapClaimBadge(c.claim_status),
      created_at: c.created_at,
    }));

    const combined = [...reportItems, ...claimItems].sort(
      (a, b) => new Date(b.created_at) - new Date(a.created_at)
    );

    res.json({ data: combined });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
