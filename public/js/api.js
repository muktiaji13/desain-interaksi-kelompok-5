const API_BASE = '/api';

const MyBarangGwehAPI = {
  getToken() {
    return localStorage.getItem('tb_token');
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
    const headers = options.headers || {};
    const token = this.getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (!(options.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${API_BASE}${endpoint}`, { ...options, headers });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Permintaan gagal');
    return data;
  },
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
  getReports: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return MyBarangGwehAPI.request(`/reports${qs ? `?${qs}` : ''}`);
  },
  getReportDetail: (id) => MyBarangGwehAPI.request(`/reports/${id}`),
  createReport: (formData) =>
    MyBarangGwehAPI.request('/reports', {
      method: 'POST',
      body: formData, // FormData with title, type, category_name/id, location_text, event_date, description, image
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
