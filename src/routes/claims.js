const express = require('express');
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { writeLimiter } = require('../middleware/rateLimit');
const upload = require('../middleware/upload');
const { saveFile } = require('../utils/fileStore');
const { requireString, optionalString, parsePositiveInt } = require('../utils/security');

const router = express.Router();

// POST /api/reports/:id/claims (Pencari submits ownership claim)
router.post(
  '/reports/:id/claims',
  requireAuth,
  writeLimiter,
  upload.single('proof_image'),
  async (req, res, next) => {
    let conn;
    try {
      const foundReportId = parsePositiveInt(req.params.id);
      if (!foundReportId) {
        return res.status(400).json({ message: 'ID laporan barang tidak valid.' });
      }

      const rawBody = req.body && typeof req.body === 'object' ? req.body : {};
      if (!rawBody.proof_description) {
        return res.status(400).json({ message: 'Bukti atau ciri kepemilikan wajib diisi.' });
      }
      const proofDescription = requireString(rawBody.proof_description, 'Bukti kepemilikan', {
        min: 1,
        max: 2000,
      });

      let linkedLostId = null;
      if (rawBody.lost_report_id !== undefined && rawBody.lost_report_id !== '') {
        linkedLostId = parsePositiveInt(rawBody.lost_report_id);
        if (!linkedLostId) {
          return res.status(400).json({ message: 'ID laporan kehilangan tidak valid.' });
        }
      }

      conn = await pool.getConnection();
      await conn.beginTransaction();

      const [reportRows] = await conn.query(
        'SELECT id, user_id, type, status FROM reports WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
        [foundReportId]
      );
      const foundReport = reportRows[0];

      if (!foundReport) {
        await conn.rollback();
        return res.status(404).json({ message: 'Laporan barang tidak ditemukan.' });
      }
      if (foundReport.type !== 'ketemu') {
        await conn.rollback();
        return res.status(400).json({ message: 'Klaim hanya dapat diajukan pada laporan barang temuan.' });
      }
      if (foundReport.user_id === req.user.id) {
        await conn.rollback();
        return res.status(400).json({ message: 'Anda tidak dapat mengklaim laporan Anda sendiri.' });
      }
      if (!['aktif', 'dalam_klaim'].includes(foundReport.status)) {
        await conn.rollback();
        return res.status(400).json({ message: 'Barang ini sudah tidak tersedia untuk diklaim.' });
      }

      // Cegah BOLA/IDOR (API1:2023): pastikan lost_report_id benar-benar milik pengklaim, bertipe hilang, dan aktif
      if (linkedLostId) {
        const [lostRows] = await conn.query(
          `SELECT id FROM reports
           WHERE id = ? AND user_id = ? AND type = 'hilang' AND status = 'aktif' AND deleted_at IS NULL
           FOR UPDATE`,
          [linkedLostId, req.user.id]
        );
        if (!lostRows.length) {
          await conn.rollback();
          return res.status(403).json({
            message: 'Laporan kehilangan yang ditautkan tidak ditemukan atau bukan milik Anda.',
          });
        }
      }

      // Enforce unique claim per user (uq_one_claim_per_user)
      const [dup] = await conn.query(
        'SELECT id FROM claims WHERE found_report_id = ? AND claimant_id = ?',
        [foundReportId, req.user.id]
      );
      if (dup.length > 0) {
        await conn.rollback();
        return res.status(409).json({ message: 'Anda sudah mengajukan klaim untuk barang ini.' });
      }

      // Simpan foto bukti klaim sebagai file privat (hanya dapat diakses pengklaim & penemu)
      const proofImagePath = req.file ? await saveFile(conn, req.file, { isPrivate: true }) : null;

      let claimRes;
      try {
        [claimRes] = await conn.query(
          `INSERT INTO claims (found_report_id, claimant_id, lost_report_id, proof_description, proof_image, status)
           VALUES (?, ?, ?, ?, ?, 'menunggu')`,
          [foundReportId, req.user.id, linkedLostId, proofDescription, proofImagePath]
        );
      } catch (dbErr) {
        if (dbErr.code === 'ER_DUP_ENTRY' || dbErr.errno === 1062) {
          await conn.rollback();
          return res.status(409).json({ message: 'Anda sudah mengajukan klaim untuk barang ini.' });
        }
        throw dbErr;
      }

      const claimId = claimRes.insertId;

      // Move found report status to 'dalam_klaim'
      if (foundReport.status === 'aktif') {
        await conn.query("UPDATE reports SET status = 'dalam_klaim' WHERE id = ?", [foundReportId]);
        await conn.query(
          `INSERT INTO report_status_logs (report_id, claim_id, changed_by, old_status, new_status, note)
           VALUES (?, ?, ?, 'aktif', 'dalam_klaim', 'Pengajuan klaim baru menunggu verifikasi penemu')`,
          [foundReportId, claimId, req.user.id]
        );
      }

      await conn.commit();

      res.status(201).json({
        message: 'Klaim berhasil dikirim dan menunggu verifikasi penemu.',
        data: {
          id: claimId,
          found_report_id: foundReportId,
          status: 'menunggu',
        },
      });
    } catch (err) {
      if (conn) await conn.rollback().catch(() => {});
      next(err);
    } finally {
      if (conn) conn.release();
    }
  }
);

