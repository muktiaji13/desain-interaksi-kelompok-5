function mapReportBadge(report) {
  if (report.status === 'selesai') {
    return { code: 'selesai', label: 'Selesai', variant: 'success' };
  }
  if (report.status === 'dibatalkan') {
    return { code: 'dibatalkan', label: 'Dibatalkan', variant: 'error' };
  }
  if (report.status === 'dalam_klaim') {
    return {
      code: 'dalam_klaim',
      label: report.type === 'hilang' ? 'Barang Ditemukan' : 'Menunggu Verifikasi',
      variant: report.type === 'hilang' ? 'success' : 'warning',
    };
  }
  // status === 'aktif'
  return {
    code: 'aktif',
    label: report.type === 'hilang' ? 'Sedang Diproses' : 'Ditemukan',
    variant: report.type === 'hilang' ? 'soft-blue' : 'success',
  };
}

function mapClaimBadge(claimStatus) {
  const map = {
    menunggu: { code: 'menunggu', label: 'Menunggu Verifikasi', variant: 'warning' },
    disetujui: { code: 'disetujui', label: 'Selesai', variant: 'success' },
    ditolak: { code: 'ditolak', label: 'Ditolak', variant: 'error' },
    dibatalkan: { code: 'dibatalkan', label: 'Dibatalkan', variant: 'error' },
  };
  return map[claimStatus] || { code: claimStatus, label: claimStatus, variant: 'soft-blue' };
}

module.exports = { mapReportBadge, mapClaimBadge };
