require('dotenv').config();
const app = require('./src/app');
const pool = require('./src/config/db');

const PORT = Number(process.env.PORT || 3000);

async function start() {
  try {
    const conn = await pool.getConnection();
    conn.release();
    console.log('MySQL connected: mybaranggweh');

    app.listen(PORT, () => {
      console.log(`MyBarangGweh server running at http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to connect to MySQL:', err.message);
    process.exit(1);
  }
}

start();
