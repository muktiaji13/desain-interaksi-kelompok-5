const mysql = require('mysql2/promise');
const { buildDbConfig } = require('./dbConfig');

const pool = mysql.createPool({
  ...buildDbConfig(),
  waitForConnections: true,
  // Serverless: tiap instance function punya pool sendiri, jaga tetap kecil.
  connectionLimit: Number(process.env.DB_POOL_SIZE || (process.env.VERCEL ? 3 : 10)),
  queueLimit: 0,
  timezone: '+07:00',
  // Kolom DATE dikembalikan sebagai 'YYYY-MM-DD' agar tanggal tidak bergeser oleh zona waktu
  dateStrings: ['DATE'],
  connectTimeout: 15000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
});

module.exports = pool;
