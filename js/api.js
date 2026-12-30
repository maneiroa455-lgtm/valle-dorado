// Valle Dorado — cliente de la API del servidor (cuentas, guardado, códigos, poderes).

export class FarmApi {
  constructor(base = '') {
    this.base = (base || '').replace(/\/$/, '');
    this.token = null;
    this.profile = null;
    this.online = false;
    this.banned = false;
  }

  async _fetch(path, options = {}) {
    try {
      const res = await fetch(this.base + path, {
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        ...options,
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('json')) {
        // hosting estático sin server.py: se juega en modo local
        this.online = false;
        return { ok: false, offline: true, status: res.status };
      }
      const data = await res.json().catch(() => ({}));
      data.status = res.status;
      this.online = res.status < 500;
      if (data.banned) this.banned = true;
      return data;
    } catch (err) {
      this.online = false;
      return { ok: false, offline: true, error: 'sin conexión con el servidor' };
    }
  }

  health() {
    return this._fetch('/api/health');
  }

  async state(token) {
    const q = token ? `?token=${encodeURIComponent(token)}` : '';
    const data = await this._fetch('/api/state' + q, { method: 'GET' });
    if (data.ok) {
      this.token = data.token;
      this.profile = data.profile;
    }
    return data;
  }

  async register(payload) {
    const data = await this._fetch('/api/register', { method: 'POST', body: JSON.stringify(payload) });
    if (data.ok) {
      this.token = data.token;
      this.profile = data.profile;
    }
    return data;
  }

  async login(payload) {
    const data = await this._fetch('/api/login', { method: 'POST', body: JSON.stringify(payload) });
    if (data.ok) {
      this.token = data.token;
      this.profile = data.profile;
    }
    return data;
  }

  async save(payload) {
    const data = await this._fetch('/api/save', { method: 'POST', body: JSON.stringify({ ...payload, token: this.token }) });
    if (data.ok) this.profile = data.profile;
    return data;
  }

  async reset() {
    const data = await this._fetch('/api/reset', { method: 'POST', body: JSON.stringify({ token: this.token }) });
    if (data.ok) this.profile = data.profile;
    return data;
  }

  async verify(code) {
    const data = await this._fetch('/api/verify', { method: 'POST', body: JSON.stringify({ token: this.token, code }) });
    if (data.ok) this.profile = data.profile;
    return data;
  }

  async redeemCode(code) {
    const data = await this._fetch('/api/codes/redeem', { method: 'POST', body: JSON.stringify({ token: this.token, code }) });
    if (data.ok && data.profile) this.profile = data.profile;
    return data;
  }

  async manageCodes(action, payload = {}) {
    const data = await this._fetch('/api/codes/manage', { method: 'POST', body: JSON.stringify({ token: this.token, action, ...payload }) });
    return data;
  }

  async reports(action = 'list', payload = {}) {
    return this._fetch('/api/reports', { method: 'POST', body: JSON.stringify({ token: this.token, action, ...payload }) });
  }

  async power(action) {
    return this._fetch('/api/power', { method: 'POST', body: JSON.stringify({ token: this.token, action }) });
  }

  async logout() {
    return this._fetch('/api/logout', { method: 'POST', body: JSON.stringify({ token: this.token }) });
  }
}
