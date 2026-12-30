// Valle Dorado — sonido 100 % sintetizado con WebAudio. No hay ningún mp3 ni archivo de audio.

const SEMI = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };

function freqOf(note) {
  const m = /^([A-G]#?)(\d)$/.exec(note);
  if (!m) return 440;
  const midi = 12 * (parseInt(m[2], 10) + 1) + SEMI[m[1]];
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Progresión en Re mayor: D · Bm · G · A · D · F#m · G · A
const BARS = [
  { root: 'D2', chord: ['D3', 'F#3', 'A3', 'D4'] },
  { root: 'B1', chord: ['B2', 'D3', 'F#3', 'B3'] },
  { root: 'G1', chord: ['G2', 'B2', 'D3', 'G3'] },
  { root: 'A1', chord: ['A2', 'C#3', 'E3', 'A3'] },
  { root: 'D2', chord: ['D3', 'F#3', 'A3', 'D4'] },
  { root: 'F#1', chord: ['F#2', 'A2', 'C#3', 'F#3'] },
  { root: 'G1', chord: ['G2', 'B2', 'D3', 'G3'] },
  { root: 'A1', chord: ['A2', 'C#3', 'E3', 'A3'] },
];
const MELODY_SCALE = ['D4', 'E4', 'F#4', 'A4', 'B4', 'D5', 'E5', 'F#5', 'A5'];
const BPM = 92;
const EIGHTH = 60 / BPM / 2;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.ambBus = null;
    this.delaySend = null;
    this.noiseBuf = null;
    this.settings = { music: 0.55, sfx: 0.8, muted: false };
    this.mode = 'day';
    this._timer = null;
    this._ambTimer = null;
    this._step = 0;
    this._nextTime = 0;
    this._melIdx = 4;
    this._started = false;
    this._lastBird = 0;
  }

  get running() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  applySettings(s = {}) {
    Object.assign(this.settings, s);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.settings.muted ? 0 : 1, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.settings.music, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.settings.sfx, t, 0.05);
  }

  async start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.006;
    comp.release.value = 0.25;
    comp.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.gain.value = this.settings.muted ? 0 : 1;
    this.master.connect(comp);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.settings.music;
    this.musicBus.connect(this.master);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.settings.sfx;
    this.sfxBus.connect(this.master);

    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = 0.9;
    this.ambBus.connect(this.master);

    // eco suave para la melodía
    const delay = ctx.createDelay(1);
    delay.delayTime.value = EIGHTH * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 1;
    this.delaySend.connect(delay);
    delay.connect(lp);
    lp.connect(fb);
    fb.connect(delay);
    delay.connect(this.musicBus);

    // ruido blanco reutilizable
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // viento de fondo
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuf;
    wind.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 320;
    bp.Q.value = 0.6;
    const wg = ctx.createGain();
    wg.gain.value = 0.03;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.018;
    lfo.connect(lfoGain);
    lfoGain.connect(wg.gain);
    wind.connect(bp);
    bp.connect(wg);
    wg.connect(this.ambBus);
    wind.start();
    lfo.start();

    this._started = true;
    this._nextTime = ctx.currentTime + 0.15;
    this._timer = setInterval(() => this._tick(), 100);
    this._ambTimer = setInterval(() => this._ambientTick(), 450);
  }

  setMode(mode) {
    this.mode = mode;
  }

  toggleMute() {
    this.settings.muted = !this.settings.muted;
    this.applySettings();
    return this.settings.muted;
  }

  // ------------------------------------------------------------------ música

  _tick() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this._nextTime < now - 0.5) this._nextTime = now + 0.05; // tras una pausa larga
    while (this._nextTime < now + 0.45) {
      this._scheduleStep(this._step, this._nextTime);
      this._step++;
      this._nextTime += EIGHTH;
    }
  }

  _scheduleStep(step, time) {
    const ctx = this.ctx;
    const bar = BARS[Math.floor(step / 8) % BARS.length];
    const pos = step % 8;
    const barDur = EIGHTH * 8;
    const night = this.mode === 'night';

    if (pos === 0) {
      this._pad(bar.chord, time, barDur, night);
      if (night || Math.random() < 0.5) this._bell(bar.chord, time);
    }
    if (pos === 0 || pos === 4) this._bass(freqOf(bar.root), time, 0.75);
    if (!night && (pos === 0 || pos === 4)) this._kick(time);
    if (!night && pos % 2 === 1 && Math.random() < 0.75) this._hat(time, 0.028);

    const chance = night ? 0.22 : 0.5;
    if (Math.random() < chance) {
      const leap = Math.random() < 0.25 ? 2 : 1;
      this._melIdx = Math.max(0, Math.min(MELODY_SCALE.length - 1, this._melIdx + leap * (Math.random() < 0.5 ? -1 : 1)));
      this._pluck(freqOf(MELODY_SCALE[this._melIdx]), time, night ? 0.1 : 0.13);
    }
    // pequeña respuesta armónica cerca del final de la barra
    if (pos === 6 && Math.random() < 0.4) {
      this._pluck(freqOf(bar.chord[2]) * 2, time, 0.07);
    }
  }

  _pad(notes, time, barDur, night) {
    const ctx = this.ctx;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(night ? 520 : 980, time);
    filt.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.034, time + 0.7);
    g.gain.setValueAtTime(0.034, time + barDur - 0.2);
    g.gain.linearRampToValueAtTime(0.0001, time + barDur + 1.1);
    filt.connect(g);
    g.connect(this.musicBus);
    for (const note of notes) {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = freqOf(note);
        o.detune.value = det;
        o.connect(filt);
        o.start(time);
        o.stop(time + barDur + 1.3);
      }
    }
  }

  _bell(notes, time) {
    const f = freqOf(notes[Math.floor(Math.random() * notes.length)]) * 2;
    this._pluck(f, time + EIGHTH * 0.5, 0.05, 'sine');
  }

  _bass(f, time, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, time);
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(f * 2, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.11, time + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    const g2 = ctx.createGain();
    g2.gain.value = 0.22;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    o.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(g);
    g.connect(this.musicBus);
    o.start(time);
    o2.start(time);
    o.stop(time + dur + 0.05);
    o2.stop(time + dur + 0.05);
  }

  _kick(time) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, time);
    o.frequency.exponentialRampToValueAtTime(42, time + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
    o.connect(g);
    g.connect(this.musicBus);
    o.start(time);
    o.stop(time + 0.25);
  }

  _hat(time, vol) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.musicBus);
    src.start(time, Math.random());
    src.stop(time + 0.07);
  }

  _pluck(f, time, vol, type = 'triangle') {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, time);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, time);
    lp.frequency.exponentialRampToValueAtTime(900, time + 0.35);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vol, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.42);
    o.connect(lp);
    lp.connect(g);
    g.connect(this.musicBus);
    g.connect(this.delaySend);
    o.start(time);
    o.stop(time + 0.5);
  }

  // --------------------------------------------------------------- ambiente

  _ambientTick() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this._lastBird < 0.6) return;
    if (this.mode === 'night') {
      if (Math.random() < 0.45) {
        this._lastBird = now;
        this._cricket(now + 0.05);
      }
    } else if (Math.random() < 0.16) {
      this._lastBird = now;
      this._bird(now + 0.03);
    }
  }

  _bird(time) {
    const ctx = this.ctx;
    const base = 2200 + Math.random() * 2200;
    const notes = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < notes; i++) {
      const t = time + i * (0.07 + Math.random() * 0.05);
      const o = ctx.createOscillator();
      o.type = 'sine';
      const f = base * (0.9 + Math.random() * 0.35);
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.4 : 0.72), t + 0.06);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.035, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
      o.connect(g);
      g.connect(this.ambBus);
      o.start(t);
      o.stop(t + 0.11);
    }
  }

  _cricket(time) {
    const ctx = this.ctx;
    for (let i = 0; i < 4; i++) {
      const t = time + i * 0.035;
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 4100 + Math.random() * 300;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.012, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
      o.connect(g);
      g.connect(this.ambBus);
      o.start(t);
      o.stop(t + 0.03);
    }
  }

  // ------------------------------------------------------------------- sfx

  _tone({ type = 'sine', f0, f1 = f0, time, dur = 0.2, vol = 0.1, attack = 0.006, filter = 0, dest = null }) {
    const ctx = this.ctx;
    const t = time ?? ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filter;
      o.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(dest || this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  _breath({ time, dur = 0.1, vol = 0.08, f0 = 900, f1 = f0, q = 1, type = 'bandpass', dest = null }) {
    const ctx = this.ctx;
    const t = time ?? ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(dest || this.sfxBus);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  sfx(name, opt = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.005;
    const rnd = (a, b) => a + Math.random() * (b - a);

    switch (name) {
      case 'step':
        this._breath({ time: t, dur: 0.07, vol: 0.05, f0: rnd(220, 360), q: 0.9 });
        break;
      case 'jump':
        this._tone({ type: 'sine', f0: 220, f1: 430, dur: 0.16, vol: 0.07, time: t });
        break;
      case 'land':
        this._breath({ time: t, dur: 0.09, vol: 0.06, f0: 140, q: 0.8 });
        break;
      case 'plant':
        this._tone({ type: 'triangle', f0: 240, f1: 120, dur: 0.14, vol: 0.12, time: t });
        this._breath({ time: t, dur: 0.08, vol: 0.05, f0: 500, q: 0.7 });
        break;
      case 'water':
        this._breath({ time: t, dur: 0.55, vol: 0.07, f0: 700, f1: 2600, q: 1.2 });
        for (let i = 0; i < 4; i++) {
          this._tone({ type: 'sine', f0: rnd(600, 1100), f1: rnd(900, 1500), dur: 0.06, vol: 0.035, time: t + 0.08 + i * 0.09 });
        }
        break;
      case 'harvest': {
        const notes = [587.33, 739.99, 880.0, 1174.66];
        notes.forEach((f, i) => this._tone({ type: 'triangle', f0: f, dur: 0.28, vol: 0.1, time: t + i * 0.055 }));
        this._breath({ time: t, dur: 0.12, vol: 0.05, f0: 1800, q: 0.7 });
        break;
      }
      case 'coin':
        this._tone({ type: 'sine', f0: 1318.5, dur: 0.12, vol: 0.09, time: t });
        this._tone({ type: 'sine', f0: 1760, dur: 0.3, vol: 0.09, time: t + 0.07 });
        break;
      case 'diamond':
        [1567.98, 2093, 2637].forEach((f, i) => this._tone({ type: 'sine', f0: f, dur: 0.35, vol: 0.07, time: t + i * 0.05 }));
        break;
      case 'buy':
        this._tone({ type: 'triangle', f0: 660, f1: 990, dur: 0.1, vol: 0.08, time: t });
        this._tone({ type: 'sine', f0: 1320, dur: 0.16, vol: 0.06, time: t + 0.06 });
        break;
      case 'fail':
        this._tone({ type: 'sawtooth', f0: 160, f1: 90, dur: 0.2, vol: 0.07, time: t, filter: 600 });
        break;
      case 'levelup': {
        const notes = [440, 554.37, 659.25, 880, 1108.73];
        notes.forEach((f, i) => {
          this._tone({ type: 'triangle', f0: f, dur: 0.4, vol: 0.11, time: t + i * 0.1 });
          this._tone({ type: 'sine', f0: f * 2, dur: 0.4, vol: 0.05, time: t + i * 0.1 });
        });
        [440, 659.25, 880].forEach((f) => this._tone({ type: 'sine', f0: f, dur: 1.1, vol: 0.06, time: t + 0.55, attack: 0.05 }));
        break;
      }
      case 'open':
        this._tone({ type: 'sine', f0: 520, f1: 780, dur: 0.11, vol: 0.07, time: t });
        break;
      case 'close':
        this._tone({ type: 'sine', f0: 700, f1: 420, dur: 0.11, vol: 0.06, time: t });
        break;
      case 'select':
        this._tone({ type: 'triangle', f0: 880, dur: 0.06, vol: 0.06, time: t });
        break;
      case 'pet':
        this._tone({ type: 'sine', f0: 660, f1: 990, dur: 0.18, vol: 0.06, time: t });
        break;
      case 'moo':
        this._tone({ type: 'sawtooth', f0: 150, f1: 108, dur: 0.55, vol: 0.16, time: t, filter: 620 });
        this._tone({ type: 'sawtooth', f0: 138, f1: 96, dur: 0.6, vol: 0.13, time: t + 0.42, filter: 560 });
        break;
      case 'cluck':
        for (let i = 0; i < 4; i++) {
          const tt = t + i * 0.085;
          this._tone({ type: 'square', f0: rnd(560, 720), f1: rnd(820, 980), dur: 0.05, vol: 0.07, time: tt, filter: 2400 });
        }
        break;
      case 'bleat': {
        const o = this.ctx.createOscillator();
        const lfo = this.ctx.createOscillator();
        const lg = this.ctx.createGain();
        const g = this.ctx.createGain();
        const f = this.ctx.createBiquadFilter();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(430, t);
        o.frequency.linearRampToValueAtTime(390, t + 0.5);
        lfo.frequency.value = 9;
        lg.gain.value = 26;
        lfo.connect(lg);
        lg.connect(o.frequency);
        f.type = 'bandpass';
        f.frequency.value = 1100;
        f.Q.value = 1.6;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.16, t + 0.03);
        g.gain.setValueAtTime(0.16, t + 0.34);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
        o.connect(f);
        f.connect(g);
        g.connect(this.sfxBus);
        o.start(t);
        lfo.start(t);
        o.stop(t + 0.6);
        lfo.stop(t + 0.6);
        break;
      }
      case 'baa': {
        const o = this.ctx.createOscillator();
        const lfo = this.ctx.createOscillator();
        const lg = this.ctx.createGain();
        const g = this.ctx.createGain();
        const f = this.ctx.createBiquadFilter();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(270, t);
        o.frequency.linearRampToValueAtTime(310, t + 0.7);
        lfo.frequency.value = 6.5;
        lg.gain.value = 34;
        lfo.connect(lg);
        lg.connect(o.frequency);
        f.type = 'bandpass';
        f.frequency.value = 900;
        f.Q.value = 1.3;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.15, t + 0.05);
        g.gain.setValueAtTime(0.15, t + 0.4);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
        o.connect(f);
        f.connect(g);
        g.connect(this.sfxBus);
        o.start(t);
        lfo.start(t);
        o.stop(t + 0.8);
        lfo.stop(t + 0.8);
        break;
      }
      default:
        break;
    }
  }
}
