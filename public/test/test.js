// Helper bersama untuk halaman testing endpoint (butuh /js/api.js dimuat lebih dulu)
const PAGES = [
  ['/', 'Aplikasi'],
  ['/test/index', 'Home'],
  ['/test/auth', 'Auth'],
  ['/test/reports', 'Laporan'],
  ['/test/report-form', 'Buat Laporan'],
  ['/test/claims', 'Klaim'],
  ['/test/history', 'Riwayat'],
];

function renderChrome(title) {
  const current = location.pathname.replace(/\.html$/, '').replace(/\/$/, '/index');
  document.body.insertAdjacentHTML(
    'afterbegin',
    `<h1>MyBarangGweh – ${title}</h1>
     <nav>${PAGES.map(
       ([href, label]) => `<a href="${href}" class="${href === current ? 'active' : ''}">${label}</a>`
     ).join('')}</nav>
     <div id="session"><span id="session-text"></span><button class="secondary" id="logout-btn" style="margin:0">Logout</button></div>`
  );
  document.getElementById('logout-btn').onclick = () => {
    MyBarangGwehAPI.clearSession();
    refreshSession();
  };
  refreshSession();
}

function refreshSession() {
  const user = MyBarangGwehAPI.getUser();
  document.getElementById('session-text').textContent =
    MyBarangGwehAPI.getToken() && user
      ? `Login sebagai ${user.name} <${user.email}> (id ${user.id}, ${user.role})`
      : 'Belum login (buka halaman Auth)';
}

// Jalankan promise API & tampilkan hasilnya di elemen <pre>
async function run(preId, fn) {
  const pre = document.getElementById(preId);
  pre.className = '';
  pre.textContent = 'Loading...';
  try {
    const data = await fn();
    pre.textContent = JSON.stringify(data, null, 2);
    return data;
  } catch (err) {
    pre.className = 'error';
    pre.textContent = `ERROR${err.status ? ' ' + err.status : ''}: ${err.message}`;
  }
}

// Isi <select> dari endpoint kategori / lokasi
async function fillSelect(selectId, loader, blankLabel) {
  const sel = document.getElementById(selectId);
  try {
    const { data } = await loader();
    sel.innerHTML =
      `<option value="">${blankLabel}</option>` +
      data.map((d) => `<option value="${d.id}">${d.name}</option>`).join('');
  } catch (err) {
    sel.innerHTML = `<option value="">(gagal memuat: ${err.message})</option>`;
  }
}

const $ = (id) => document.getElementById(id);
