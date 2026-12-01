// Membangun konfigurasi koneksi MySQL dari env.
// Prioritas: DATABASE_URL (mysql://user:pass@host:port/db), lalu DB_HOST/DB_PORT/DB_USER/...
// SSL otomatis aktif jika: DB_SSL=true, host TiDB Cloud, atau berjalan di Vercel/production.
// Paksa mati dengan DB_SSL=false.

function buildDbConfig() {
  let host = process.env.DB_HOST || '127.0.0.1';
  let port = Number(process.env.DB_PORT || 3306);
  let user = process.env.DB_USER || 'root';
  let password = process.env.DB_PASSWORD || '';
  let database = process.env.DB_NAME || 'lost_and_found';

  const rawUrl = process.env.DATABASE_URL;
  if (rawUrl) {
    const u = new URL(rawUrl);
    host = u.hostname;
    port = Number(u.port || 3306);
    user = decodeURIComponent(u.username);
    password = decodeURIComponent(u.password);
    database = decodeURIComponent(u.pathname.replace(/^\//, '')) || database;
  }

  let useSsl;
  if (process.env.DB_SSL !== undefined) {
    useSsl = process.env.DB_SSL === 'true';
  } else {
    useSsl =
      /tidbcloud\.com$/i.test(host) ||
      Boolean(rawUrl && /[?&]ssl=/i.test(rawUrl)) ||
      Boolean(process.env.VERCEL) ||
      process.env.NODE_ENV === 'production';
  }

  return {
    host,
    port,
    user,
    password,
    database,
    ssl: useSsl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
  };
}

module.exports = { buildDbConfig };
