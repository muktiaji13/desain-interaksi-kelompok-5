const mysql = require('mysql2/promise');

// Cloud MySQL (TiDB Cloud, PlanetScale, Aiven, dll) mewajibkan koneksi TLS.
// Aktif otomatis di production / Vercel, atau paksa lewat DB_SSL=true.
// Matikan dengan DB_SSL=false (mis. MySQL lokal tanpa SSL).
const useSsl =
  process.env.DB_SSL !== undefined
    ? process.env.DB_SSL === 'true'
    : Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'lost_and_found',
  waitForConnections: true,
  // Serverless: tiap instance function punya pool sendiri, jaga tetap kecil.
  connectionLimit: Number(process.env.DB_POOL_SIZE || (process.env.VERCEL ? 3 : 10)),
  queueLimit: 0,
  timezone: '+07:00',
  connectTimeout: 15000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  ssl: useSsl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
});

module.exports = pool;
