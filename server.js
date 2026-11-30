require('dotenv').config();
const app = require('./src/app');

// Lokal: `npm start` / `npm run dev` -> jalankan server HTTP biasa.
// Vercel: file ini hanya meng-export `app` (tidak boleh app.listen).
if (require.main === module) {
  const pool = require('./src/config/db');
  const PORT = Number(process.env.PORT || 3000);

  pool
    .getConnection()
    .then((conn) => {
      conn.release();
      console.log(`MySQL connected: ${process.env.DB_NAME}`);
    })
    .catch((err) => {
      // Jangan matikan server; endpoint non-DB (health, halaman test) tetap bisa dipakai.
      console.error('Failed to connect to MySQL:', err.message);
    })
    .finally(() => {
      app.listen(PORT, () => {
        console.log(`MyBarangGweh server running at http://localhost:${PORT}`);
      });
    });
}

module.exports = app;