// PATCH /api/claims/:id/review (Penemu approves or rejects a claim)
router.patch('/claims/:id/review', requireAuth, writeLimiter, async (req, res, next) => {
  let conn;
  try {
    const claimId = parsePositiveInt(req.params.id);
    if (!claimId) {
      return res.status(400).json({ message: 'ID klaim tidak valid.' });
    }

    const rawBody = req.body && typeof req.body === 'object' ? req.body : {};
    const decision = optionalString(rawBody.decision, 'Keputusan', { max: 20 });
    const reviewNote = optionalString(rawBody.review_note, 'Catatan review', { max: 500 });

    if (!decision || !['disetujui', 'ditolak'].includes(decision)) {
      return res.status(400).json({ message: 'Keputusan harus disetujui atau ditolak.' });
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT cl.*, r.user_id AS finder_id, r.status AS report_status
       FROM claims cl
       JOIN reports r ON r.id = cl.found_report_id
       WHERE cl.id = ? AND r.deleted_at IS NULL
       FOR UPDATE`,
      [claimId]
    );
    const claim = rows[0];

    if (!claim) {
      await conn.rollback();
      return res.status(404).json({ message: 'Data klaim tidak ditemukan.' });
    }
    if (claim.finder_id !== req.user.id) {
      await conn.rollback();
      return res.status(403).json({ message: 'Hanya penemu barang yang dapat memverifikasi klaim.' });
    }
    if (claim.status !== 'menunggu') {
      await conn.rollback();
      return res.status(400).json({ message: 'Klaim ini sudah diproses sebelumnya.' });
    }

    await conn.query(
      'UPDATE claims SET status = ?, review_note = ?, reviewed_at = NOW() WHERE id = ?',
      [decision, reviewNote, claimId]
    );

    if (decision === 'disetujui') {
      // Mark found report as 'selesai' and auto-reject other pending claims
      await conn.query("UPDATE reports SET status = 'selesai' WHERE id = ?", [claim.found_report_id]);
      await conn.query(
        `UPDATE claims
         SET status = 'ditolak', review_note = 'Barang telah diserahkan ke pemilik terverifikasi', reviewed_at = NOW()
         WHERE found_report_id = ? AND id != ? AND status = 'menunggu'`,
        [claim.found_report_id, claimId]
      );

      await conn.query(
        `INSERT INTO report_status_logs (report_id, claim_id, changed_by, old_status, new_status, note)
         VALUES (?, ?, ?, ?, 'selesai', ?)`,
        [
          claim.found_report_id,
          claimId,
          req.user.id,
          claim.report_status,
          reviewNote || 'Klaim disetujui dan barang diserahkan ke pemilik',
        ]
      );

      // Defense-in-depth BOLA check: pastikan lost_report_id benar-benar milik claimant_id & bertipe hilang
      if (claim.lost_report_id) {
        const [updLost] = await conn.query(
          `UPDATE reports
           SET status = 'selesai'
           WHERE id = ? AND user_id = ? AND type = 'hilang' AND status = 'aktif' AND deleted_at IS NULL`,
          [claim.lost_report_id, claim.claimant_id]
        );
        if (updLost.affectedRows > 0) {
          await conn.query(
            `INSERT INTO report_status_logs (report_id, claim_id, changed_by, old_status, new_status, note)
             VALUES (?, ?, ?, 'aktif', 'selesai', 'Barang ditemukan dan klaim disetujui')`,
            [claim.lost_report_id, claimId, req.user.id]
          );
        }
      }
    } else {
      // Rejected: revert found report to 'aktif' if no other claims remain 'menunggu'
      const [otherPending] = await conn.query(
        "SELECT COUNT(*) AS cnt FROM claims WHERE found_report_id = ? AND status = 'menunggu'",
        [claim.found_report_id]
      );
      if (otherPending[0].cnt === 0 && claim.report_status === 'dalam_klaim') {
        await conn.query("UPDATE reports SET status = 'aktif' WHERE id = ?", [claim.found_report_id]);
      }

      await conn.query(
        `INSERT INTO report_status_logs (report_id, claim_id, changed_by, old_status, new_status, note)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          claim.found_report_id,
          claimId,
          req.user.id,
          claim.report_status,
          otherPending[0].cnt === 0 ? 'aktif' : 'dalam_klaim',
          reviewNote || 'Pengajuan klaim ditolak',
        ]
      );
    }

    await conn.commit();
    res.json({ message: `Klaim berhasil ${decision}.`, status: decision });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    next(err);
  } finally {
    if (conn) conn.release();
  }
});

module.exports = router;
