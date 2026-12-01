/* Layout & helper bersama untuk semua halaman MyBarangGweh.
 * Wajib dimuat setelah /js/api.js. */
const MBG = (() => {
  const API = MyBarangGwehAPI;
  const BRAND = 'MyBarangGweh';

  // ---------- Helper ----------
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  function parseDate(v) {
    if (!v) return null;
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
      const [y, m, d] = v.split('-').map(Number);
      return new Date(y, m - 1, d);
    }
    const d = new Date(v);
    return isNaN(d) ? null : d;
  }

  function fmtDate(v, withYear = true) {
    const d = parseDate(v);
    if (!d) return '-';
    return `${d.getDate()} ${MONTHS[d.getMonth()]}${withYear ? ' ' + d.getFullYear() : ''}`;
  }

  function fmtTimeWIB(v) {
    const d = parseDate(v);
    if (!d) return '';
    return d
      .toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false })
      .replace('.', ':');
  }

  const initials = (name) =>
    String(name || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase();

  const BADGE_CLASS = {
    success: 'bg-success-soft text-on-success',
    warning: 'bg-warning-soft text-on-warning',
    error: 'bg-error-soft text-on-error',
    'soft-blue': 'bg-soft-blue text-on-soft-blue',
  };
  const DOT_CLASS = { success: 'bg-success', warning: 'bg-warning', error: 'bg-error', 'soft-blue': 'bg-primary' };

  function badge(variant, label, { dot = true, size = 'label-sm' } = {}) {
    const v = BADGE_CLASS[variant] ? variant : 'soft-blue';
    return `<span class="inline-flex items-center gap-xs px-sm py-xs rounded-full ${BADGE_CLASS[v]} font-label text-${size}">
      ${dot ? `<span class="w-1.5 h-1.5 rounded-full ${DOT_CLASS[v]}" aria-hidden="true"></span>` : ''}
      <span>${esc(label)}</span></span>`;
  }

  const CLAIM_BADGE = {
    menunggu: ['warning', 'Menunggu Verifikasi'],
    disetujui: ['success', 'Disetujui'],
    ditolak: ['error', 'Ditolak'],
    dibatalkan: ['error', 'Dibatalkan'],
  };
  const claimBadge = (status, opts) => badge(...(CLAIM_BADGE[status] || ['soft-blue', status]), opts);

  function placeholderImage(cls = '') {
    return `<div class="w-full h-full flex items-center justify-center bg-soft-blue text-primary ${cls}">
      <span class="material-symbols-outlined" style="font-size:40px" aria-hidden="true">image</span></div>`;
  }

  function imgTag(src, alt, cls = 'w-full h-full object-cover') {
    return src
      ? `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" class="${cls}">`
      : placeholderImage();
  }

  // ---------- Sesi ----------
  const user = () => (API.getToken() ? API.getUser() : null);

  // ---------- Flash (toast yang tetap muncul setelah pindah halaman) ----------
  const FLASH_KEY = 'mbg_flash';

  function flash(message, type = 'info') {
    try {
      sessionStorage.setItem(FLASH_KEY, JSON.stringify({ message, type }));
    } catch {
      /* sessionStorage tidak tersedia, abaikan */
    }
  }

  function showFlash() {
    try {
      const raw = sessionStorage.getItem(FLASH_KEY);
      if (!raw) return;
      sessionStorage.removeItem(FLASH_KEY);
      const { message, type } = JSON.parse(raw);
      if (message) toast(message, type);
    } catch {
      /* abaikan */
    }
  }

  function goLogin(message = 'Silakan masuk terlebih dahulu untuk melanjutkan.') {
    flash(message, 'warning');
    const next = encodeURIComponent(location.pathname + location.search);
    location.href = `/masuk?next=${next}`;
  }

  // Kembalikan true bila sudah login; jika belum, tampilkan alert & redirect ke halaman masuk
  function requireLogin(message) {
    if (user()) return true;
    goLogin(message);
    return false;
  }

  function safeNext(fallback = '/') {
    const n = new URLSearchParams(location.search).get('next');
    return n && n.startsWith('/') && !n.startsWith('//') ? n : fallback;
  }

  function logout() {
    API.clearSession();
    flash('Anda telah keluar dari akun.', 'success');
    location.href = '/';
  }

  // ---------- Toast ----------
  const TOAST_STYLE = {
    success: ['bg-success-soft border-success text-on-success', 'check_circle'],
    error: ['bg-error-soft border-error text-on-error', 'error'],
    warning: ['bg-warning-soft border-warning text-on-warning', 'warning'],
    info: ['bg-surface border-primary text-on-surface', 'info'],
  };

  function toast(message, type = 'info', duration = 4500) {
    let box = document.getElementById('toast-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toast-box';
      box.setAttribute('aria-live', 'polite');
      box.className = 'fixed top-20 md:top-24 left-lg right-lg md:left-auto md:right-xl z-50 flex flex-col gap-sm md:w-96 pointer-events-none';
      document.body.appendChild(box);
    }
    const [tone, icon] = TOAST_STYLE[type] || TOAST_STYLE.info;
    const el = document.createElement('div');
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.className = `toast-enter pointer-events-auto flex items-start gap-sm px-lg py-md rounded-md border shadow-md font-body text-body-sm cursor-pointer ${tone}`;
    el.innerHTML = `<span class="material-symbols-outlined text-title-md shrink-0" aria-hidden="true">${icon}</span>
      <span class="flex-1">${esc(message)}</span>
      <span class="material-symbols-outlined text-body-md shrink-0 opacity-60" aria-label="Tutup">close</span>`;
    const remove = () => el.remove();
    el.addEventListener('click', remove);
    box.appendChild(el);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(remove, duration);
  }

  // ---------- Header / Footer / Bottom nav ----------
  const NAV = [
    { key: 'beranda', label: 'Beranda', href: '/', icon: 'home' },
    { key: 'cari', label: 'Cari & Filter', href: '/#cari', icon: 'search' },
    { key: 'riwayat', label: 'Riwayat Laporan', href: '/riwayat', icon: 'history' },
  ];

  function headerHtml({ active, search, searchPlaceholder, searchValue, back }) {
    const u = user();
    const navLinks = NAV.map((n) =>
      n.key === active
        ? `<a href="${n.href}" class="px-md py-sm rounded-md bg-soft-blue text-on-soft-blue font-label text-label-lg">${n.label}</a>`
        : `<a href="${n.href}" class="px-md py-sm rounded-md text-muted hover:text-on-surface hover:bg-surface-subtle font-label text-label-lg transition-colors duration-state-change">${n.label}</a>`
    ).join('');

    const searchForm = search
      ? `<form id="header-search" role="search" class="relative flex items-center order-last w-full md:order-none md:w-auto md:flex-1 md:max-w-md">
          <input id="header-search-input" type="search" value="${esc(searchValue || '')}" aria-label="Cari" placeholder="${esc(searchPlaceholder || 'Cari dompet, kunci, tas, atau lokasi...')}" class="w-full pl-lg pr-3xl py-sm rounded-full bg-surface-subtle border border-border text-body-md text-on-surface placeholder:text-muted focus:bg-surface focus:border-primary focus:ring-2 focus:ring-soft-blue focus:outline-none transition-colors duration-state-change">
          <button type="submit" aria-label="Cari" class="absolute right-xs inline-flex items-center justify-center w-8 h-8 rounded-full bg-primary text-on-primary hover:bg-secondary transition-colors duration-state-change">
            <span class="material-symbols-outlined text-body-md" aria-hidden="true">search</span>
          </button>
        </form>`
      : '';

    const account = u
      ? `<div class="relative" id="account-menu">
          <button type="button" id="account-btn" class="flex items-center gap-sm px-sm py-xs rounded-full hover:bg-surface-subtle transition-colors duration-state-change" aria-haspopup="true">
            <span class="w-9 h-9 rounded-full bg-soft-blue text-on-soft-blue flex items-center justify-center font-label text-label-md border border-border">${esc(initials(u.name))}</span>
            <span class="hidden sm:inline font-label text-label-lg text-on-surface max-w-[140px] truncate">${esc(u.name)}</span>
          </button>
          <div id="account-dropdown" hidden class="absolute right-0 mt-sm w-52 bg-surface border border-border rounded-md shadow-sm py-xs">
            <div class="px-lg py-sm border-b border-border"><p class="font-label text-label-md text-on-surface truncate">${esc(u.name)}</p><p class="font-body text-label-sm text-muted truncate">${esc(u.email)}</p></div>
            <a href="/riwayat" class="block px-lg py-sm font-label text-label-lg text-on-surface hover:bg-surface-subtle">Riwayat Laporan</a>
            <button type="button" id="logout-btn" class="w-full text-left px-lg py-sm font-label text-label-lg text-on-surface hover:bg-surface-subtle">Keluar</button>
          </div>
        </div>`
      : `<a href="/masuk?next=${encodeURIComponent(location.pathname + location.search)}" class="inline-flex items-center gap-sm px-lg py-sm rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-secondary transition-colors duration-state-change">Masuk</a>`;

    const left = back
      ? `<a href="${back.href}" class="inline-flex items-center gap-sm px-md py-sm rounded-md bg-surface-subtle border border-border text-on-surface hover:bg-soft-blue font-label text-label-lg transition-colors duration-state-change">
           <span class="material-symbols-outlined text-title-md" aria-hidden="true">arrow_back</span><span>${esc(back.label)}</span></a>`
      : `<a href="/" class="flex items-center gap-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-md">
           <span class="w-9 h-9 rounded-md bg-primary text-on-primary flex items-center justify-center"><span class="material-symbols-outlined text-title-md" aria-hidden="true">find_in_page</span></span>
           <span class="font-headline text-headline-sm text-on-surface">${BRAND}</span></a>
         <nav aria-label="Navigasi Utama" class="hidden md:flex items-center gap-sm ml-xl">${navLinks}</nav>`;

    return `<header class="sticky top-0 z-30 bg-surface border-b border-border">
      <div class="max-w-7xl mx-auto px-lg md:px-xl py-md md:py-0 md:h-20 flex flex-wrap md:flex-nowrap items-center justify-between gap-md md:gap-xl">
        <div class="flex items-center gap-sm">${left}</div>
        ${searchForm}
        <div class="flex items-center gap-md">${account}</div>
      </div></header>`;
  }

  function footerHtml() {
    return `<footer class="bg-surface border-t border-border py-lg px-xl mt-2xl">
      <div class="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-md">
        <p class="font-body text-body-sm text-muted">© ${new Date().getFullYear()} ${BRAND} — Platform Lost &amp; Found Kampus</p>
        <div class="flex items-center gap-lg">
          <a href="/" class="font-body text-body-sm text-muted hover:text-on-surface">Beranda</a>
          <a href="/riwayat" class="font-body text-body-sm text-muted hover:text-on-surface">Riwayat</a>
        </div>
      </div></footer>`;
  }

  function bottomNavHtml(active) {
    const items = [
      { key: 'beranda', label: 'Beranda', href: '/', icon: 'home' },
      { key: 'lapor', label: 'Lapor', href: '/lapor', icon: 'add_circle' },
      { key: 'riwayat', label: 'Riwayat', href: '/riwayat', icon: 'history' },
      { key: 'akun', label: user() ? 'Akun' : 'Masuk', href: '/masuk', icon: 'person' },
    ];
    return `<nav aria-label="Navigasi Bawah" class="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface border-t border-border grid grid-cols-4">
      ${items
        .map(
          (i) => `<a href="${i.href}" class="flex flex-col items-center gap-xs py-sm ${i.key === active ? 'text-primary' : 'text-muted'}">
            <span class="material-symbols-outlined text-title-md" aria-hidden="true">${i.icon}</span>
            <span class="font-label text-label-sm">${i.label}</span></a>`
        )
        .join('')}</nav>`;
  }

  /**
   * Pasang header, footer & bottom-nav.
   * opts: { active, search: bool, searchPlaceholder, searchValue, onSearch(q), back: {href,label}, footer: bool }
   */
  function mount(opts = {}) {
    const h = document.getElementById('site-header');
    if (h) h.innerHTML = headerHtml(opts);
    const f = document.getElementById('site-footer');
    if (f && opts.footer !== false) f.innerHTML = footerHtml();
    if (opts.bottomNav !== false && !opts.back) {
      document.body.insertAdjacentHTML('beforeend', bottomNavHtml(opts.active));
      document.body.classList.add('pb-16', 'md:pb-0');
    }

    const form = document.getElementById('header-search');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = document.getElementById('header-search-input').value.trim();
        if (opts.onSearch) opts.onSearch(q);
        else location.href = `/?q=${encodeURIComponent(q)}#cari`;
      });
    }

    const btn = document.getElementById('account-btn');
    if (btn) {
      const dd = document.getElementById('account-dropdown');
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        dd.hidden = !dd.hidden;
      });
      document.addEventListener('click', () => (dd.hidden = true));
      document.getElementById('logout-btn').addEventListener('click', logout);
    }
  }

  // Tangani error API di halaman: 401 -> alert + ke halaman masuk; lainnya -> toast error
  function handleError(err) {
    if (err && err.status === 401 && !location.pathname.startsWith('/masuk')) {
      goLogin(err.message || 'Sesi Anda telah berakhir, silakan masuk kembali.');
      return;
    }
    toast((err && err.message) || 'Terjadi kesalahan.', 'error');
  }

  // Tampilkan toast yang dikirim dari halaman sebelumnya (mis. "Silakan masuk dulu")
  showFlash();

  return {
    API, BRAND, esc, fmtDate, fmtTimeWIB, parseDate, initials, badge, claimBadge,
    imgTag, placeholderImage, user, flash, goLogin, requireLogin, safeNext, logout, toast, mount, handleError,
  };
})();
