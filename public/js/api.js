const API_BASE = '/api';

const MyBarangGwehAPI = {
  getToken() {
    return localStorage.getItem('tb_token');
  },
  getUser() {
    try {
      return JSON.parse(localStorage.getItem('tb_user'));
    } catch {
      return null;
    }
  },
  setSession(token, user) {
    localStorage.setItem('tb_token', token);
    localStorage.setItem('tb_user', JSON.stringify(user));
  },
  clearSession() {
    localStorage.removeItem('tb_token');
    localStorage.removeItem('tb_user');
  },
  async request(endpoint, options = {}) {
    const headers = { ...(options.headers || {}) };
    const token = this.getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (!(options.body instanceof FormData) && options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${API_BASE}${endpoint}`, { ...options, headers });
    let data;
    try {
      data = await res.json();
    } catch {
      data = { message: `Respons bukan JSON (HTTP ${res.status})` };
    }
    if (!res.ok) {
      const err = new Error(data.message || 'Permintaan gagal');
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  },
  health: () => MyBarangGwehAPI.request('/health'),
  getCategories: () => MyBarangGwehAPI.request('/categories'),
  getLocations: () => MyBarangGwehAPI.request('/locations'),
  login: (email, password) =>
    MyBarangGwehAPI.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (payload) =>
    MyBarangGwehAPI.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  me: () => MyBarangGwehAPI.request('/auth/me'),
  getReports: (params = {}) => {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== '' && v != null)
    );
    const qs = new URLSearchParams(clean).toString();
    return MyBarangGwehAPI.request(`/reports${qs ? `?${qs}` : ''}`);
  },
  getReportDetail: (id) => MyBarangGwehAPI.request(`/reports/${id}`),
  createReport: (formData) =>
    MyBarangGwehAPI.request('/reports', {
      method: 'POST',
      body: formData, // FormData with title, type, category_name/id, location_text, event_date, description, image
    }),
  updateReportStatus: (id, status, note) =>
    MyBarangGwehAPI.request(`/reports/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, note }),
    }),
  submitClaim: (reportId, formData) =>
    MyBarangGwehAPI.request(`/reports/${reportId}/claims`, {
      method: 'POST',
      body: formData,
    }),
  reviewClaim: (claimId, decision, review_note) =>
    MyBarangGwehAPI.request(`/claims/${claimId}/review`, {
      method: 'PATCH',
      body: JSON.stringify({ decision, review_note }),
    }),
  getHistory: (q = '') =>
    MyBarangGwehAPI.request(`/history${q ? `?q=${encodeURIComponent(q)}` : ''}`),
};
