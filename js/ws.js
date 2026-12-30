// Valle Dorado — multijugador (ws.js): WebSocket contra el servidor configurado (wss:// si la URL es https) con alternativa de sondeo HTTP si el proxy lo corta.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function jsonFetch(url, options) {
  const res = await fetch(url, { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...options });
  let data = {};
  try { data = await res.json(); } catch { /* nada */ }
  data.status = res.status;
  return data;
}

export class Net {
  constructor({ base = '', onEvent = () => {}, onStatus = () => {} } = {}) {
    this.base = (base || '').replace(/\/$/, '');
    this.onEvent = onEvent;
    this.onStatus = onStatus;
    this.mode = 'off';           // 'off' | 'ws' | 'poll'
    this.alive = false;
    this.token = '';
    this.device = '';
    this.ws = null;
    this.cid = '';
    this.seq = 0;
    this.outbox = [];
    this.flushing = false;
    this.heartbeat = null;
    this.reconnectTimer = null;
  }

  _httpBase() {
    // Solo se usa el servidor configurado (js/config.js o el menú): nunca una dirección local.
    return this.base || '';
  }

  async start({ token, deviceId, x = 0, z = 0 }) {
    this.token = token;
    this.device = deviceId;
    this.x = x;
    this.z = z;
    this.alive = true;
    this._connect();
  }

  stop() {
    this.alive = false;
    clearInterval(this.heartbeat);
    clearTimeout(this.reconnectTimer);
    if (this.ws) { try { this.ws.close(); } catch { /* nada */ } }
    this.ws = null;
    if (this.mode === 'poll' && this.cid) {
      try { fetch(this._httpBase() + '/api/net/close', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid: this.cid }), keepalive: true }); } catch { /* nada */ }
    }
    this.mode = 'off';
    this.onStatus('off');
  }

  async _connect() {
    if (!this.alive) return;
    const base = this._httpBase();
    if (!base) { this.onStatus('offline'); return; }
    this.onStatus('connecting');
    let wsUrl = '';
    try {
      const u = new URL(base);
      const proto = u.protocol === 'https:' ? 'wss:' : 'ws:';
      wsUrl = `${proto}//${u.host}/ws?token=${encodeURIComponent(this.token)}&x=${this.x.toFixed(1)}&z=${this.z.toFixed(1)}`;
    } catch { wsUrl = ''; }

    let settled = false;
    const usePolling = () => { if (!settled) { settled = true; this._startPolling(); } };

    if (wsUrl && typeof WebSocket !== 'undefined') {
      try {
        const ws = new WebSocket(wsUrl);
        const timer = setTimeout(() => { if (!settled) { try { ws.close(); } catch { /* nada */ } usePolling(); } }, 4000);
        ws.onopen = () => {
          if (settled) { try { ws.close(); } catch { /* nada */ } return; }
          settled = true;
          clearTimeout(timer);
          this.ws = ws;
          this.mode = 'ws';
          this.onStatus('online');
          this._startHeartbeat();
        };
        ws.onmessage = (ev) => {
          try { this.onEvent(JSON.parse(ev.data)); } catch { /* nada */ }
        };
        ws.onclose = () => {
          if (!settled) { clearTimeout(timer); usePolling(); return; }
          if (this.mode === 'ws') this._lost();
        };
        ws.onerror = () => { /* onclose se encarga */ };
        return;
      } catch { /* cae a sondeo */ }
    }
    usePolling();
  }

  _lost() {
    if (!this.alive) return;
    this.ws = null;
    this.mode = 'off';
    this.onStatus('reconnecting');
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this._connect(), 2500);
  }

  async _startPolling() {
    if (!this.alive) return;
    try {
      const res = await jsonFetch(this._httpBase() + '/api/net/connect', {
        method: 'POST',
        body: JSON.stringify({ token: this.token, x: this.x, z: this.z }),
      });
      if (!res.ok) {
        this.onStatus(res.banned ? 'banned' : 'offline');
        return;
      }
      this.mode = 'poll';
      this.cid = res.cid;
      this.seq = 0;
      this.onStatus('online');
      this._startHeartbeat();
      if (res.welcome) this.onEvent(res.welcome);
      this._pollLoop();
    } catch {
      this.onStatus('offline');
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this._connect(), 4000);
    }
  }

  async _pollLoop() {
    while (this.alive && this.mode === 'poll') {
      try {
        const res = await jsonFetch(`${this._httpBase()}/api/net/poll?cid=${encodeURIComponent(this.cid)}&since=${this.seq}`);
        if (!res.ok) { if (res.status === 404) { this.mode = 'off'; this._lost(); } }
        else {
          for (const m of res.messages || []) {
            if (m._seq) this.seq = Math.max(this.seq, m._seq);
            this.onEvent(m);
          }
        }
      } catch { await sleep(600); }
      await sleep(40);
    }
  }

  _startHeartbeat() {
    clearInterval(this.heartbeat);
    this.heartbeat = setInterval(() => this.send({ t: 'ping' }), 20000);
  }

  send(obj) {
    if (!this.alive) return;
    if (this.mode === 'ws' && this.ws && this.ws.readyState === 1) {
      try { this.ws.send(JSON.stringify(obj)); } catch { /* nada */ }
      return;
    }
    if (this.mode === 'poll') {
      this.outbox.push(obj);
      if (!this.flushing) this._flush();
    }
  }

  async _flush() {
    this.flushing = true;
    while (this.outbox.length && this.mode === 'poll' && this.alive) {
      const batch = this.outbox.splice(0, 40);
      try {
        await jsonFetch(this._httpBase() + '/api/net/send', { method: 'POST', body: JSON.stringify({ cid: this.cid, msgs: batch }) });
      } catch { await sleep(300); }
    }
    this.flushing = false;
  }
}
