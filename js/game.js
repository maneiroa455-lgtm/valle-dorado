// Valle Dorado v3 — granja 3D multijugador en tercera persona. THREE.js + WebAudio + servidor en línea (ws.js).

import * as THREE from 'three';
import { AudioEngine } from './audio.js';
import { FarmApi } from './api.js';
import { Net } from './ws.js';
import { buildWorld, LAYOUT, LOT } from './world.js';
import { CONFIG } from './config.js';
import { buildFarmer, buildCrop, buildAnimal, disposeTree } from './actors.js';

// ------------------------------------------------------------------ ayudas

const $ = (sel) => document.querySelector(sel);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const params = new URLSearchParams(location.search);

function dampAngle(cur, target, dt, k) {
  const d = ((target - cur + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return cur + d * (1 - Math.exp(-dt * k));
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fmtTime(iso) {
  try {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

const DATA = await (await fetch('./data/game.json', { cache: 'no-cache' })).json();
const CFG = DATA.config;
const CROPS = Object.fromEntries(DATA.crops.map((c) => [c.id, c]));
const TREES = Object.fromEntries(DATA.trees.map((t) => [t.id, t]));
const ANIMALS = Object.fromEntries(DATA.animals.map((a) => [a.id, a]));

const PRODUCE = {};
for (const c of DATA.crops) PRODUCE[c.id] = { name: c.name, sell: c.sell, color: c.color };
for (const t of DATA.trees) PRODUCE[t.id] = { name: t.id === 'manzano' ? 'Manzanas' : 'Cerezas', sell: t.sell, color: t.color };
for (const a of DATA.animals) PRODUCE[a.product] = { name: a.productName, sell: a.sell, color: '#e7d3a8' };

const SEED_SLOTS = [
  ...DATA.crops.map((c) => ({ id: c.id, name: c.name, color: c.color })),
  ...DATA.trees.map((t) => ({ id: t.id, name: t.name, color: t.color })),
];

// ------------------------------------------------------------ almacenamiento

const LS_SETTINGS = 'vd.settings';
const LS_DEVICE = 'vd.device';
const LS_SAVE = 'vd.save';
const LS_SESSION = 'vd.session';
const LS_TOKEN = 'vd.token';
const LS_NAME = 'vd.name';
const LS_MUTED = 'vd.muted';

let settings = { music: 0.55, sfx: 0.8, muted: false, server: '', quality: 'auto' };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem(LS_SETTINGS) || '{}'));
} catch { /* nada */ }
if (params.get('server')) settings.server = params.get('server');
if (params.get('calidad')) settings.quality = params.get('calidad');

function serverBase() {
  // URL del servidor: la del menú si existe; si no, la de js/config.js. Nunca una dirección local.
  const custom = (settings.server || '').trim().replace(/\/$/, '');
  if (custom) return custom;
  return String(CONFIG.SERVER_URL || '').trim().replace(/\/$/, '');
}

function getToken() {
  try { return localStorage.getItem(LS_TOKEN) || ''; } catch { return ''; }
}

function setSessionToken(token, name) {
  try {
    if (token) localStorage.setItem(LS_TOKEN, token);
    else localStorage.removeItem(LS_TOKEN);
    if (name) localStorage.setItem(LS_NAME, name);
    localStorage.setItem(LS_SESSION, token ? '1' : '');
  } catch { /* nada */ }
}

function saveSettings() {
  try { localStorage.setItem(LS_SETTINGS, JSON.stringify(settings)); } catch { /* nada */ }
  audio.applySettings(settings);
}

function getDeviceId() {
  let id = localStorage.getItem(LS_DEVICE);
  if (!id) {
    id = `dev-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    try { localStorage.setItem(LS_DEVICE, id); } catch { /* nada */ }
  }
  return id;
}

function deviceLabel() {
  const m = /(Chrome|Firefox|Safari|Edg)\/([\d.]+)/.exec(navigator.userAgent);
  return m ? `${m[1]} ${m[2].split('.')[0]}` : 'Navegador';
}

function loadLocal() {
  try {
    return JSON.parse(localStorage.getItem(LS_SAVE) || 'null');
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ motor

const IS_TOUCH = window.matchMedia('(pointer: coarse)').matches;
const DT_MAX = clamp(Number(params.get('dtmax')) || 0.06, 0.02, 1);

// ---- calidad gráfica: Baja / Media / Alta ----
const QUALITY_PRESETS = {
  baja: { shadows: false, shadowSize: 512, pixelRatio: 0.85, antialias: false, pines: 90, tufts: 420, flowers: 120, rocks: 14, terrainSegs: 84, fpsCap: 30 },
  media: { shadows: true, shadowSize: 1024, pixelRatio: 1.25, antialias: true, pines: 170, tufts: 1100, flowers: 300, rocks: 26, terrainSegs: 110, fpsCap: 60 },
  alta: { shadows: true, shadowSize: 2048, pixelRatio: 2, antialias: true, pines: 300, tufts: 2200, flowers: 520, rocks: 40, terrainSegs: 130, fpsCap: 60 },
};
function resolveQualityName() {
  const q = String(settings.quality || 'auto').toLowerCase();
  if (QUALITY_PRESETS[q]) return q;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  if (navigator.connection && navigator.connection.saveData) return 'baja';
  if (IS_TOUCH && (cores <= 4 || mem <= 4)) return 'baja';
  if (IS_TOUCH || cores <= 4) return 'media';
  return 'alta';
}
const QUALITY_NAME = resolveQualityName();
const QUALITY = QUALITY_PRESETS[QUALITY_NAME];

const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: QUALITY.antialias, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY.pixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = QUALITY.shadows;
renderer.shadowMap.type = QUALITY.shadows ? THREE.PCFSoftShadowMap : THREE.BasicShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
function fovFor(w, h) {
  return w / h < 0.85 ? 64 : 52;
}
const camera = new THREE.PerspectiveCamera(fovFor(window.innerWidth, window.innerHeight), window.innerWidth / window.innerHeight, 0.1, 1200);

const world = buildWorld(scene, renderer, QUALITY);
const farmer = buildFarmer();
scene.add(farmer.group);

const audio = new AudioEngine();
const api = new FarmApi(serverBase());
let net = null;

// ------------------------------------------------------- mi granja (lote)

let myLot = 0;
let OWN = LAYOUT.lots[0];
let plotMeta = [];
let treeMeta = [];
const W = (lx, lz) => [OWN[0] + lx, OWN[1] + lz];

function setLot(lot) {
  myLot = ((Number(lot) || 0) % 4 + 4) % 4;
  OWN = LAYOUT.lots[myLot];
  const lotObj = world.lots[myLot];
  plotMeta = lotObj.plots.map((mesh, i) => ({ mesh, crop: null, key: '__', i }));
  treeMeta = lotObj.discs.map((disc, i) => ({ disc, crop: null, key: '__', i }));
}

const STALL_POINT = { x: 0, z: 0 };
const VILLAGE_STALL = LAYOUT.villageStallPoint;
const SPAWN = { x: 0, z: 0 };
function updateLotPoints() {
  [STALL_POINT.x, STALL_POINT.z] = W(LOT.stallPoint.x, LOT.stallPoint.z);
  [SPAWN.x, SPAWN.z] = W(LOT.spawn.x, LOT.spawn.z);
}

// insignias flotantes
function makeBadgeMat(text, bg = '#f2b441', fg = '#1c1405') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.font = 'bold 76px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
}
const badgeMatE = makeBadgeMat('E');
const badgeMatReady = makeBadgeMat('!', '#f7e2a8', '#3a2a08');
const focusSprite = new THREE.Sprite(badgeMatE);
focusSprite.visible = false;
scene.add(focusSprite);

// ------------------------------------------------------------ estado de juego

function freshState() {
  return {
    coins: CFG.startCoins,
    diamonds: CFG.startDiamonds,
    level: 1,
    xp: 0,
    time: CFG.startTime,
    day: 1,
    plots: Array.from({ length: 16 }, () => ({ kind: null, progress: 0, watered: false, ready: false })),
    trees: Array.from({ length: 6 }, () => ({ kind: null, progress: 0, mature: false, fruitProgress: 0, fruitReady: false })),
    animals: [],
    seeds: { trigo: 2 },
    saplings: {},
    produce: {},
    player: { x: LOT.spawn.x, z: LOT.spawn.z, yaw: Math.PI },
    seedSel: 'trigo',
    savedAt: 0,
  };
}

function normalizeState(partida, profile) {
  const s = freshState();
  if (partida && typeof partida === 'object') {
    const plots = Array.isArray(partida.plots) ? partida.plots.slice(0, 16) : [];
    s.plots = Array.from({ length: 16 }, (_, i) => {
      const p = plots[i] || {};
      return { kind: CROPS[p.kind] ? p.kind : null, progress: Math.max(0, +p.progress || 0), watered: !!p.watered, ready: !!p.ready };
    });
    const trees = Array.isArray(partida.trees) ? partida.trees.slice(0, 6) : [];
    s.trees = Array.from({ length: 6 }, (_, i) => {
      const t = trees[i] || {};
      return { kind: TREES[t.kind] ? t.kind : null, progress: Math.max(0, +t.progress || 0), mature: !!t.mature, fruitProgress: Math.max(0, +t.fruitProgress || 0), fruitReady: !!t.fruitReady };
    });
    s.animals = Array.isArray(partida.animals)
      ? partida.animals.filter((a) => ANIMALS[a?.kind]).slice(0, 60).map((a) => ({
          kind: a.kind,
          x: clamp(+a.x || -16, LOT.pen.x0 + 0.6, LOT.pen.x1 - 0.6),
          z: clamp(+a.z || 3, LOT.pen.z0 + 0.6, LOT.pen.z1 - 0.6),
          timer: Math.max(0, +a.timer || 0),
          ready: !!a.ready,
        }))
      : [];
    const seeds = partida.seeds && typeof partida.seeds === 'object' ? partida.seeds : {};
    s.seeds = {};
    for (const id of Object.keys(CROPS)) if (+seeds[id] > 0) s.seeds[id] = Math.floor(+seeds[id]);
    const sap = partida.saplings && typeof partida.saplings === 'object' ? partida.saplings : {};
    s.saplings = {};
    for (const id of Object.keys(TREES)) if (+sap[id] > 0) s.saplings[id] = Math.floor(+sap[id]);
    const prod = partida.produce && typeof partida.produce === 'object' ? partida.produce : {};
    s.produce = {};
    for (const id of Object.keys(PRODUCE)) if (+prod[id] > 0) s.produce[id] = Math.floor(+prod[id]);
    s.player = { x: clamp(+partida.player?.x || LOT.spawn.x, -80, 80), z: clamp(+partida.player?.z || LOT.spawn.z, -80, 80), yaw: +partida.player?.yaw || Math.PI };
    s.seedSel = CROPS[partida.seedSel] || TREES[partida.seedSel] ? partida.seedSel : 'trigo';
    s.time = clamp(+partida.time || CFG.startTime, 0, 0.999);
    s.day = Math.max(1, Math.floor(+partida.day || 1));
    s.level = Math.max(1, Math.floor(+partida.level || 1));
    s.xp = Math.max(0, +partida.xp || 0);
    s.savedAt = +partida.savedAt || 0;
  }
  if (profile) {
    if (typeof profile.Coins === 'number') s.coins = Math.max(0, profile.Coins);
    if (typeof profile.diamond === 'number') s.diamonds = Math.max(0, profile.diamond);
    if (typeof profile.Level === 'number') s.level = Math.max(1, profile.Level);
  }
  return s;
}

let S = freshState();
let mode = 'loading';
let profile = null;
let role = { creator: false, admin: false };
let dirty = false;
let shopOpen = false;
let shopTab = 'seeds';
let menuOpen = false;
let chatOpen = false;

const P = { x: 0, z: 0, y: 0, vy: 0, yaw: Math.PI, vx: 0, vz: 0, speed: 0, running: false, onGround: true };
const cameraRig = { yaw: 0, pitch: 0.34, dist: 9.6 };
const camTarget = new THREE.Vector3(P.x, 1.4, P.z);
const animals = [];
let focus = null;
let elapsed = 0;
let walkPhase = 0;
let stepCount = 0;
let accSave = 0;
let audioMode = '';
let lastClockStr = '';
let lastPrompt = '';
let posSendTimer = 0;
let farmSendTimer = 0;
let farmSentKey = '';

function markDirty() {
  dirty = true;
}

function snapshot() {
  return {
    time: S.time,
    day: S.day,
    level: S.level,
    xp: S.xp,
    plots: S.plots.map((p) => ({ ...p })),
    trees: S.trees.map((t) => ({ ...t })),
    animals: S.animals.map((a) => ({ ...a })),
    seeds: { ...S.seeds },
    saplings: { ...S.saplings },
    produce: { ...S.produce },
    player: { x: +(P.x - OWN[0]).toFixed(2), z: +(P.z - OWN[1]).toFixed(2), yaw: +P.yaw.toFixed(3) },
    seedSel: S.seedSel,
    savedAt: Date.now(),
  };
}

// ------------------------------------------------------------- visuales sync

function syncPlot(i) {
  const p = S.plots[i];
  const meta = plotMeta[i];
  if (!meta) return;
  const [cx, cz] = W(LOT.plots[i % 4], LOT.plots[Math.floor(i / 4)]);
  meta.mesh.material = p.kind && p.watered ? world.soilWetMat : world.soilDryMat;
  let key = '';
  let stage = 0;
  if (p.kind) {
    const def = CROPS[p.kind];
    stage = p.ready ? 2 : p.progress / def.grow < 0.42 ? 0 : 1;
    key = `${p.kind}:${stage}`;
  }
  if (key !== meta.key) {
    if (meta.crop) {
      scene.remove(meta.crop);
      disposeTree(meta.crop);
      meta.crop = null;
    }
    if (p.kind) {
      const g = buildCrop(p.kind, stage, CROPS[p.kind]);
      g.position.set(cx, 0.18, cz);
      g.userData.sway = (i * 1.7) % 6.28;
      scene.add(g);
      meta.crop = g;
    }
    meta.key = key;
  }
}

function syncTree(i) {
  const t = S.trees[i];
  const meta = treeMeta[i];
  if (!meta) return;
  const [cx, cz] = W(LOT.treeSpots[i][0], LOT.treeSpots[i][1]);
  let key = '';
  let stage = 0;
  let def = null;
  if (t.kind) {
    def = TREES[t.kind];
    if (!t.mature) {
      stage = t.progress / def.grow < 0.35 ? 0 : 1;
      key = `${t.kind}:${stage}`;
    } else {
      stage = 2;
      key = `${t.kind}:tree:${t.fruitReady ? 1 : 0}`;
    }
  }
  if (key !== meta.key) {
    if (meta.crop) {
      scene.remove(meta.crop);
      disposeTree(meta.crop);
      meta.crop = null;
    }
    if (t.kind && def) {
      const g = buildCrop(t.kind, stage, { ...def, fruiting: stage === 2 ? t.fruitReady : false });
      g.position.set(cx, 0.05, cz);
      g.userData.sway = (i * 2.1) % 6.28;
      scene.add(g);
      meta.crop = g;
    }
    meta.key = key;
  }
}

function animalSound(kind) {
  return { gallina: 'cluck', cabra: 'bleat', oveja: 'baa', vaca: 'moo' }[kind] || 'pet';
}

function clearAnimalModels() {
  for (const a of animals) {
    scene.remove(a.model.group);
    disposeTree(a.model.group);
    scene.remove(a.marker);
  }
  animals.length = 0;
}

function addAnimalRuntime(entry) {
  if (entry.tx === undefined) entry.tx = entry.x;
  if (entry.tz === undefined) entry.tz = entry.z;
  if (entry.yaw === undefined) entry.yaw = Math.random() * 6.28;
  const model = buildAnimal(entry.kind);
  model.group.position.set(OWN[0] + entry.x, 0, OWN[1] + entry.z);
  model.group.rotation.y = entry.yaw;
  scene.add(model.group);
  const marker = new THREE.Sprite(badgeMatReady);
  marker.visible = false;
  marker.scale.setScalar(0.55);
  scene.add(marker);
  animals.push({ entry, model, marker, phase: Math.random() * 6, wait: Math.random() * 2, seed: Math.random() * 6 });
}

function applyStateToWorld() {
  clearAnimalModels();
  for (let i = 0; i < 16; i++) {
    const m = plotMeta[i];
    if (m && m.crop) { scene.remove(m.crop); disposeTree(m.crop); m.crop = null; }
    if (m) m.key = '__';
    syncPlot(i);
  }
  for (let i = 0; i < 6; i++) {
    const m = treeMeta[i];
    if (m && m.crop) { scene.remove(m.crop); disposeTree(m.crop); m.crop = null; }
    if (m) m.key = '__';
    syncTree(i);
  }
  for (const e of S.animals) addAnimalRuntime(e);
  P.x = OWN[0] + S.player.x;
  P.z = OWN[1] + S.player.z;
  P.y = 0;
  P.vy = 0;
  P.vx = 0;
  P.vz = 0;
  P.onGround = true;
  P.yaw = S.player.yaw;
  P.speed = 0;
  farmer.group.position.set(P.x, 0, P.z);
  farmer.group.rotation.y = P.yaw;
  camTarget.set(P.x, 1.4, P.z);
  cameraRig.yaw = P.yaw + Math.PI;
  cameraRig.pitch = 0.34;
  cameraRig.dist = window.innerWidth / window.innerHeight < 0.85 ? 11.5 : 9.6;
}

function refreshFarmVisuals() {
  for (let i = 0; i < 16; i++) { const m = plotMeta[i]; if (m) m.key = '__'; syncPlot(i); }
  for (let i = 0; i < 6; i++) { const m = treeMeta[i]; if (m) m.key = '__'; syncTree(i); }
}

// ------------------------------------------------------------ avance offline

function advanceOffline(sec) {
  sec = Math.min(Math.max(0, sec), CFG.offlineCapSeconds);
  if (sec <= 0) return;
  const total = S.time + sec / CFG.daySeconds;
  S.day += Math.floor(total);
  S.time = total % 1;
  for (const p of S.plots) {
    if (p.kind && !p.ready) {
      p.progress += sec * (p.watered ? CFG.waterBoost : 1);
      if (p.progress >= CROPS[p.kind].grow) { p.progress = CROPS[p.kind].grow; p.ready = true; }
    }
  }
  for (const t of S.trees) {
    if (!t.kind) continue;
    const def = TREES[t.kind];
    if (!t.mature) {
      t.progress += sec;
      if (t.progress >= def.grow) { t.progress = def.grow; t.mature = true; t.fruitProgress = 0; }
    } else if (!t.fruitReady) {
      t.fruitProgress += sec;
      if (t.fruitProgress >= def.regrow) { t.fruitProgress = def.regrow; t.fruitReady = true; }
    }
  }
  for (const a of S.animals) {
    if (!a.ready) {
      a.timer += sec;
      if (a.timer >= ANIMALS[a.kind].every) { a.timer = ANIMALS[a.kind].every; a.ready = true; }
    }
  }
}

// -------------------------------------------------------------------- HUD

function toast(text, kind = 'info') {
  const wrap = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = text;
  wrap.append(el);
  while (wrap.children.length > 4) wrap.firstElementChild.remove();
  setTimeout(() => el.classList.add('out'), 2400);
  setTimeout(() => el.remove(), 2900);
}

let bannerTimer = 0;
function banner(text) {
  const el = $('#banner');
  el.textContent = text;
  el.classList.remove('hidden');
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.add('hidden'), 2400);
}

function xpNeeded(level) {
  return DATA.levels.xpBase + (level - 1) * DATA.levels.xpStep;
}

function addXp(n) {
  S.xp += n;
  while (S.xp >= xpNeeded(S.level)) {
    S.xp -= xpNeeded(S.level);
    S.level += 1;
    S.diamonds += DATA.levels.diamondPerLevel;
    S.coins += DATA.levels.coinsPerLevel;
    banner(`¡Nivel ${S.level}!`);
    toast(`¡Nivel ${S.level}! +1 diamante y +${DATA.levels.coinsPerLevel} monedas`, 'gold');
    audio.sfx('levelup');
    markDirty();
  }
}

function countOf(id) {
  return CROPS[id] ? S.seeds[id] || 0 : S.saplings[id] || 0;
}

function renderHotbar() {
  const el = $('#hotbar');
  el.innerHTML = SEED_SLOTS.map(
    (s, i) => `<button class="slot ${S.seedSel === s.id ? 'sel' : ''} ${countOf(s.id) > 0 ? '' : 'empty'}" data-seed="${s.id}" aria-pressed="${S.seedSel === s.id}" title="${escapeHtml(s.name)}">
      <span class="slot-num">${i + 1}</span>
      <span class="slot-swatch" style="background:${s.color}"></span>
      <span class="slot-name">${escapeHtml(s.name)}</span>
      <span class="slot-count">${countOf(s.id)}</span>
    </button>`
  ).join('');
}

function refreshHud() {
  $('#coins').textContent = S.coins;
  $('#diamonds').textContent = S.diamonds;
  $('#level').textContent = S.level;
  $('#xpfill').style.width = `${Math.min(100, (S.xp / xpNeeded(S.level)) * 100)}%`;
  renderHotbar();
  if (menuOpen) renderProfile();
}

function selectSeed(id) {
  if (S.seedSel === id) return;
  S.seedSel = id;
  audio.sfx('select');
  renderHotbar();
  markDirty();
}

function syncSoundUi() {
  const b = $('#btn-sound');
  b.classList.toggle('off', settings.muted);
  b.setAttribute('aria-pressed', String(settings.muted));
}

function syncQualityUi() {
  document.querySelectorAll('#quality-picker .q-opt').forEach((b) => b.classList.toggle('active', b.dataset.quality === QUALITY_NAME));
  const note = $('#quality-note');
  if (note) note.textContent = `Calidad actual: ${QUALITY_NAME.toUpperCase()} · ${QUALITY.fpsCap} FPS máx · sombras ${QUALITY.shadows ? 'sí' : 'no'} · menos detalle en Baja. Al cambiarla se recarga.`;
}

function syncSettingsUi() {
  $('#vol-music').value = Math.round(settings.music * 100);
  $('#vol-sfx').value = Math.round(settings.sfx * 100);
  $('#chk-mute').checked = settings.muted;
  $('#server-url').value = settings.server || '';
  $('#server-url').placeholder = CONFIG.SERVER_URL || 'https://mi-dominio.ngrok-free.dev';
  syncQualityUi();
  syncSoundUi();
}

// --------------------------------------------------------------- mercado

const coinTag = (n) => `<span class="coin-dot" aria-hidden="true"></span>${n}`;

function renderShop() {
  const tabs = [['seeds', 'Semillas'], ['trees', 'Árboles'], ['animals', 'Animales'], ['sell', 'Vender']];
  $('#shop-tabs').innerHTML = tabs
    .map(([id, label]) => `<button class="tab ${shopTab === id ? 'active' : ''}" data-tab="${id}">${label}</button>`)
    .join('');

  const body = $('#shop-body');
  const foot = $('#shop-foot');

  if (shopTab === 'seeds') {
    body.innerHTML = DATA.crops
      .map((c) => `<div class="row">
        <span class="swatch" style="--c:${c.color}"></span>
        <div class="row-main"><b>${escapeHtml(c.name)}</b><small>Crece en ${c.grow} s · rinde ${c.yield} · cada uno se vende a ${c.sell}</small></div>
        <span class="row-owned">Tienes ${S.seeds[c.id] || 0}</span>
        <button class="row-btn" data-buy="seed" data-id="${c.id}" ${S.coins < c.buy ? 'disabled' : ''}>${coinTag(c.buy)}</button>
      </div>`)
      .join('');
    foot.innerHTML = '<span>Las semillas se plantan en las 16 parcelas del campo. Riégalas con <b>E</b> para que crezcan más rápido.</span>';
  } else if (shopTab === 'trees') {
    body.innerHTML = DATA.trees
      .map((t) => `<div class="row">
        <span class="swatch" style="--c:${t.color}"></span>
        <div class="row-main"><b>${escapeHtml(t.name)}</b><small>Tarda ${t.grow} s en crecer · da ${t.yield} frutos cada ${t.regrow} s · cada fruto ${t.sell}</small></div>
        <span class="row-owned">Tienes ${S.saplings[t.id] || 0}</span>
        <button class="row-btn" data-buy="tree" data-id="${t.id}" ${S.coins < t.buy ? 'disabled' : ''}>${coinTag(t.buy)}</button>
      </div>`)
      .join('');
    foot.innerHTML = '<span>Los esquejes van a los 6 huecos del huerto, al este del camino. Elige el árbol en la barra (teclas 5 y 6).</span>';
  } else if (shopTab === 'animals') {
    const full = S.animals.length >= CFG.penLimit;
    body.innerHTML =
      DATA.animals
        .map((a) => {
          const count = S.animals.filter((x) => x.kind === a.id).length;
          return `<div class="row">
            <span class="swatch" style="--c:#d9b45c"></span>
            <div class="row-main"><b>${escapeHtml(a.name)}</b><small>${escapeHtml(a.productName)} cada ${a.every} s · se vende a ${a.sell}</small></div>
            <span class="row-owned">Tienes ${count}</span>
            <button class="row-btn" data-buy="animal" data-id="${a.id}" ${S.coins < a.buy || full ? 'disabled' : ''}>${coinTag(a.buy)}</button>
          </div>`;
        })
        .join('') +
      `<p class="empty-note">Corral: ${S.animals.length} de ${CFG.penLimit} animales. Acércate a cada uno y pulsa <kbd>E</kbd> para recoger lo que produce.</p>`;
    foot.innerHTML = '<span>Los animales viven en el corral, al oeste del campo.</span>';
  } else {
    const clean = Object.entries(S.produce).filter(([id, n]) => n > 0 && PRODUCE[id]);
    if (!clean.length) {
      body.innerHTML = '<p class="empty-note">Aún no tienes nada que vender.<br>Planta semillas, riégalas y vuelve con la cosecha.</p>';
      foot.innerHTML = '<span>Lo que cosechas aparece aquí para venderlo.</span>';
    } else {
      body.innerHTML = clean
        .map(([id, n]) => {
          const p = PRODUCE[id];
          return `<div class="row">
            <span class="swatch" style="--c:${p.color}"></span>
            <div class="row-main"><b>${escapeHtml(p.name)}</b><small>${n} × ${p.sell} monedas</small></div>
            <button class="row-btn" data-sell="${id}">Vender ${n * p.sell}</button>
          </div>`;
        })
        .join('');
      const total = clean.reduce((sum, [id, n]) => sum + PRODUCE[id].sell * n, 0);
      foot.innerHTML = `<span>Total en la cesta: <b>${total}</b> monedas</span><button class="primary" data-sell-all>Vender todo</button>`;
    }
  }
}

function buyItem(kind, id) {
  if (kind === 'seed') {
    const def = CROPS[id];
    if (!def) return;
    if (S.coins < def.buy) { audio.sfx('fail'); toast('No te llega el dinero', 'warn'); return; }
    S.coins -= def.buy;
    S.seeds[id] = (S.seeds[id] || 0) + 1;
    audio.sfx('buy');
    toast(`Semilla de ${def.name.toLowerCase()} en la bolsa (${S.seeds[id]})`, 'good');
  } else if (kind === 'tree') {
    const def = TREES[id];
    if (!def) return;
    if (S.coins < def.buy) { audio.sfx('fail'); toast('No te llega el dinero', 'warn'); return; }
    S.coins -= def.buy;
    S.saplings[id] = (S.saplings[id] || 0) + 1;
    audio.sfx('buy');
    toast(`Esqueje de ${def.name.toLowerCase()} en la bolsa (${S.saplings[id]})`, 'good');
  } else if (kind === 'animal') {
    const def = ANIMALS[id];
    if (!def) return;
    if (S.animals.length >= CFG.penLimit) { audio.sfx('fail'); toast('El corral está lleno', 'warn'); return; }
    if (S.coins < def.buy) { audio.sfx('fail'); toast('No te llega el dinero', 'warn'); return; }
    S.coins -= def.buy;
    const x = rnd(LOT.pen.x0 + 1.6, LOT.pen.x1 - 1.6);
    const z = rnd(LOT.pen.z0 + 1.6, LOT.pen.z1 - 1.6);
    const entry = { kind: id, x: +x.toFixed(2), z: +z.toFixed(2), tx: +x.toFixed(2), tz: +z.toFixed(2), yaw: 0, timer: 0, ready: false };
    S.animals.push(entry);
    addAnimalRuntime(entry);
    audio.sfx(animalSound(id));
    audio.sfx('buy');
    toast(`${def.name} ya vive en tu corral`, 'good');
  }
  markDirty();
  refreshHud();
  renderShop();
}

function sellOne(id) {
  const p = PRODUCE[id];
  const n = S.produce[id] || 0;
  if (!p || n <= 0) return;
  S.coins += p.sell * n;
  delete S.produce[id];
  audio.sfx('coin');
  toast(`+${p.sell * n} monedas`, 'gold');
  markDirty();
  refreshHud();
  renderShop();
}

function sellAll() {
  let total = 0;
  for (const [id, n] of Object.entries(S.produce)) {
    if (PRODUCE[id] && n > 0) total += PRODUCE[id].sell * n;
  }
  if (!total) return;
  S.coins += total;
  S.produce = {};
  audio.sfx('coin');
  toast(`+${total} monedas`, 'gold');
  markDirty();
  refreshHud();
  renderShop();
}

function openShop() {
  if (shopOpen) return;
  shopOpen = true;
  shopTab = 'seeds';
  $('#shop').classList.remove('hidden');
  audio.sfx('open');
  renderShop();
}

function closeShop() {
  if (!shopOpen) return;
  shopOpen = false;
  $('#shop').classList.add('hidden');
  audio.sfx('close');
  $('#prompt-text').textContent = '';
  lastPrompt = '';
}

// ------------------------------------------------------------------ menú

function renderProfile() {
  const p = profile || {};
  const rows = [
    ['Nombre', p.PlayerName || '—'],
    ['Gmail', p.AcountGmail || '—'],
    ['Contraseña', p.hasPassword ? 'guardada con sha256' : 'sin contraseña'],
    ['Monedas', String(S.coins)],
    ['Diamantes', String(S.diamonds)],
    ['Granja (lote)', `${myLot + 1} de ${LAYOUT.lots.length}`],
    ['Creador', p.VerificationCreator ? 'verificado' : 'no', p.VerificationCreator ? 'ok' : ''],
    ['Admin', p.VerificationAdmin ? 'verificado' : 'no', p.VerificationAdmin ? 'ok' : ''],
    ['TimesTamp', p.TimesTamp === false ? 'apagado' : 'activo'],
    ['BanTemp', p.BanTemp ? `hasta ${p.BanTemp}` : 'sin baneo'],
    ['Calidad', QUALITY_NAME],
    ['Cuenta', p.PlayerName ? 'con contraseña' : '—'],
    ['Estado', p.StatusPlayer || '—'],
    ['Dispositivo', `${p.Dispositivo || '—'} · ${p.modelo || '—'}`],
    ['ID de dispositivo', (p['ID-Dispositive'] || '—').toString().slice(0, 18)],
    ['IP wifi', p['IP-wifi'] || '—'],
    ['Anti-cheat', p.AntiCheat ? 'activo' : 'apagado', p.AntiCheat ? 'ok' : 'no'],
    ['Sesión guard', p.SesionGuard ? 'activo' : 'apagado', p.SesionGuard ? 'ok' : 'no'],
    ['En línea', `${onlineCount} jugador${onlineCount === 1 ? '' : 'es'}`],
  ];
  $('#profile-list').innerHTML = rows
    .map(([k, v, cls]) => `<div><dt>${escapeHtml(k)}</dt><dd class="${cls || ''}">${escapeHtml(String(v))}</dd></div>`)
    .join('');
}

function openMenu() {
  if (menuOpen) return;
  menuOpen = true;
  $('#menu').classList.remove('hidden');
  syncSettingsUi();
  renderProfile();
  audio.sfx('open');
}

function closeMenu() {
  if (!menuOpen) return;
  menuOpen = false;
  $('#menu').classList.add('hidden');
  audio.sfx('close');
}

function showBanned(prof) {
  mode = 'banned';
  const bt = prof?.BanTemp ? ` hasta el ${prof.BanTemp}` : '';
  const el = $('#banned-text');
  if (el) el.textContent = `Esta cuenta está bloqueada${bt}. Podrás volver a entrar cuando termine el baneo.`;
  $('#loading').classList.add('hidden');
  $('#welcome').classList.add('hidden');
  $('#hud').classList.add('hidden');
  $('#banned').classList.remove('hidden');
}

// -------------------------------------------------------------- bienvenida

let welcomeMode = 'register';

function openWelcome(kind, prof) {
  welcomeMode = kind;
  mode = 'welcome';
  $('#loading').classList.add('hidden');
  $('#hud').classList.add('hidden');
  $('#welcome').classList.remove('hidden');
  const title = $('#welcome-title');
  const lede = $('#welcome-lede');
  const submit = $('#w-submit');
  const show = (sel, v) => { $(sel).style.display = v ? '' : 'none'; };
  const opts = document.querySelectorAll('#welcome-form .opt');
  $('#w-error').classList.add('hidden');

  if (kind === 'login') {
    title.textContent = 'Hola de nuevo, granjero';
    lede.innerHTML = 'Entra con tu nombre y tu contraseña. Tu cuenta y tu granja están guardadas en el servidor del valle.';
    show('#label-name', true);
    show('#label-mail', false);
    show('#label-pass', true);
    opts.forEach((o) => (o.style.display = 'none'));
    $('#w-name').placeholder = 'Tu nombre de jugador';
    $('#w-pass').placeholder = 'Tu contraseña';
    $('#w-pass').required = true;
    $('#w-name').value = prof?.PlayerName || '';
    $('#w-mail').value = '';
    $('#w-pass').value = '';
    $('#w-switch').textContent = '¿Eres nuevo? Crea tu cuenta';
    submit.textContent = 'Iniciar sesión';
  } else {
    title.textContent = '¿Cómo te llamas, granjero?';
    lede.innerHTML = 'Crea tu cuenta: una cuenta por jugador. Tu granja se guarda en el servidor del valle y puedes entrar desde cualquier dispositivo con tu nombre y contraseña.';
    show('#label-name', true);
    show('#label-mail', true);
    show('#label-pass', true);
    opts.forEach((o) => (o.style.display = ''));
    $('#w-name').placeholder = 'Lucía';
    $('#w-pass').placeholder = 'Elige una contraseña (mín. 4)';
    $('#w-pass').required = true;
    $('#w-pass').value = '';
    $('#w-switch').textContent = '¿Ya tienes cuenta? Inicia sesión';
    submit.textContent = 'Crear cuenta y entrar';
  }
}

$('#w-switch').addEventListener('click', () => {
  let remembered = ($('#w-name').value || '').trim();
  if (!remembered) { try { remembered = localStorage.getItem(LS_NAME) || ''; } catch { /* nada */ } }
  openWelcome(welcomeMode === 'login' ? 'register' : 'login', { PlayerName: remembered });
});

function saveLocal() {
  try {
    localStorage.setItem(LS_SAVE, JSON.stringify({ profile, coins: S.coins, diamonds: S.diamonds, level: S.level, partida: snapshot() }));
  } catch { /* nada */ }
}

async function saveNow() {
  if (mode !== 'play') return;
  dirty = false;
  saveLocal();
  if (!api.token || !api.online) {
    $('#net-state').classList.remove('hidden');
    return;
  }
  const payload = { token: api.token, coins: S.coins, diamond: S.diamonds, level: S.level, partida: snapshot() };
  let res = await api.save(payload);
  if (res.ok) {
    api.profile = res.profile;
    profile = res.profile;
    $('#net-state').classList.add('hidden');
    return;
  }
  if (res.offline) {
    $('#net-state').classList.remove('hidden');
    return;
  }
  if (res.status === 401 || res.needLogin) {
    // sesión caducada: vuelve a la pantalla de cuenta (el guardado local se conserva)
    api.token = null;
    setSessionToken('', profile?.PlayerName || '');
    if (net) { try { net.stop(); } catch { /* nada */ } net = null; }
    serverReachable = false;
    setNetStatus('off');
    dirty = true;
    toast('Sesión caducada: vuelve a entrar en tu cuenta', 'warn');
    openWelcome('login', profile || {});
    return;
  }
  if (res.banned) {
    showBanned(res.profile || profile);
    return;
  }
  if (res.status === 422) {
    if (res.profile) {
      profile = res.profile;
      S.coins = profile.Coins;
      S.diamonds = profile.diamond;
      refreshHud();
    }
    toast(res.error || 'El servidor corrigió tus monedas', 'warn');
    return;
  }
  dirty = true;
}

function enterGame(partida, prof) {
  profile = prof;
  setLot(prof?.Lot ?? 0);
  updateLotPoints();
  S = normalizeState(partida, prof);
  if (S.savedAt) advanceOffline((Date.now() - S.savedAt) / 1000);
  applyStateToWorld();
  mode = 'play';
  $('#loading').classList.add('hidden');
  $('#welcome').classList.add('hidden');
  $('#hud').classList.remove('hidden');
  if (IS_TOUCH) $('#touch-ui').classList.remove('hidden');
  if (api.online && api.token) $('#net-state').classList.add('hidden');
  lastClockStr = '';
  lastPrompt = '';
  accSave = 0;
  dirty = false;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  refreshHud();
  applyRole(prof?.VerificationCreator, prof?.VerificationAdmin, false);
  audio.start().then(() => audio.applySettings(settings));
  setTimeout(() => { if (mode === 'play') toast('Acércate a las parcelas y pulsa E para plantar', 'info'); }, 1100);
  startNet();
  refreshPlayersIfOpen();
}

// ------------------------------------------------------------- foco/interacción

function describeFocus(f) {
  if (f.type === 'plot') {
    const p = S.plots[f.index];
    const { cx, cz } = f;
    if (!p.kind) {
      const def = CROPS[S.seedSel];
      if (!def) return { text: 'Elige una semilla en la barra (1–4)', can: false, hint: 'Elige una semilla en la barra (teclas 1 a 4)' };
      if ((S.seeds[def.id] || 0) > 0) return { text: `Plantar ${def.name.toLowerCase()}`, can: true, marker: [cx, 1.7, cz] };
      return { text: `Sin semillas de ${def.name.toLowerCase()}`, can: false, hint: `No te quedan semillas de ${def.name}. Cómpralas en el mercado.`, marker: [cx, 1.7, cz] };
    }
    const def = CROPS[p.kind];
    if (p.ready) return { text: `Cosechar ${def.name.toLowerCase()}`, can: true, marker: [cx, 1.95, cz] };
    if (!p.watered) return { text: `Regar ${def.name.toLowerCase()}`, can: true, marker: [cx, 1.7, cz] };
    return { text: `${def.name} creciendo… ${Math.floor((p.progress / def.grow) * 100)} %`, can: false, marker: [cx, 1.7, cz] };
  }
  if (f.type === 'tree') {
    const t = S.trees[f.index];
    const [cx, cz] = W(LOT.treeSpots[f.index][0], LOT.treeSpots[f.index][1]);
    if (!t.kind) {
      const def = TREES[S.seedSel];
      if (!def) return { text: 'Elige un árbol en la barra (5–6)', can: false, hint: 'Elige un manzano o un cerezo en la barra (teclas 5 y 6)' };
      if ((S.saplings[def.id] || 0) > 0) return { text: `Plantar ${def.name.toLowerCase()}`, can: true, marker: [cx, 1.6, cz] };
      return { text: `Sin esquejes de ${def.name.toLowerCase()}`, can: false, hint: `Compra un esqueje de ${def.name} en el mercado.`, marker: [cx, 1.6, cz] };
    }
    const def = TREES[t.kind];
    if (t.fruitReady) return { text: t.kind === 'manzano' ? 'Recoger manzanas' : 'Recoger cerezas', can: true, marker: [cx, 3.3, cz] };
    if (!t.mature) return { text: `${def.name} creciendo… ${Math.floor((t.progress / def.grow) * 100)} %`, can: false, marker: [cx, 2.0, cz] };
    return { text: `${def.name} dando fruto… ${Math.floor((t.fruitProgress / def.regrow) * 100)} %`, can: false, marker: [cx, 2.6, cz] };
  }
  if (f.type === 'stall') {
    return { text: 'Abrir el mercado', can: true, marker: [f.cx, 3.15, f.cz] };
  }
  if (f.type === 'animal') {
    const e = f.ref.entry;
    const def = ANIMALS[e.kind];
    const wy = { vaca: 2.35, cabra: 1.95, oveja: 2.05, gallina: 1.55 }[e.kind] || 2.1;
    const wx = OWN[0] + e.x;
    const wz = OWN[1] + e.z;
    if (e.ready) return { text: `Recoger ${def.productName.toLowerCase()}`, can: true, marker: [wx, wy, wz] };
    return { text: `${def.name}: ${def.productName.toLowerCase()} en ${Math.max(1, Math.ceil(def.every - e.timer))} s`, can: false, marker: [wx, wy, wz] };
  }
  return { text: '', can: false };
}

function computeFocus() {
  let best = null;
  const consider = (f) => {
    if (!best || f.dist < best.dist) best = f;
  };
  for (let i = 0; i < 16; i++) {
    const [cx, cz] = W(LOT.plots[i % 4], LOT.plots[Math.floor(i / 4)]);
    const d = Math.hypot(P.x - cx, P.z - cz);
    if (d < 2.35) consider({ type: 'plot', index: i, dist: d, cx, cz });
  }
  for (let i = 0; i < 6; i++) {
    const [cx, cz] = W(LOT.treeSpots[i][0], LOT.treeSpots[i][1]);
    const d = Math.hypot(P.x - cx, P.z - cz);
    if (d < 2.3) consider({ type: 'tree', index: i, dist: d, cx, cz });
  }
  for (const sp of [STALL_POINT, VILLAGE_STALL]) {
    const d = Math.hypot(P.x - sp.x, P.z - sp.z);
    if (d < (sp === VILLAGE_STALL ? 4.6 : 3.1)) consider({ type: 'stall', dist: d, cx: sp.x, cz: sp.z });
  }
  for (const a of animals) {
    const d = Math.hypot(P.x - (OWN[0] + a.entry.x), P.z - (OWN[1] + a.entry.z));
    if (d < 2.4) consider({ type: 'animal', ref: a, dist: d });
  }
  if (!best) return null;
  best.desc = describeFocus(best);
  return best;
}

function updateFocusUi() {
  const f = focus;
  const prompt = $('#prompt');
  if (!f) {
    if (lastPrompt !== '') {
      lastPrompt = '';
      prompt.classList.add('hidden');
      focusSprite.visible = false;
    }
    return;
  }
  const d = f.desc;
  const key = (f.type || '') + '|' + (f.index ?? f.ref?.entry?.kind ?? '') + '|' + d.text + '|' + d.can;
  if (key !== lastPrompt) {
    lastPrompt = key;
    prompt.classList.remove('hidden');
    prompt.classList.toggle('no-key', !d.can);
    $('#prompt-text').textContent = d.text;
  }
  if (d.can && d.marker) {
    focusSprite.visible = true;
    focusSprite.position.set(d.marker[0], d.marker[1] + Math.sin(elapsed * 4) * 0.07, d.marker[2]);
    focusSprite.scale.setScalar(0.62 + Math.sin(elapsed * 5) * 0.045);
  } else {
    focusSprite.visible = false;
  }
}

function plotAction(i) {
  const p = S.plots[i];
  if (!p.kind) {
    const sel = S.seedSel;
    const def = CROPS[sel];
    if (!def) { audio.sfx('fail'); toast('Elige una semilla en la barra (1–4)', 'warn'); return; }
    if ((S.seeds[sel] || 0) <= 0) { audio.sfx('fail'); toast(`No tienes semillas de ${def.name}`, 'warn'); return; }
    S.seeds[sel] -= 1;
    p.kind = sel;
    p.progress = 0;
    p.watered = false;
    p.ready = false;
    audio.sfx('plant');
    toast(`Plantado ${def.name.toLowerCase()}`, 'good');
    syncPlot(i);
    markDirty();
    refreshHud();
    return;
  }
  const def = CROPS[p.kind];
  if (p.ready) {
    S.produce[p.kind] = (S.produce[p.kind] || 0) + def.yield;
    p.kind = null;
    p.progress = 0;
    p.watered = false;
    p.ready = false;
    audio.sfx('harvest');
    const golden = Math.random() < CFG.goldenChance;
    if (golden) {
      S.diamonds += 1;
      audio.sfx('diamond');
    }
    toast(`+${def.yield} ${def.name}${golden ? ' · ¡cosecha dorada! +1 diamante' : ''}`, golden ? 'gold' : 'good');
    addXp(def.xp);
    syncPlot(i);
    markDirty();
    refreshHud();
    return;
  }
  if (!p.watered) {
    p.watered = true;
    audio.sfx('water');
    toast(`Regada: crece un ${Math.round((CFG.waterBoost - 1) * 100)} % más rápido`, 'good');
    syncPlot(i);
    markDirty();
  }
}

function treeAction(i) {
  const t = S.trees[i];
  if (!t.kind) {
    const sel = S.seedSel;
    const def = TREES[sel];
    if (!def) { audio.sfx('fail'); toast('Elige un árbol en la barra (teclas 5 y 6)', 'warn'); return; }
    if ((S.saplings[sel] || 0) <= 0) { audio.sfx('fail'); toast(`No tienes esquejes de ${def.name}`, 'warn'); return; }
    S.saplings[sel] -= 1;
    t.kind = sel;
    t.progress = 0;
    t.mature = false;
    t.fruitProgress = 0;
    t.fruitReady = false;
    audio.sfx('plant');
    toast(`Plantado un ${def.name.toLowerCase()}`, 'good');
    syncTree(i);
    markDirty();
    refreshHud();
    return;
  }
  const def = TREES[t.kind];
  if (t.fruitReady) {
    S.produce[t.kind] = (S.produce[t.kind] || 0) + def.yield;
    t.fruitReady = false;
    t.fruitProgress = 0;
    audio.sfx('harvest');
    toast(`+${def.yield} ${t.kind === 'manzano' ? 'manzanas' : 'cerezas'}`, 'good');
    addXp(def.xp);
    syncTree(i);
    markDirty();
    refreshHud();
  }
}

function animalAction(ref) {
  const a = ref;
  const e = a.entry;
  const def = ANIMALS[e.kind];
  if (e.ready) {
    S.produce[def.product] = (S.produce[def.product] || 0) + 1;
    e.ready = false;
    e.timer = 0;
    audio.sfx(animalSound(e.kind));
    toast(`+1 ${def.productName}`, 'good');
    addXp(def.xp);
    markDirty();
    refreshHud();
  } else {
    audio.sfx(animalSound(e.kind));
    audio.sfx('pet');
    toast(`${def.name} contenta · ${def.productName.toLowerCase()} en ${Math.max(1, Math.ceil(def.every - e.timer))} s`);
  }
}

function doInteract() {
  if (mode !== 'play' || shopOpen || menuOpen || !focus) return;
  const d = focus.desc;
  if (!d.can) {
    if (d.hint) { audio.sfx('fail'); toast(d.hint, 'warn'); }
    return;
  }
  if (focus.type === 'plot') plotAction(focus.index);
  else if (focus.type === 'tree') treeAction(focus.index);
  else if (focus.type === 'stall') openShop();
  else if (focus.type === 'animal') animalAction(focus.ref);
}

// ---------------------------------------------------------------- jugador

const keys = new Set();
const joy = { active: false, id: null, x: 0, y: 0, mag: 0, cx: 0, cy: 0 };
let dragId = null;
let lastX = 0;
let lastY = 0;

function paused() {
  return mode !== 'play' || shopOpen || menuOpen;
}

function tryJump() {
  if (paused() || !P.onGround) return;
  P.vy = 8.6;
  P.onGround = false;
  audio.sfx('jump');
}

function resolveCollisions(nx, nz) {
  const r = 0.45;
  for (const c of world.colliders) {
    if (c.type === 'rect') {
      const dx = nx - c.x;
      const dz = nz - c.z;
      const ox = c.hw + r - Math.abs(dx);
      const oz = c.hd + r - Math.abs(dz);
      if (ox > 0 && oz > 0) {
        if (ox < oz) nx += dx >= 0 ? ox : -ox;
        else nz += dz >= 0 ? oz : -oz;
      }
    } else {
      const dx = nx - c.x;
      const dz = nz - c.z;
      const d = Math.hypot(dx, dz);
      const min = c.r + r;
      if (d < min && d > 0.0001) {
        nx = c.x + (dx / d) * min;
        nz = c.z + (dz / d) * min;
      }
    }
  }
  const rr = Math.hypot(nx, nz);
  if (rr > LAYOUT.radius) {
    nx *= LAYOUT.radius / rr;
    nz *= LAYOUT.radius / rr;
  }
  return [nx, nz];
}

function updatePlayer(dt) {
  let ix = 0;
  let iz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iz += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iz -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (joy.active) {
    ix += joy.x;
    iz += -joy.y;
  }
  const len = Math.hypot(ix, iz);
  if (len > 1) {
    ix /= len;
    iz /= len;
  }
  const running = keys.has('ShiftLeft') || keys.has('ShiftRight') || (joy.active && joy.mag > 0.92);
  const maxSpeed = running ? 7.3 : 4.4;
  const cs = Math.cos(cameraRig.yaw);
  const sn = Math.sin(cameraRig.yaw);
  const dx = -sn * iz + cs * ix;
  const dz = -cs * iz - sn * ix;
  const k = 1 - Math.exp(-dt * 11);
  P.vx += (dx * maxSpeed - P.vx) * k;
  P.vz += (dz * maxSpeed - P.vz) * k;

  let nx = P.x + P.vx * dt;
  let nz = P.z + P.vz * dt;
  [nx, nz] = resolveCollisions(nx, nz);
  P.x = nx;
  P.z = nz;

  if (!P.onGround) {
    P.vy -= 24 * dt;
    P.y += P.vy * dt;
    if (P.y <= 0) {
      P.y = 0;
      P.vy = 0;
      P.onGround = true;
      audio.sfx('land');
    }
  }

  P.speed = Math.hypot(P.vx, P.vz);
  if (P.speed > 0.35) P.yaw = dampAngle(P.yaw, Math.atan2(P.vx, P.vz), dt, 11);
  P.running = running;
  farmer.group.position.set(P.x, P.y, P.z);
  farmer.group.rotation.y = P.yaw;
}

function animateFarmer(dt) {
  const f = farmer.parts;
  const sp = P.speed;
  const moving = sp > 0.4 && P.onGround && !paused();
  if (moving) walkPhase += dt * sp * 1.7;
  const k = moving ? Math.min(1, sp / 4) : 0;
  const s = Math.sin(walkPhase);
  if (!P.onGround) {
    f.legL.rotation.x = -0.45;
    f.legR.rotation.x = 0.35;
    f.armL.rotation.x = -1.0;
    f.armR.rotation.x = -0.9;
  } else {
    f.legL.rotation.x = s * 0.78 * k;
    f.legR.rotation.x = -s * 0.78 * k;
    f.armL.rotation.x = -s * 0.6 * k;
    f.armR.rotation.x = s * 0.6 * k;
  }
  f.armL.rotation.z = 0.08;
  f.armR.rotation.z = -0.08;
  f.body.position.y = 0.9 + Math.abs(Math.cos(walkPhase)) * 0.05 * k + Math.sin(elapsed * 1.8) * 0.012;
  f.body.rotation.x = P.running && moving ? 0.1 : 0.02;
  f.head.rotation.x = Math.sin(elapsed * 1.3) * 0.025;
  if (moving) {
    const step = Math.floor(walkPhase / Math.PI);
    if (step !== stepCount) {
      stepCount = step;
      audio.sfx('step');
    }
  }
}

function updateCamera(dt) {
  const a = 1 - Math.exp(-dt * 10);
  camTarget.x += (P.x - camTarget.x) * a;
  camTarget.z += (P.z - camTarget.z) * a;
  camTarget.y += (P.y + 1.45 - camTarget.y) * a;
  const cp = Math.cos(cameraRig.pitch);
  const sp = Math.sin(cameraRig.pitch);
  const cx = camTarget.x + Math.sin(cameraRig.yaw) * cp * cameraRig.dist;
  const cz = camTarget.z + Math.cos(cameraRig.yaw) * cp * cameraRig.dist;
  const cy = Math.max(0.85, camTarget.y + sp * cameraRig.dist);
  camera.position.set(cx, cy, cz);
  camera.lookAt(camTarget.x, camTarget.y + 0.15, camTarget.z);
}

// -------------------------------------------------------------- crecimiento

function updateTime(dt) {
  S.time += dt / CFG.daySeconds;
  if (S.time >= 1) {
    S.time -= 1;
    S.day += 1;
    toast(`Amanece el día ${S.day}`, 'info');
    markDirty();
  }
  const totalMin = Math.floor(S.time * 24 * 60);
  const hh = String(Math.floor(totalMin / 60)).padStart(2, '0');
  const mm = String(totalMin % 60).padStart(2, '0');
  const str = `Día ${S.day}|${hh}:${mm}`;
  if (str !== lastClockStr) {
    lastClockStr = str;
    const [d, t] = str.split('|');
    $('#clock-day').textContent = d;
    $('#clock-time').textContent = t;
  }
  const night = S.time < 0.25 || S.time > 0.79;
  const m = night ? 'night' : 'day';
  if (m !== audioMode) {
    audioMode = m;
    audio.setMode(m);
  }
}

function updateGrowth(dt) {
  for (let i = 0; i < 16; i++) {
    const p = S.plots[i];
    if (p.kind && !p.ready) {
      p.progress += dt * (p.watered ? CFG.waterBoost : 1);
      const def = CROPS[p.kind];
      if (p.progress >= def.grow) {
        p.progress = def.grow;
        p.ready = true;
        markDirty();
      }
    }
    syncPlot(i);
  }
  for (let i = 0; i < 6; i++) {
    const t = S.trees[i];
    if (t.kind) {
      const def = TREES[t.kind];
      if (!t.mature) {
        t.progress += dt;
        if (t.progress >= def.grow) {
          t.progress = def.grow;
          t.mature = true;
          t.fruitProgress = 0;
          markDirty();
        }
      } else if (!t.fruitReady) {
        t.fruitProgress += dt;
        if (t.fruitProgress >= def.regrow) {
          t.fruitProgress = def.regrow;
          t.fruitReady = true;
          markDirty();
        }
      }
    }
    syncTree(i);
  }
}

const offsets = [0, Math.PI];

function updateAnimals(dt) {
  for (const a of animals) {
    const e = a.entry;
    const def = ANIMALS[e.kind];
    if (!e.ready) {
      e.timer += dt;
      if (e.timer >= def.every) {
        e.timer = def.every;
        e.ready = true;
        markDirty();
      }
    }
    let walking = false;
    if (a.wait > 0) {
      a.wait -= dt;
    } else {
      const d = Math.hypot(e.tx - e.x, e.tz - e.z);
      if (d < 0.28) {
        a.wait = 1.5 + Math.random() * 4.5;
        e.tx = rnd(LOT.pen.x0 + 0.9, LOT.pen.x1 - 0.9);
        e.tz = rnd(LOT.pen.z0 + 0.9, LOT.pen.z1 - 0.9);
      } else {
        const sp = 0.9;
        const vx = ((e.tx - e.x) / d) * sp;
        const vz = ((e.tz - e.z) / d) * sp;
        e.x += vx * dt;
        e.z += vz * dt;
        e.yaw = dampAngle(e.yaw || 0, Math.atan2(vx, vz), dt, 5);
        walking = true;
      }
    }
    const wx = OWN[0] + e.x;
    const wz = OWN[1] + e.z;
    a.model.group.position.set(wx, 0, wz);
    a.model.group.rotation.y = e.yaw || 0;
    a.phase += dt * (walking ? 8 : 1.5);
    const sw = walking ? 0.55 : 0.04;
    const legs = a.model.parts.legs;
    for (let li = 0; li < legs.length; li++) {
      const off = li >= 2 ? Math.PI : 0;
      legs[li].rotation.x = Math.sin(a.phase + offsets[li % 2] + off) * sw;
    }
    if (e.kind === 'gallina') {
      a.model.group.position.y = walking ? Math.abs(Math.sin(a.phase * 0.9)) * 0.07 : 0;
    }
    if (a.model.parts.head) {
      a.model.parts.head.rotation.x = Math.sin(elapsed * 0.9 + a.seed) * 0.06;
    }
    a.marker.visible = e.ready;
    if (e.ready) {
      const my = { vaca: 2.35, cabra: 1.95, oveja: 2.05, gallina: 1.55 }[e.kind] || 2.1;
      a.marker.position.set(wx, my + 0.35 + Math.sin(elapsed * 3 + a.seed) * 0.07, wz);
      a.marker.scale.setScalar(0.5 + Math.sin(elapsed * 5 + a.seed) * 0.05);
    }
    if (Math.random() < dt * 0.028) audio.sfx(animalSound(e.kind));
  }
}

function animateSwaps() {
  for (const m of plotMeta) {
    if (m.crop) m.crop.rotation.z = Math.sin(elapsed * 1.6 + m.crop.userData.sway) * 0.04;
  }
  for (const m of treeMeta) {
    if (m.crop) m.crop.rotation.z = Math.sin(elapsed * 1.1 + m.crop.userData.sway) * 0.018;
  }
}

// ================================================================ MULTIJUGADOR

let myNetId = '';
let onlineCount = 1;
const remotes = new Map();

const FARMER_COLORS = [
  { shirt: '#3f7fc4', denim: '#2d3e5f', straw: '#e8b954' },
  { shirt: '#8a5cc7', denim: '#3f3a63', straw: '#d9a441' },
  { shirt: '#2f9e77', denim: '#2f4e46', straw: '#e8c76a' },
  { shirt: '#d98b2b', denim: '#4a3a2a', straw: '#f0d38a' },
  { shirt: '#c94f8f', denim: '#4f2d45', straw: '#e8b954' },
  { shirt: '#49936a', denim: '#33473a', straw: '#d9c089' },
];

function colorFor(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return FARMER_COLORS[h % FARMER_COLORS.length];
}

function tagTexture(name, level, speaking, roleName) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  const bg = speaking ? 'rgba(242,180,65,0.95)' : roleName === 'creator' ? 'rgba(74,54,12,0.86)' : roleName === 'admin' ? 'rgba(44,32,74,0.86)' : 'rgba(18,15,22,0.74)';
  ctx.fillStyle = bg;
  const text = `${name}${level ? ' · ' + level : ''}`;
  const w = Math.min(470, 70 + text.length * 26);
  roundRect(ctx, (512 - w) / 2, 22, w, 84, 42);
  ctx.fill();
  ctx.fillStyle = speaking ? '#1c1405' : '#f6eddc';
  ctx.font = 'bold 42px Manrope, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 67, 440);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRemote(info) {
  const model = buildFarmer(colorFor(info.id));
  const gx = info.x ?? 0;
  const gz = info.z ?? 0;
  model.group.position.set(gx, 0, gz);
  scene.add(model.group);
  const tagMat = new THREE.SpriteMaterial({ map: tagTexture(info.name || 'Jugador', info.level || 1, false, info.creator ? 'creator' : info.admin ? 'admin' : ''), transparent: true, depthWrite: false });
  const tag = new THREE.Sprite(tagMat);
  tag.scale.set(3.3, 0.82, 1);
  tag.position.set(gx, 2.8, gz);
  scene.add(tag);
  const r = {
    id: info.id,
    info: { ...info },
    model,
    tag,
    tagKey: '',
    x: gx, z: gz, tx: gx, tz: gz, yaw: info.yaw ?? 0, tyaw: info.yaw ?? 0, sp: info.sp ?? 0,
    phase: Math.random() * 6,
    speaking: false,
    lot: info.lot ?? 0,
    farmKey: '',
    farmVis: [],
  };
  remotes.set(info.id, r);
  updateTag(r);
  if (info.farm) applyRemoteFarm(r, info.farm);
  return r;
}

function updateTag(r) {
  const key = `${r.info.name}|${r.info.level}|${r.speaking ? 1 : 0}|${r.info.creator ? 'c' : r.info.admin ? 'a' : ''}`;
  if (key === r.tagKey) return;
  r.tagKey = key;
  const old = r.tag.material.map;
  r.tag.material.map = tagTexture(r.info.name || 'Jugador', r.info.level || 1, r.speaking, r.info.creator ? 'creator' : r.info.admin ? 'admin' : '');
  r.tag.material.needsUpdate = true;
  if (old) old.dispose();
}

function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.model.group);
  disposeTree(r.model.group);
  scene.remove(r.tag);
  if (r.tag.material.map) r.tag.material.map.dispose();
  r.tag.material.dispose();
  clearRemoteFarm(r);
  const p = voice.pcs.get(id);
  if (p) { try { p.pc.close(); } catch { /* nada */ } voice.pcs.delete(id); }
  remotes.delete(id);
  refreshOnlineCount();
  refreshPlayersIfOpen();
}

function upsertRemote(info) {
  if (!info || !info.id || info.id === myNetId) return;
  const r = remotes.get(info.id);
  if (r) {
    Object.assign(r.info, info);
    if (info.x !== undefined) { r.tx = info.x; r.tz = info.z; r.tyaw = info.yaw ?? r.tyaw; r.sp = info.sp ?? 0; }
    if (info.farm) applyRemoteFarm(r, info.farm);
    const newLot = info.lot ?? r.lot;
    if (newLot !== r.lot) { r.lot = newLot; r.farmKey = ''; clearRemoteFarm(r); if (info.farm) applyRemoteFarm(r, info.farm); }
  } else {
    makeRemote(info);
  }
  refreshOnlineCount();
  refreshPlayersIfOpen();
}

function refreshOnlineCount() {
  onlineCount = 1 + remotes.size;
  if (netMode === 'online') setNetPill('ok', `En línea · ${onlineCount} jugador${onlineCount === 1 ? '' : 'es'}`);
  if (menuOpen) renderProfile();
}

// ---- granjas de otros jugadores

function clearRemoteFarm(r) {
  for (const o of r.farmVis) {
    scene.remove(o);
    disposeTree(o);
  }
  r.farmVis = [];
  r.farmKey = '';
}

function applyRemoteFarm(r, farm) {
  if (!farm || typeof farm !== 'object') return;
  let key = '';
  try { key = JSON.stringify(farm); } catch { return; }
  if (key === r.farmKey) return;
  r.farmKey = key;
  for (const o of r.farmVis) { scene.remove(o); disposeTree(o); }
  r.farmVis = [];
  const [ox, oz] = LAYOUT.lots[(r.lot ?? 0) % 4];

  (farm.p || []).forEach((s, i) => {
    if (!s || typeof s !== 'string') return;
    const [kind, st] = s.split(':');
    if (!CROPS[kind]) return;
    const stage = clamp(parseInt(st, 10) || 0, 0, 2);
    const g = buildCrop(kind, stage, CROPS[kind]);
    g.position.set(ox + LOT.plots[i % 4], 0.18, oz + LOT.plots[Math.floor(i / 4)]);
    scene.add(g);
    r.farmVis.push(g);
  });
  (farm.t || []).forEach((s, i) => {
    if (!s || typeof s !== 'string') return;
    const [kind, stStr] = s.split(':');
    if (!TREES[kind]) return;
    const st = parseInt(stStr, 10) || 0;
    const stage = st >= 2 ? 2 : st === 1 ? 1 : 0;
    const g = buildCrop(kind, stage, { ...TREES[kind], fruiting: st === 3 });
    g.position.set(ox + LOT.treeSpots[i][0], 0.05, oz + LOT.treeSpots[i][1]);
    scene.add(g);
    r.farmVis.push(g);
  });
  (farm.a || []).forEach((a) => {
    if (!Array.isArray(a) || !ANIMALS[a[0]]) return;
    const m = buildAnimal(a[0]);
    m.group.position.set(ox + (+a[1] || 0), 0, oz + (+a[2] || 0));
    m.group.rotation.y = (a[1] * 2.3 + a[2]) % 6.28;
    scene.add(m.group);
    r.farmVis.push(m.group);
  });
}

function compactFarm() {
  const p = S.plots.map((pl) => {
    if (!pl.kind) return '';
    if (pl.ready) return `${pl.kind}:2`;
    return `${pl.kind}:${pl.progress / CROPS[pl.kind].grow < 0.42 ? 0 : 1}`;
  });
  const t = S.trees.map((tr) => {
    if (!tr.kind) return '';
    if (!tr.mature) return `${tr.kind}:${tr.progress / TREES[tr.kind].grow < 0.35 ? 0 : 1}`;
    return `${tr.kind}:${tr.fruitReady ? 3 : 2}`;
  });
  const a = S.animals.slice(0, 30).map((e) => [e.kind, +e.x.toFixed(1), +e.z.toFixed(1)]);
  return { p, t, a };
}

function updateRemotes(dt) {
  const k = 1 - Math.exp(-dt * 9);
  for (const r of remotes.values()) {
    r.x += (r.tx - r.x) * k;
    r.z += (r.tz - r.z) * k;
    const dy = ((r.tyaw - r.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    r.yaw += dy * (1 - Math.exp(-dt * 9));
    r.model.group.position.set(r.x, 0, r.z);
    r.model.group.rotation.y = r.yaw;
    const moving = r.sp > 0.4;
    r.phase += dt * (moving ? 8 : 1.5);
    const sw = moving ? 0.7 : 0.05;
    const p = r.model.parts;
    p.legL.rotation.x = Math.sin(r.phase) * sw;
    p.legR.rotation.x = -Math.sin(r.phase) * sw;
    p.armL.rotation.x = -Math.sin(r.phase) * 0.6 * sw;
    p.armR.rotation.x = Math.sin(r.phase) * 0.6 * sw;
    p.body.position.y = 0.9 + Math.abs(Math.cos(r.phase)) * 0.05 * (moving ? 1 : 0.2) + Math.sin(elapsed * 1.8 + r.phase) * 0.012;
    r.tag.position.set(r.x, 2.8, r.z);
    updateTag(r);
  }
}

// ---- red

let netMode = 'off';

function setNetPill(cls, text) {
  const el = $('#net-pill');
  el.className = `net-pill ${cls}`;
  $('#net-text').textContent = text;
}

function setNetStatus(st) {
  if (st === 'online') {
    netMode = 'online';
    setNetPill('ok', `En línea · ${onlineCount} jugador${onlineCount === 1 ? '' : 'es'}`);
  } else if (st === 'connecting') {
    netMode = 'connecting';
    setNetPill('warn', 'Conectando al valle…');
  } else if (st === 'reconnecting') {
    netMode = 'connecting';
    setNetPill('warn', 'Reconectando…');
  } else if (st === 'banned') {
    netMode = 'off';
    setNetPill('off', 'Cuenta bloqueada');
  } else {
    netMode = 'off';
    setNetPill('off', IS_TOUCH ? 'Sin conexión · local' : 'Sin conexión · jugando en local');
  }
}

function startNet() {
  if (net) { try { net.stop(); } catch { /* nada */ } }
  for (const id of [...remotes.keys()]) removeRemote(id);
  if (!api.token || !api.online || !serverReachable) {
    setNetStatus('off');
    return;
  }
  net = new Net({ base: serverBase(), onEvent: onNetEvent, onStatus: setNetStatus });
  net.start({ token: api.token, deviceId: getDeviceId(), x: P.x, z: P.z });
}

function onNetEvent(msg) {
  if (!msg || !msg.t) return;
  switch (msg.t) {
    case 'welcome': {
      myNetId = msg.you.id;
      onlineCount = 1;
      if (msg.you.lot !== undefined && msg.you.lot !== null && msg.you.lot !== myLot) {
        // el servidor manda: si cambió el lote, nos recolocamos
        profile = profile || {};
        profile.Lot = msg.you.lot;
      }
      for (const p of msg.players || []) upsertRemote(p);
      if (Array.isArray(msg.chat)) for (const c of msg.chat) addChatLine(c);
      applyRole(msg.you.creator, msg.you.admin, true);
      refreshOnlineCount();
      break;
    }
    case 'join': {
      if (msg.player && msg.player.id !== myNetId) {
        upsertRemote(msg.player);
        addChatLine({ sys: true, text: `${msg.player.name} entró al valle` });
      }
      break;
    }
    case 'leave': {
      const r = remotes.get(msg.id);
      if (r) {
        addChatLine({ sys: true, text: `${r.info.name} salió del valle` });
        removeRemote(msg.id);
      }
      break;
    }
    case 'pos': {
      const r = remotes.get(msg.id);
      if (r) {
        r.tx = msg.x;
        r.tz = msg.z;
        r.tyaw = msg.yaw;
        r.sp = msg.sp;
      }
      break;
    }
    case 'chat':
      addChatLine(msg);
      break;
    case 'sys':
      addChatLine({ sys: true, text: msg.text, kind: msg.kind });
      if (msg.kind === 'announce') toast(msg.text, 'gold');
      break;
    case 'voice': {
      const r = remotes.get(msg.id);
      if (r) {
        r.speaking = !!msg.on && !isMutedName(r.info.name);
        if (msg.on && voice.enabled && !isMutedName(r.info.name) && String(myNetId) < String(msg.id)) peerOffer(msg.id);
      }
      break;
    }
    case 'farm':
      if (remotes.has(msg.id)) applyRemoteFarm(remotes.get(msg.id), msg.farm);
      break;
    case 'rtc':
      handleRtc(msg);
      break;
    case 'role':
      applyRole(msg.creator, msg.admin, false);
      if (msg.lot !== undefined && msg.lot !== null && msg.lot !== myLot) {
        myLot = msg.lot;
      }
      break;
    case 'kicked':
      addChatLine({ sys: true, text: msg.text || 'Te expulsaron del valle.' });
      toast(msg.text || 'Te expulsaron del valle', 'warn');
      if (net) { try { net.stop(); } catch { /* nada */ } net = null; }
      setNetStatus('off');
      for (const id of [...remotes.keys()]) removeRemote(id);
      break;
    default:
      break;
  }
}

// ---- chat

function addChatLine(m) {
  if (!m.sys && isMutedName(m.name)) return;   // jugador silenciado en este dispositivo
  const log = $('#chat-log');
  const el = document.createElement('div');
  let cls = 'chat-line';
  if (m.sys) cls += ' sys';
  if (m.kind === 'announce') cls += ' announce';
  if (!m.sys && m.id && m.id === myNetId) cls += ' own';
  el.className = cls;
  if (m.sys) {
    el.textContent = m.text;
  } else {
    const badge = m.role === 'creator' ? '<span class="adm creator">CREADOR</span>' : m.role === 'admin' ? '<span class="adm admin">ADMIN</span>' : '';
    const showTime = !profile || profile.TimesTamp !== false;
    const time = showTime && m.ts ? `<span class="t">${fmtTime(m.ts)}</span>` : '';
    el.innerHTML = `${badge}<b>${escapeHtml(m.name || '')}</b> ${escapeHtml(m.text || '')}${time}`;
  }
  log.append(el);
  while (log.children.length > 7) log.firstElementChild.remove();
}

function openChat() {
  if (mode !== 'play' || shopOpen || menuOpen) return;
  chatOpen = true;
  $('#chat-form').classList.remove('hidden');
  const input = $('#chat-input');
  input.focus();
  keys.clear();
}

function closeChat() {
  chatOpen = false;
  $('#chat-form').classList.add('hidden');
  $('#chat-input').blur();
}

function toggleChat() {
  if (chatOpen) closeChat();
  else openChat();
}

$('#chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#chat-input');
  const text = input.value.trim();
  input.value = '';
  if (!text) return;
  if (net && netMode === 'online') {
    net.send({ t: 'chat', text });
  } else {
    addChatLine({ sys: true, text: 'Sin conexión: el chat solo funciona en línea.' });
  }
  input.focus();
});

$('#btn-chat').addEventListener('click', toggleChat);

// ---- voz (WebRTC)

const voice = { enabled: false, stream: null, pcs: new Map(), talking: false };

async function toggleVoice() {
  if (voice.enabled) {
    disableVoice();
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast('Este navegador no permite micrófono', 'warn');
    return;
  }
  try {
    voice.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    toast('No se pudo abrir el micrófono (permiso denegado)', 'warn');
    return;
  }
  voice.stream.getAudioTracks().forEach((t) => (t.enabled = false));
  voice.enabled = true;
  $('#btn-voice').classList.add('on');
  $('#btn-voice').setAttribute('aria-pressed', 'true');
  if (IS_TOUCH) $('#btn-talk').classList.remove('hidden');
  toast('Voz activada: mantén V (o «Hablar») para transmitir', 'good');
  if (netMode === 'online') {
    for (const id of remotes.keys()) {
      if (String(myNetId) < String(id)) peerOffer(id);
    }
  }
}

function disableVoice() {
  setTalking(false);
  voice.enabled = false;
  for (const [, p] of voice.pcs) {
    try { p.pc.close(); } catch { /* nada */ }
    if (p.audio) { try { p.audio.pause(); p.audio.srcObject = null; } catch { /* nada */ } }
  }
  voice.pcs.clear();
  if (voice.stream) {
    voice.stream.getTracks().forEach((t) => t.stop());
    voice.stream = null;
  }
  const b = $('#btn-voice');
  b.classList.remove('on', 'talking');
  b.setAttribute('aria-pressed', 'false');
  $('#btn-talk').classList.add('hidden');
  toast('Voz desactivada');
}

function setTalking(on) {
  if (!voice.enabled) return;
  if (!!on === voice.talking) return;
  voice.talking = !!on;
  if (voice.stream) voice.stream.getAudioTracks().forEach((t) => (t.enabled = !!on));
  if (net && netMode === 'online') net.send({ t: 'voice', on: !!on });
  $('#btn-voice').classList.toggle('talking', !!on);
  $('#btn-talk').classList.toggle('talking', !!on);
}

function peerFor(id, initiator) {
  let p = voice.pcs.get(id);
  if (p) return p;
  const pc = new RTCPeerConnection({ iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] });
  p = { pc, audio: null, initiator };
  voice.pcs.set(id, p);
  if (voice.stream) voice.stream.getTracks().forEach((t) => pc.addTrack(t, voice.stream));
  pc.onicecandidate = (ev) => {
    if (ev.candidate && net && netMode === 'online') net.send({ t: 'rtc', to: id, data: { cand: ev.candidate } });
  };
  pc.ontrack = (ev) => {
    try {
      const a = new Audio();
      a.autoplay = true;
      const rr = remotes.get(id);
      a.muted = rr ? isMutedName(rr.info.name) : false;
      a.srcObject = ev.streams[0];
      a.play().catch(() => { /* el navegador pedirá un toque */ });
      p.audio = a;
    } catch { /* nada */ }
  };
  return p;
}

async function peerOffer(id) {
  try {
    const p = peerFor(id, true);
    const offer = await p.pc.createOffer();
    await p.pc.setLocalDescription(offer);
    net.send({ t: 'rtc', to: id, data: { sdp: p.pc.localDescription } });
  } catch { /* nada */ }
}

async function handleRtc(msg) {
  const from = msg.from;
  const d = msg.data || {};
  if (!from) return;
  try {
    if (d.sdp) {
      let p = voice.pcs.get(from);
      if (!p) p = peerFor(from, false);
      if (d.sdp.type === 'offer') {
        await p.pc.setRemoteDescription(d.sdp);
        const ans = await p.pc.createAnswer();
        await p.pc.setLocalDescription(ans);
        if (net && netMode === 'online') net.send({ t: 'rtc', to: from, data: { sdp: p.pc.localDescription } });
      } else {
        await p.pc.setRemoteDescription(d.sdp);
      }
    } else if (d.cand) {
      const p = voice.pcs.get(from);
      if (p) await p.pc.addIceCandidate(d.cand).catch(() => {});
    }
  } catch { /* nada */ }
}

$('#btn-voice').addEventListener('click', toggleVoice);
const talkBtn = $('#btn-talk');
talkBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); setTalking(true); });
talkBtn.addEventListener('pointerup', (e) => { e.preventDefault(); setTalking(false); });
talkBtn.addEventListener('pointercancel', () => setTalking(false));
talkBtn.addEventListener('pointerleave', () => setTalking(false));

// ================================================================ JUGADORES: silenciar y reportar

const mutedNames = new Set();
try {
  const arr = JSON.parse(localStorage.getItem(LS_MUTED) || '[]');
  if (Array.isArray(arr)) arr.forEach((n) => mutedNames.add(String(n).trim().toLowerCase()));
} catch { /* nada */ }

function saveMuted() {
  try { localStorage.setItem(LS_MUTED, JSON.stringify([...mutedNames])); } catch { /* nada */ }
}

function isMutedName(name) {
  return mutedNames.has(String(name || '').trim().toLowerCase());
}

function applyVoiceMutes() {
  for (const [id, p] of voice.pcs) {
    const r = remotes.get(id);
    if (p.audio) p.audio.muted = r ? isMutedName(r.info.name) : false;
  }
}

function setMutedName(name, on) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return;
  if (on) mutedNames.add(key); else mutedNames.delete(key);
  saveMuted();
  for (const r of remotes.values()) {
    if (String(r.info.name).trim().toLowerCase() === key) r.speaking = r.speaking && !on;
  }
  applyVoiceMutes();
  renderPlayers();
  renderPlayersBody();
}

let playersOpen = false;

function playersListHtml() {
  const rows = [];
  rows.push(`<div class="player-row self"><span class="p-name">${escapeHtml(profile?.PlayerName || 'Tú')}<small>tú · cuenta con contraseña</small></span></div>`);
  for (const r of remotes.values()) {
    const muted = isMutedName(r.info.name);
    const role = r.info.creator ? '<span class="adm creator">CREADOR</span>' : r.info.admin ? '<span class="adm admin">ADMIN</span>' : '';
    rows.push(`<div class="player-row ${muted ? 'muted' : ''}">
      <span class="p-name">${escapeHtml(r.info.name)} ${role}<small>${r.speaking ? 'hablando · ' : ''}granja ${(r.lot ?? 0) + 1} · nivel ${r.info.level || 1}</small></span>
      <button class="fp-btn" data-mute="${escapeHtml(r.info.name)}">${muted ? 'Quitar silencio' : 'Silenciar'}</button>
      <button class="fp-btn warn" data-report="${escapeHtml(r.id)}">Reportar</button>
    </div>`);
  }
  if (!remotes.size) rows.push('<p class="fp-note">No hay otros jugadores en línea ahora mismo.</p>');
  rows.push('<p class="fp-note">Silenciar oculta su chat y su voz solo en tu dispositivo. Reportar avisa a los administradores.</p>');
  return rows.join('');
}

function renderPlayersBody() {
  const body = $('#players-body');
  if (body && playersOpen) body.innerHTML = playersListHtml();
}

function renderPlayers() {
  renderPlayersBody();
}

function refreshPlayersIfOpen() {
  if (playersOpen) renderPlayersBody();
  if (mode === 'play' && playersOpen) renderPlayersBody();
}

$('#btn-players').addEventListener('click', () => {
  playersOpen = !playersOpen;
  $('#players-panel').classList.toggle('hidden', !playersOpen);
  $('#btn-players').classList.toggle('on', playersOpen);
  if (playersOpen) renderPlayersBody();
});
$('#btn-players-close').addEventListener('click', () => {
  playersOpen = false;
  $('#players-panel').classList.add('hidden');
  $('#btn-players').classList.remove('on');
});

$('#players-body').addEventListener('click', (e) => {
  const m = e.target.closest('[data-mute]');
  if (m) {
    const name = m.dataset.mute;
    const nowOn = !isMutedName(name);
    setMutedName(name, nowOn);
    toast(nowOn ? `${name} silenciado en tu dispositivo` : `${name} ya no está silenciado`, 'info');
    return;
  }
  const rp = e.target.closest('[data-report]');
  if (rp) openReport(rp.dataset.report);
});

// ---- reportar jugador ----
const REPORT_REASONS = [
  ['ofensivo', 'Lenguaje ofensivo'],
  ['spam', 'Spam o publicidad'],
  ['acoso', 'Acoso'],
  ['otro', 'Otro motivo'],
];
let reportTarget = null;

function openReport(id) {
  const r = remotes.get(id);
  if (!r) return;
  if (!net || netMode !== 'online') { toast('Reportar solo funciona con el servidor en línea', 'warn'); return; }
  reportTarget = id;
  $('#report-name').textContent = `¿Por qué quieres reportar a ${r.info.name}?`;
  $('#report-reasons').innerHTML = REPORT_REASONS.map(([k, l]) => `<button type="button" data-reason="${k}">${l}</button>`).join('');
  $('#report-modal').classList.remove('hidden');
}

$('#report-reasons').addEventListener('click', (e) => {
  const b = e.target.closest('[data-reason]');
  if (!b || !reportTarget) return;
  if (net && netMode === 'online') net.send({ t: 'report', id: reportTarget, reason: b.dataset.reason });
  $('#report-modal').classList.add('hidden');
  reportTarget = null;
});
$('#report-close').addEventListener('click', () => { $('#report-modal').classList.add('hidden'); reportTarget = null; });
$('#report-modal').addEventListener('pointerdown', (e) => {
  if (e.target === $('#report-modal')) { $('#report-modal').classList.add('hidden'); reportTarget = null; }
});

// ================================================================ PANELES

const cd = {};
const ADMIN_CD = { coins: 60, water: 120, speed: 300, time: 120, tp: 30, announce: 300, mute: 60, kick: 30, ban: 60 };
function cdLeft(key) {
  const left = (cd[key] || 0) + (ADMIN_CD[key] || 0) * 1000 - Date.now();
  return Math.max(0, Math.ceil(left / 1000));
}

function onlineOptions(selected) {
  return [...remotes.values()]
    .map((r) => `<option value="${escapeHtml(r.id)}" ${selected === r.id ? 'selected' : ''}>${escapeHtml(r.info.name)}${r.info.creator ? ' (creador)' : r.info.admin ? ' (admin)' : ''}</option>`)
    .join('');
}

let creatorCodesCache = null;
let creatorReportsCache = null;

function codePrizeLabel(c) {
  const parts = [];
  if (c.coins) parts.push(`+${c.coins} monedas`);
  if (c.diamonds) parts.push(`+${c.diamonds} diamantes`);
  for (const [k, v] of Object.entries(c.seeds || {})) parts.push(`+${v} semillas de ${k}`);
  for (const [k, v] of Object.entries(c.saplings || {})) parts.push(`+${v} esquejes de ${k}`);
  return parts.join(', ') || 'sin premio';
}

function codesHtml(codes) {
  if (!codes || !codes.length) return '<p class="fp-note">Todavía no hay códigos. Crea el primero arriba.</p>';
  return codes.map((c) => `<div class="code-row">
      <div class="c-top">
        <span class="c-code">${escapeHtml(c.code)}</span>
        <button class="fp-btn" data-c="code-toggle" data-code="${escapeHtml(c.code)}" data-active="${c.active ? '1' : '0'}">${c.active ? 'Desactivar' : 'Activar'}</button>
        <button class="fp-btn warn" data-c="code-delete" data-code="${escapeHtml(c.code)}">Borrar</button>
      </div>
      <small>${escapeHtml(codePrizeLabel(c))} · usos ${c.uses || 0}${c.maxUses ? '/' + c.maxUses : ' (ilimitado)'}${c.expires ? ' · vence ' + String(c.expires).slice(0, 10) : ''}${c.active ? '' : ' · inactivo'}</small>
    </div>`).join('');
}

function renderCreatorReports() {
  const el = $('#creator-reports');
  if (!el) return;
  const items = creatorReportsCache || [];
  if (!items.length) { el.innerHTML = '<p class="fp-note">Sin reportes.</p>'; return; }
  el.innerHTML = items.slice(0, 12).map((r) => `<div class="report-item ${r.status === 'resolved' ? 'resolved' : ''}">
      <span><b>${escapeHtml(r.from)}</b> → <b>${escapeHtml(r.target)}</b> · ${escapeHtml(r.reason)} · ${escapeHtml(String(r.at || '').slice(11, 16))} UTC</span>
      ${r.status === 'resolved' ? '<small>resuelto</small>' : `<button class="fp-btn" data-c="report-resolve" data-rid="${escapeHtml(r.id)}">Resolver</button>`}
    </div>`).join('');
}

async function populateCreatorData(force) {
  if (!document.querySelector('#creator-codes')) return;
  if (!api.online || !api.token) {
    const el = $('#creator-codes');
    if (el) el.innerHTML = '<p class="fp-note">Los códigos se gestionan con el servidor en línea.</p>';
    const rep = $('#creator-reports');
    if (rep) rep.innerHTML = '<p class="fp-note">Los reportes llegan con el servidor en línea.</p>';
    return;
  }
  if (force || !creatorCodesCache) {
    const res = await api.manageCodes('list');
    if (res.ok) creatorCodesCache = res.codes || [];
  }
  const el = $('#creator-codes');
  if (el) el.innerHTML = codesHtml(creatorCodesCache);
  const rep = await api.reports('list');
  if (rep.ok) creatorReportsCache = rep.reports || [];
  renderCreatorReports();
}

function renderCreatorBody() {
  const opts = onlineOptions() || '<option value="">— nadie más en línea —</option>';
  $('#creator-body').innerHTML = `
    <div class="fp-group"><h4>Recursos · usos infinitos</h4>
      <div class="fp-grid">
        <button class="fp-btn gold" data-c="coins">Monedas al máximo<small>9 999 999</small></button>
        <button class="fp-btn gold" data-c="diamonds">Diamantes al máximo<small>99 999</small></button>
        <button class="fp-btn" data-c="seeds">Semillas ×99<small>todas</small></button>
        <button class="fp-btn" data-c="saplings">Esquejes ×99<small>manzano y cerezo</small></button>
        <button class="fp-btn" data-c="ready">Cosecha lista<small>todo maduro</small></button>
        <button class="fp-btn" data-c="water">Regar todo<small>parcelas y árboles</small></button>
        <button class="fp-btn" data-c="lvl1">Subir nivel<small>+1 nivel</small></button>
        <button class="fp-btn" data-c="lvl99">Nivel 99<small>al instante</small></button>
      </div>
    </div>
    <div class="fp-group"><h4>Hora del valle</h4>
      <div class="fp-grid">
        <button class="fp-btn" data-c="time-0">Amanecer</button>
        <button class="fp-btn" data-c="time-1">Mediodía</button>
        <button class="fp-btn" data-c="time-2">Atardecer</button>
        <button class="fp-btn" data-c="time-3">Noche</button>
      </div>
    </div>
    <div class="fp-group"><h4>Teletransporte</h4>
      <div class="fp-grid">
        <button class="fp-btn" data-c="tp-farm">Mi granja</button>
        <button class="fp-btn" data-c="tp-plaza">Plaza</button>
        <button class="fp-btn" data-c="tp-market">Mercado</button>
        <button class="fp-btn" data-c="tp-lake">Lago</button>
      </div>
    </div>
    <div class="fp-group"><h4>Animales del corral</h4>
      <div class="fp-grid">
        <button class="fp-btn" data-c="animal-vaca">Vaca</button>
        <button class="fp-btn" data-c="animal-gallina">Gallina</button>
        <button class="fp-btn" data-c="animal-cabra">Cabra</button>
        <button class="fp-btn" data-c="animal-oveja">Oveja</button>
      </div>
      <button class="fp-btn warn" data-c="clear-animals">Vaciar el corral</button>
    </div>
    <div class="fp-group"><h4>Anuncio global</h4>
      <div class="fp-row"><input class="fp-input" id="creator-announce" maxlength="160" placeholder="Mensaje para todos"><button class="fp-btn gold" data-c="announce">Enviar</button></div>
    </div>
    <div class="fp-group"><h4>Moderación</h4>
      <select class="fp-select" id="creator-target">${opts}</select>
      <div class="fp-grid">
        <button class="fp-btn" data-c="kick">Expulsar</button>
        <button class="fp-btn warn" data-c="ban10">Ban 10 min</button>
        <button class="fp-btn warn" data-c="banperm">Ban permanente</button>
      </div>
      <p class="fp-note">Creador: sin límites ni esperas. Todo funciona al instante y las monedas no las revisa el anti-cheat.</p>
    </div>
    <div class="fp-group"><h4>Códigos de premio</h4>
      <div class="fp-row"><input class="fp-input" id="creator-code" maxlength="24" placeholder="CÓDIGO (ej. VERANO26)" autocomplete="off"></div>
      <div class="fp-row">
        <input class="fp-input" id="creator-code-coins" type="number" min="0" placeholder="Monedas">
        <input class="fp-input" id="creator-code-diamonds" type="number" min="0" placeholder="Diamantes">
      </div>
      <div class="fp-row">
        <input class="fp-input" id="creator-code-uses" type="number" min="0" placeholder="Usos máx (0 = ilimitado)">
        <input class="fp-input" id="creator-code-exp" type="date" title="Vence (opcional)">
      </div>
      <button class="fp-btn gold" data-c="code-create">Crear código</button>
      <div id="creator-codes" class="fp-list">Cargando códigos…</div>
      <p class="fp-note">Se guardan en <code>database/codes.json</code>. El servidor valida premio, vencimiento, máximo de usos, 1 canje por cuenta y límite de intentos.</p>
    </div>
    <div class="fp-group"><h4>Reportes</h4>
      <button class="fp-btn" data-c="reports-refresh">Actualizar reportes</button>
      <div id="creator-reports" class="fp-list">Cargando reportes…</div>
    </div>`;
  populateCreatorData(false);
}

const ADMIN_BUTTONS = [
  { act: 'coins', label: '+250 monedas', sub: '1 cada 60 s', key: 'coins' },
  { act: 'water', label: 'Regar todo', sub: '1 cada 2 min', key: 'water' },
  { act: 'speed', label: 'Acelerar cosecha', sub: 'mitad de espera · 1 cada 5 min', key: 'speed' },
  { act: 'tp', label: 'Ir al mercado', sub: '1 cada 30 s', key: 'tp' },
  { act: 'time-day', label: 'Día', sub: '1 cada 2 min', key: 'time' },
  { act: 'time-night', label: 'Noche', sub: '1 cada 2 min', key: 'time' },
  { act: 'announce', label: 'Enviar', sub: '1 cada 5 min', key: 'announce' },
  { act: 'mute', label: 'Silenciar 5 min', sub: '1 cada 60 s', key: 'mute' },
  { act: 'kick', label: 'Expulsar', sub: '1 cada 30 s', key: 'kick' },
  { act: 'ban10', label: 'Ban 10 min', sub: '1 cada 60 s', key: 'ban' },
  { act: 'ban30', label: 'Ban 30 min', sub: '1 cada 60 s', key: 'ban' },
];
const ADMIN_META = Object.fromEntries(ADMIN_BUTTONS.map((b) => [b.act, b]));

function adminBtnHtml(act, extra = '') {
  const b = ADMIN_META[act];
  if (!b) return '';
  const left = cdLeft(b.key);
  return `<button class="fp-btn ${extra}" data-a="${act}" ${left > 0 ? 'disabled' : ''}>${b.label}<small>${left > 0 ? `espera ${left} s` : b.sub}</small></button>`;
}

function refreshAdminCooldowns() {
  const body = $('#admin-body');
  if (!body) return;
  for (const b of ADMIN_BUTTONS) {
    const btn = body.querySelector(`[data-a="${b.act}"]`);
    if (!btn) continue;
    const left = cdLeft(b.key);
    btn.disabled = left > 0;
    const small = btn.querySelector('small');
    if (small) small.textContent = left > 0 ? `espera ${left} s` : b.sub;
  }
}

function renderAdminBody() {
  const opts = onlineOptions() || '<option value="">— nadie más en línea —</option>';
  $('#admin-body').innerHTML = `
    <div class="fp-group"><h4>Ayudas · con límites</h4>
      <div class="fp-grid">
        ${adminBtnHtml('coins')}
        ${adminBtnHtml('water')}
        ${adminBtnHtml('speed')}
        ${adminBtnHtml('tp')}
      </div>
    </div>
    <div class="fp-group"><h4>Hora del valle</h4>
      <div class="fp-grid">
        ${adminBtnHtml('time-day')}
        ${adminBtnHtml('time-night')}
      </div>
    </div>
    <div class="fp-group"><h4>Anuncio</h4>
      <div class="fp-row"><input class="fp-input" id="admin-announce" maxlength="160" placeholder="Mensaje breve">${adminBtnHtml('announce', 'gold')}</div>
    </div>
    <div class="fp-group"><h4>Moderación</h4>
      <select class="fp-select" id="admin-target">${opts}</select>
      <div class="fp-grid">
        ${adminBtnHtml('mute')}
        ${adminBtnHtml('kick')}
        ${adminBtnHtml('ban10')}
        ${adminBtnHtml('ban30')}
      </div>
      <p class="fp-note">Admin con restricciones: cantidades limitadas y esperas entre usos. No puede tocar a otros admins ni al creador.</p>
    </div>`;
}

function renderPanels() {
  if (role.creator) {
    renderCreatorBody();
    $('#creator-panel').classList.toggle('hidden', !panelOpen.creator);
  }
  if (role.admin) {
    renderAdminBody();
    $('#admin-panel').classList.toggle('hidden', !panelOpen.admin);
  }
  $('#panel-dock').classList.toggle('hidden', !(role.creator || role.admin));
}

const panelOpen = { creator: false, admin: false };

function applyRole(creator, admin, autoOpen) {
  const changed = role.creator !== !!creator || role.admin !== !!admin;
  role.creator = !!creator;
  role.admin = !!admin;
  if (profile) {
    profile.VerificationCreator = role.creator;
    profile.VerificationAdmin = role.admin;
  }
  if (!role.creator) panelOpen.creator = false;
  if (!role.admin) panelOpen.admin = false;
  if (autoOpen && changed) {
    if (role.creator) { panelOpen.creator = true; toast('Panel de creador desbloqueado', 'gold'); }
    if (role.admin && !role.creator) { panelOpen.admin = true; toast('Panel de administración desbloqueado', 'good'); }
  }
  renderPanels();
  if (menuOpen) renderProfile();
}

$('#btn-panel').addEventListener('click', () => {
  if (role.creator) panelOpen.creator = !panelOpen.creator;
  else if (role.admin) panelOpen.admin = !panelOpen.admin;
  renderPanels();
});

for (const panelId of ['creator-panel', 'admin-panel']) {
  $(`#${panelId}`).addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-panel-close]');
    if (closeBtn) {
      panelOpen[closeBtn.dataset.panelClose] = false;
      renderPanels();
      return;
    }
    const cBtn = e.target.closest('[data-c]');
    if (cBtn && role.creator) { creatorAction(cBtn.dataset.c, cBtn); return; }
    const aBtn = e.target.closest('[data-a]');
    if (aBtn && role.admin) { adminAction(aBtn.dataset.a); return; }
  });
}

function teleportTo(x, z) {
  P.x = x;
  P.z = z;
  P.vx = 0;
  P.vz = 0;
  P.vy = 0;
  P.y = 0;
  P.onGround = true;
  camTarget.set(x, 1.45, z);
  markDirty();
}

function afterAdminChange() {
  refreshFarmVisuals();
  refreshHud();
  markDirty();
}

const CREATOR_POWER_ACTS = new Set(['coins', 'diamonds', 'seeds', 'saplings', 'ready', 'water', 'lvl1', 'lvl99']);

async function creatorAction(act, btn) {
  const num = (v) => Number(v) || 0;
  if (api.online && api.token && CREATOR_POWER_ACTS.has(act)) {
    const pw = await api.power(act);
    if (!pw.ok) { toast(pw.error || 'El servidor denegó esa acción', 'warn'); return; }
  }
  switch (act) {
    case 'coins':
      S.coins = 9999999;
      audio.sfx('coin');
      toast('Monedas al máximo', 'gold');
      break;
    case 'diamonds':
      S.diamonds = 99999;
      audio.sfx('diamond');
      toast('Diamantes al máximo', 'gold');
      break;
    case 'seeds':
      for (const id of Object.keys(CROPS)) S.seeds[id] = 99;
      toast('Semillas ×99 de todos los cultivos', 'good');
      break;
    case 'saplings':
      for (const id of Object.keys(TREES)) S.saplings[id] = 99;
      toast('Esquejes ×99 de manzano y cerezo', 'good');
      break;
    case 'ready':
      for (const p of S.plots) if (p.kind) { p.progress = CROPS[p.kind].grow; p.ready = true; }
      for (const t of S.trees) if (t.kind) { t.mature = true; t.progress = TREES[t.kind].grow; t.fruitReady = true; t.fruitProgress = TREES[t.kind].regrow; }
      audio.sfx('harvest');
      toast('Todo listo para cosechar', 'good');
      break;
    case 'water':
      for (const p of S.plots) if (p.kind) p.watered = true;
      audio.sfx('water');
      toast('Todo regado', 'good');
      break;
    case 'lvl1':
      S.level += 1;
      S.xp = 0;
      audio.sfx('levelup');
      toast(`Nivel ${S.level}`, 'gold');
      break;
    case 'lvl99':
      S.level = 99;
      S.xp = 0;
      audio.sfx('levelup');
      toast('Nivel 99', 'gold');
      break;
    case 'time-0':
    case 'time-1':
    case 'time-2':
    case 'time-3':
      S.time = [0.27, 0.5, 0.72, 0.93][num(act.slice(5))] ?? 0.5;
      toast(`Hora cambiada: ${['amanecer', 'mediodía', 'atardecer', 'noche'][num(act.slice(5))]}`, 'good');
      break;
    case 'tp-farm':
      teleportTo(SPAWN.x, SPAWN.z);
      toast('De vuelta en tu granja', 'good');
      break;
    case 'tp-plaza':
      teleportTo(0, 18);
      toast('Plaza del valle', 'good');
      break;
    case 'tp-market':
      teleportTo(VILLAGE_STALL.x, VILLAGE_STALL.z + 1.2);
      toast('Mercado del valle', 'good');
      break;
    case 'tp-lake':
      teleportTo(0, LAYOUT.lake.z - LAYOUT.lake.r - 4);
      toast('Lago', 'good');
      break;
    case 'animal-vaca':
    case 'animal-gallina':
    case 'animal-cabra':
    case 'animal-oveja': {
      const kind = act.slice(7);
      if (!ANIMALS[kind]) break;
      if (S.animals.length >= 60) { toast('El corral está lleno (60)', 'warn'); break; }
      const x = rnd(LOT.pen.x0 + 1.4, LOT.pen.x1 - 1.4);
      const z = rnd(LOT.pen.z0 + 1.4, LOT.pen.z1 - 1.4);
      const entry = { kind, x: +x.toFixed(2), z: +z.toFixed(2), tx: +x.toFixed(2), tz: +z.toFixed(2), yaw: 0, timer: 0, ready: true };
      S.animals.push(entry);
      addAnimalRuntime(entry);
      audio.sfx(animalSound(kind));
      toast(`+1 ${ANIMALS[kind].name}`, 'good');
      break;
    }
    case 'clear-animals':
      S.animals = [];
      clearAnimalModels();
      toast('Corral vaciado', 'good');
      break;
    case 'announce': {
      const input = $('#creator-announce');
      const text = (input?.value || '').trim();
      if (!text) break;
      if (net && netMode === 'online') net.send({ t: 'announce', text });
      else addChatLine({ sys: true, text: `📣 ${text}`, kind: 'announce' });
      if (input) input.value = '';
      break;
    }
    case 'kick':
    case 'ban10':
    case 'banperm': {
      const sel = $('#creator-target');
      const id = sel?.value;
      if (!id) { toast('No hay jugadores en línea', 'warn'); break; }
      if (!net || netMode !== 'online') { toast('Sin conexión', 'warn'); break; }
      if (act === 'kick') net.send({ t: 'kick', id });
      else net.send({ t: 'ban', id, minutes: act === 'ban10' ? 10 : 0 });
      break;
    }
    case 'code-create': {
      const code = ($('#creator-code')?.value || '').trim();
      const coins = Number($('#creator-code-coins')?.value || 0);
      const diamonds = Number($('#creator-code-diamonds')?.value || 0);
      const maxUses = Number($('#creator-code-uses')?.value || 0);
      const expires = ($('#creator-code-exp')?.value || '').trim();
      if (!code) { toast('Escribe el código (3 a 24 letras o números)', 'warn'); break; }
      if (coins <= 0 && diamonds <= 0) { toast('Pon al menos monedas o diamantes', 'warn'); break; }
      if (!api.online || !api.token) { toast('Sin conexión con el servidor', 'warn'); break; }
      const res = await api.manageCodes('create', { code, coins, diamonds, maxUses, expires });
      if (res.ok) { creatorCodesCache = res.codes || creatorCodesCache; toast(`Código ${code} creado`, 'gold'); audio.sfx('coin'); }
      else toast(res.error || 'No se pudo crear el código', 'warn');
      afterAdminChange();
      if (panelOpen.creator) renderCreatorBody();
      return;
    }
    case 'code-toggle':
    case 'code-delete': {
      const code = btn?.dataset.code || '';
      if (!code) break;
      if (!api.online || !api.token) { toast('Sin conexión con el servidor', 'warn'); break; }
      const res = act === 'code-delete'
        ? await api.manageCodes('delete', { code })
        : await api.manageCodes('update', { code, active: btn.dataset.active !== '1' });
      if (res.ok) {
        creatorCodesCache = res.codes || creatorCodesCache;
        toast(act === 'code-delete' ? `Código ${code} borrado` : `Código ${code} actualizado`, 'good');
      } else toast(res.error || 'No se pudo actualizar el código', 'warn');
      afterAdminChange();
      if (panelOpen.creator) renderCreatorBody();
      return;
    }
    case 'reports-refresh':
      creatorReportsCache = null;
      afterAdminChange();
      if (panelOpen.creator) renderCreatorBody();
      return;
    case 'report-resolve': {
      const rid = btn?.dataset.rid || '';
      if (!rid) break;
      if (!api.online || !api.token) { toast('Sin conexión con el servidor', 'warn'); break; }
      const res = await api.reports('resolve', { id: rid });
      if (res.ok) { creatorReportsCache = res.reports || []; toast('Reporte resuelto', 'good'); }
      afterAdminChange();
      if (panelOpen.creator) renderCreatorBody();
      return;
    }
    default:
      break;
  }
  afterAdminChange();
  if (panelOpen.creator) renderCreatorBody();
}

const ADMIN_SERVER_CHECK = new Set(['coins', 'water', 'speed', 'tp', 'time-day', 'time-night']);

async function adminAction(act) {
  const keyFor = { coins: 'coins', water: 'water', speed: 'speed', 'time-day': 'time', 'time-night': 'time', tp: 'tp', announce: 'announce', mute: 'mute', kick: 'kick', ban10: 'ban', ban30: 'ban' };
  const key = keyFor[act];
  if (!key) return;
  if (cdLeft(key) > 0) { toast(`Espera ${cdLeft(key)} s para volver a usar eso`, 'warn'); return; }
  if (api.online && api.token && ADMIN_SERVER_CHECK.has(act)) {
    // el servidor comprueba que eres admin y aplica los límites de admin
    const pw = await api.power(key);
    if (!pw.ok) {
      toast(pw.error || 'El servidor denegó esa acción', 'warn');
      if (pw.wait) cd[key] = Date.now() - (ADMIN_CD[key] - pw.wait) * 1000;
      if (panelOpen.admin) renderAdminBody();
      return;
    }
  }

  switch (act) {
    case 'coins':
      S.coins += 250;
      audio.sfx('coin');
      toast('+250 monedas (admin)', 'gold');
      break;
    case 'water':
      for (const p of S.plots) if (p.kind && !p.watered) p.watered = true;
      audio.sfx('water');
      toast('Parcelas regadas (admin)', 'good');
      break;
    case 'speed':
      for (const p of S.plots) if (p.kind && !p.ready) p.progress = Math.min(CROPS[p.kind].grow, p.progress + CROPS[p.kind].grow * 0.5);
      for (const t of S.trees) {
        if (!t.kind) continue;
        if (!t.mature) t.progress = Math.min(TREES[t.kind].grow, t.progress + TREES[t.kind].grow * 0.5);
        else if (!t.fruitReady) t.fruitProgress = Math.min(TREES[t.kind].regrow, t.fruitProgress + TREES[t.kind].regrow * 0.5);
      }
      audio.sfx('plant');
      toast('Cosecha acelerada a la mitad (admin)', 'good');
      break;
    case 'time-day':
      S.time = 0.45;
      toast('Día (admin)', 'good');
      break;
    case 'time-night':
      S.time = 0.93;
      toast('Noche (admin)', 'good');
      break;
    case 'tp':
      teleportTo(VILLAGE_STALL.x, VILLAGE_STALL.z + 1.2);
      toast('Al mercado (admin)', 'good');
      break;
    case 'announce': {
      const input = $('#admin-announce');
      const text = (input?.value || '').trim();
      if (!text) return;
      if (!net || netMode !== 'online') { toast('Sin conexión', 'warn'); return; }
      net.send({ t: 'announce', text });
      if (input) input.value = '';
      break;
    }
    case 'mute':
    case 'kick':
    case 'ban10':
    case 'ban30': {
      const sel = $('#admin-target');
      const id = sel?.value;
      if (!id) { toast('No hay jugadores en línea', 'warn'); return; }
      if (!net || netMode !== 'online') { toast('Sin conexión', 'warn'); return; }
      if (act === 'mute') net.send({ t: 'mute', id, minutes: 5 });
      else if (act === 'kick') net.send({ t: 'kick', id });
      else net.send({ t: 'ban', id, minutes: act === 'ban10' ? 10 : 30 });
      break;
    }
    default:
      return;
  }
  cd[key] = Date.now();
  afterAdminChange();
  if (panelOpen.admin) refreshAdminCooldowns();
}

// refrescar contadores de espera de los paneles
setInterval(() => {
  if (mode !== 'play') return;
  if (panelOpen.admin && role.admin && !$('#admin-panel').classList.contains('hidden')) refreshAdminCooldowns();
}, 1000);

// ------------------------------------------------------------ red: envío

function sendNetTick(dt) {
  if (!net || netMode !== 'online') return;
  posSendTimer += dt;
  if (posSendTimer >= 0.1) {
    posSendTimer = 0;
    net.send({ t: 'pos', x: +P.x.toFixed(2), z: +P.z.toFixed(2), yaw: +P.yaw.toFixed(2), sp: +P.speed.toFixed(2) });
  }
  farmSendTimer += dt;
  if (farmSendTimer >= 5) {
    farmSendTimer = 0;
    const f = compactFarm();
    const key = JSON.stringify(f);
    if (key !== farmSentKey) {
      farmSentKey = key;
      net.send({ t: 'farm', farm: f });
    }
  }
}

// ------------------------------------------------------------------ entrada

function ensureAudio() {
  audio.start().then(() => audio.applySettings(settings));
}

window.addEventListener('pointerdown', ensureAudio);
window.addEventListener('keydown', ensureAudio);

canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  dragId = e.pointerId;
  lastX = e.clientX;
  lastY = e.clientY;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* nada */ }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== dragId) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  cameraRig.yaw -= dx * 0.0052;
  cameraRig.pitch = clamp(cameraRig.pitch + dy * 0.004, 0.05, 1.05);
});
const endDrag = (e) => {
  if (e.pointerId === dragId) dragId = null;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  cameraRig.dist = clamp(cameraRig.dist + e.deltaY * 0.008, 5.2, 16);
}, { passive: false });

const joyEl = $('#joy');
const joyKnob = $('#joy-knob');
function updateJoy(e) {
  const dx = e.clientX - joy.cx;
  const dy = e.clientY - joy.cy;
  const d = Math.hypot(dx, dy) || 1;
  const k = Math.min(1, d / 48);
  joy.x = (dx / d) * k;
  joy.y = (dy / d) * k;
  joy.mag = k;
  joyKnob.style.transform = `translate(${joy.x * 44}px, ${joy.y * 44}px)`;
}
joyEl.addEventListener('pointerdown', (e) => {
  joy.active = true;
  joy.id = e.pointerId;
  const r = joyEl.getBoundingClientRect();
  joy.cx = r.left + r.width / 2;
  joy.cy = r.top + r.height / 2;
  try { joyEl.setPointerCapture(e.pointerId); } catch { /* nada */ }
  updateJoy(e);
});
joyEl.addEventListener('pointermove', (e) => {
  if (e.pointerId === joy.id) updateJoy(e);
});
const endJoy = (e) => {
  if (e.pointerId !== joy.id) return;
  joy.active = false;
  joy.id = null;
  joy.x = 0;
  joy.y = 0;
  joy.mag = 0;
  joyKnob.style.transform = '';
};
joyEl.addEventListener('pointerup', endJoy);
joyEl.addEventListener('pointercancel', endJoy);
$('#btn-use').addEventListener('pointerdown', (e) => { e.preventDefault(); doInteract(); });
$('#btn-jump').addEventListener('pointerdown', (e) => { e.preventDefault(); tryJump(); });

function toggleSound() {
  settings.muted = !settings.muted;
  syncSoundUi();
  saveSettings();
  if (!settings.muted) audio.sfx('select');
}

window.addEventListener('keydown', (e) => {
  const tgt = e.target;
  if (tgt instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(tgt.tagName) && tgt.offsetParent !== null) {
    if (e.code === 'Escape') tgt.blur();
    return;
  }
  if (e.code === 'KeyV' && mode === 'play' && !shopOpen && !menuOpen && !e.repeat) {
    e.preventDefault();
    setTalking(true);
    return;
  }
  if (e.code === 'Escape') {
    if (shopOpen) closeShop();
    else if (menuOpen) closeMenu();
    else if (chatOpen) closeChat();
    else if (mode === 'play') openMenu();
    return;
  }
  if (e.code === 'Enter' && mode === 'play' && !shopOpen && !menuOpen) {
    e.preventDefault();
    openChat();
    return;
  }
  if (paused()) {
    if (e.code === 'KeyM') toggleSound();
    return;
  }
  keys.add(e.code);
  if (e.code === 'KeyE' && !e.repeat) doInteract();
  if (e.code === 'Space') { e.preventDefault(); tryJump(); }
  if (/^Digit[1-6]$/.test(e.code)) {
    const slot = SEED_SLOTS[Number(e.code.slice(5)) - 1];
    if (slot) selectSeed(slot.id);
  }
  if (e.code === 'KeyM') toggleSound();
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'KeyV') setTalking(false);
});
window.addEventListener('blur', () => {
  keys.clear();
  setTalking(false);
});

// botones del HUD
$('#btn-menu').addEventListener('click', () => (menuOpen ? closeMenu() : openMenu()));
$('#btn-sound').addEventListener('click', toggleSound);
$('#hotbar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-seed]');
  if (b) selectSeed(b.dataset.seed);
});

$('#shop').addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab],[data-buy],[data-sell],[data-sell-all],[data-close]');
  if (!t) return;
  if (t.dataset.tab) { shopTab = t.dataset.tab; audio.sfx('select'); renderShop(); return; }
  if (t.dataset.close) { closeShop(); return; }
  if (t.dataset.buy) { buyItem(t.dataset.buy, t.dataset.id); return; }
  if (t.dataset.sell) { sellOne(t.dataset.sell); return; }
  if ('sellAll' in t.dataset) { sellAll(); }
});
$('#shop').addEventListener('pointerdown', (e) => {
  if (e.target === $('#shop')) closeShop();
});

$('#menu').addEventListener('click', (e) => {
  const t = e.target.closest('[data-close]');
  if (t) closeMenu();
});
$('#menu').addEventListener('pointerdown', (e) => {
  if (e.target === $('#menu')) closeMenu();
});

$('#vol-music').addEventListener('input', (e) => {
  settings.music = e.target.value / 100;
  saveSettings();
});
$('#vol-sfx').addEventListener('input', (e) => {
  settings.sfx = e.target.value / 100;
  saveSettings();
  audio.sfx('select');
});
$('#chk-mute').addEventListener('change', (e) => {
  settings.muted = e.target.checked;
  syncSoundUi();
  saveSettings();
});

// códigos de premio
$('#btn-redeem').addEventListener('click', async () => {
  const input = $('#redeem-code');
  const note = $('#redeem-note');
  const code = (input.value || '').trim();
  if (!code) { note.textContent = 'Escribe un código.'; return; }
  if (!api.online || !api.token) {
    note.textContent = 'Sin conexión con el servidor: jugando en local, los canjes no están disponibles.';
    toast('Sin conexión: los canjes no están disponibles', 'warn');
    return;
  }
  const btn = $('#btn-redeem');
  btn.disabled = true;
  const res = await api.redeemCode(code);
  btn.disabled = false;
  if (res.ok) {
    input.value = '';
    note.textContent = `¡Código canjeado! ${res.prize}`;
    toast(`¡Código canjeado! ${res.prize}`, 'gold');
    audio.sfx('coin');
    const add = res.added || {};
    if (add.coins) S.coins += add.coins;
    if (add.diamonds) S.diamonds += add.diamonds;
    for (const [k, v] of Object.entries(add.seeds || {})) S.seeds[k] = (S.seeds[k] || 0) + v;
    for (const [k, v] of Object.entries(add.saplings || {})) S.saplings[k] = (S.saplings[k] || 0) + v;
    if (res.profile) {
      profile = { ...profile, ...res.profile };
      api.profile = profile;
      S.coins = Math.max(S.coins, res.profile.Coins || 0);
      S.diamonds = Math.max(S.diamonds, res.profile.diamond || 0);
    }
    markDirty();
    refreshHud();
    renderHotbar();
  } else {
    note.textContent = res.error || 'Código no válido.';
    toast(res.error || 'Código no válido', 'warn');
  }
});

$('#btn-view-codes').addEventListener('click', () => {
  const url = CONFIG.WHATSAPP_CHANNEL;
  try {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch { /* nada */ }
});

// calidad gráfica
$('#quality-picker').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-quality]');
  if (!b) return;
  const q = b.dataset.quality;
  if (!QUALITY_PRESETS[q]) return;
  settings.quality = q;
  saveSettings();
  toast(`Calidad ${b.textContent}: recargando el valle…`, 'info');
  if (mode === 'play' && dirty) await saveNow();
  setTimeout(() => location.reload(), 350);
});

// verificación y servidor
$('#btn-verify').addEventListener('click', async () => {
  const code = ($('#verify-code').value || '').trim();
  const note = $('#verify-note');
  if (!code) { note.textContent = 'Escribe tu código de creador o de admin.'; return; }
  const res = await api.verify(code);
  if (res.ok) {
    profile = res.profile;
    api.profile = res.profile;
    applyRole(res.profile.VerificationCreator, res.profile.VerificationAdmin, true);
    $('#verify-code').value = '';
    note.textContent = res.role === 'creator' ? 'Código de creador aceptado: panel de creador desbloqueado.' : 'Código de admin aceptado: panel de administración desbloqueado.';
    toast(res.role === 'creator' ? '¡Eres el creador del valle!' : '¡Ahora eres admin del valle!', 'gold');
    if (net && netMode === 'online') net.send({ t: 'recheck' });
    renderProfile();
  } else {
    note.textContent = res.error || 'Código no válido.';
  }
});

$('#btn-server').addEventListener('click', () => {
  const url = ($('#server-url').value || '').trim();
  settings.server = url;
  saveSettings();
  $('#verify-note').textContent = url ? 'Servidor guardado. Recarga la página para conectarte a él.' : 'Ahora se usa el servidor de js/config.js. Recarga para aplicar.';
  toast('Servidor guardado: recarga la página', 'good');
});

let resetArmed = 0;
$('#btn-reset').addEventListener('click', async () => {
  const btn = $('#btn-reset');
  if (Date.now() - resetArmed > 3500) {
    resetArmed = Date.now();
    btn.textContent = '¿Seguro? Pulsa otra vez';
    btn.classList.add('warn');
    setTimeout(() => {
      btn.textContent = 'Reiniciar granja';
      btn.classList.remove('warn');
    }, 3600);
    return;
  }
  resetArmed = 0;
  btn.textContent = 'Reiniciar granja';
  btn.classList.remove('warn');
  let prof = profile;
  if (api.token && api.online) {
    const res = await api.reset();
    if (res.ok) prof = res.profile;
  }
  profile = prof || profile;
  S = normalizeState(null, profile);
  try { localStorage.removeItem(LS_SAVE); } catch { /* nada */ }
  applyStateToWorld();
  closeMenu();
  refreshHud();
  dirty = true;
  farmSentKey = '';
  toast('Granja reiniciada. ¡Buen comienzo!', 'good');
});

// bienvenida
$('#welcome-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  ensureAudio();
  const err = $('#w-error');
  err.classList.add('hidden');
  const submit = $('#w-submit');
  submit.disabled = true;
  const name = $('#w-name').value.trim();
  const mail = $('#w-mail').value.trim();
  const pass = $('#w-pass').value;

  const payload = {
    playerName: name,
    gmail: mail,
    password: pass,
    deviceId: getDeviceId(),
    device: IS_TOUCH ? 'Móvil' : 'Escritorio',
    model: deviceLabel(),
  };
  let res;
  if (welcomeMode === 'login') {
    res = await api.login(payload);
  } else {
    res = await api.register({ ...payload, partida: null });
  }
  submit.disabled = false;

  if (res.ok) {
    api.token = res.token;
    setSessionToken(res.token, res.profile.PlayerName);
    enterGame(res.profile.Partida, res.profile);
    return;
  }
  if (res.exists) {
    openWelcome('login', { PlayerName: name });
    const err2 = $('#w-error');
    err2.textContent = res.error || 'Ese nombre ya tiene cuenta.';
    err2.classList.remove('hidden');
    return;
  }
  if (res.banned) {
    showBanned(res.profile || { PlayerName: name });
    return;
  }
  if (res.offline) {
    const local = loadLocal();
    const name2 = name || local?.profile?.PlayerName || 'Granjero';
    profile = {
      PlayerName: name2,
      AcountGmail: mail,
      hasPassword: !!pass,
      Coins: local?.coins ?? CFG.startCoins,
      diamond: local?.diamonds ?? CFG.startDiamonds,
      Level: local?.level ?? 1,
      Lot: 0,
      Dispositivo: IS_TOUCH ? 'Móvil' : 'Escritorio',
      modelo: deviceLabel(),
      'ID-Dispositive': getDeviceId(),
      'IP-wifi': 'local',
      StatusPlayer: 'On',
      AntiCheat: true,
      SesionGuard: true,
      VerificationCreator: false,
      VerificationAdmin: false,
      TimesTamp: true,
      BanTemp: '',
      Root: false,
    };
    enterGame(local?.partida || null, profile);
    return;
  }
  err.textContent = res.error || 'No se pudo entrar. Inténtalo otra vez.';
  err.classList.remove('hidden');
});

// ------------------------------------------------------------------ bucle

const clock = new THREE.Clock();
let serverReachable = true;
let lastFrameAt = 0;
let fpsFrames = 0;
let fpsLast = performance.now();
const FRAME_INTERVAL = 1000 / (QUALITY.fpsCap || 60);

function updateFpsCounter(now) {
  fpsFrames++;
  if (now - fpsLast < 500) return;
  const fps = Math.round((fpsFrames * 1000) / (now - fpsLast));
  fpsFrames = 0;
  fpsLast = now;
  const el = $('#fps');
  if (el) {
    el.textContent = `${fps} FPS`;
    el.classList.toggle('low', fps < 24);
  }
}

function frame(now = performance.now()) {
  requestAnimationFrame(frame);
  if (now - lastFrameAt < FRAME_INTERVAL - 1) return;   // tope de FPS (30 en calidad Baja)
  lastFrameAt = now;
  updateFpsCounter(now);
  const dt = Math.min(clock.getDelta(), DT_MAX);
  elapsed += dt;
  const isPaused = paused();

  if (mode === 'play') {
    if (!isPaused) {
      updateTime(dt);
      updatePlayer(dt);
      updateGrowth(dt);
      updateAnimals(dt);
      sendNetTick(dt);
      accSave += dt;
      if (accSave >= CFG.autoSaveSeconds) {
        accSave = 0;
        if (dirty) saveNow();
      }
    } else {
      P.speed = 0;
    }
    updateRemotes(dt);
    updateCamera(dt);
    if (!isPaused) {
      focus = computeFocus();
      updateFocusUi();
    }
    animateSwaps();
  } else {
    const a = elapsed * 0.045;
    camera.position.set(Math.cos(a) * 46, 19 + Math.sin(a * 0.6) * 2, Math.sin(a) * 46);
    camera.lookAt(0, 3.0, 0);
    focus = null;
  }

  animateFarmer(dt);
  if (mode !== 'play') {
    for (const a of animals) {
      a.phase += dt * 1.4;
      a.marker.visible = false;
      const legs = a.model.parts.legs;
      for (let li = 0; li < legs.length; li++) legs[li].rotation.x = Math.sin(a.phase + offsets[li % 2]) * 0.04;
    }
    for (const r of remotes.values()) {
      r.model.group.position.set(r.x, 0, r.z);
    }
  }

  const skyTime = mode === 'play' ? S.time : 0.72;
  if (mode === 'play') world.setFocus(P.x, P.z);
  else world.setFocus(0, 0);
  world.applySky(skyTime);
  world.update(dt, elapsed);

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.fov = fovFor(window.innerWidth, window.innerHeight);
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && mode === 'play' && dirty) saveNow();
});
window.addEventListener('pagehide', () => {
  if (mode === 'play' && dirty) saveNow();
});

// ------------------------------------------------------------------ arranque

async function boot() {
  syncSettingsUi();
  camera.position.set(46, 19, 0);
  camera.lookAt(0, 3, 0);

  const token = getToken();
  const st = token ? await api.state(token) : { ok: false, needLogin: true };
  if (st.ok) {
    api.token = token;
    profile = st.profile;
    serverReachable = true;
    $('#net-state').classList.add('hidden');
    if (st.profile.Ban) { showBanned(st.profile); startLoop(); return; }
    const local = loadLocal();
    const partida = st.profile.Partida || local?.partida || null;
    enterGame(partida, st.profile);
    startLoop();
    return;
  }
  if (st.banned) { showBanned(st.profile); startLoop(); return; }

  if (st.offline) {
    // sin servidor (GitHub Pages sin backend o sin internet): se juega en local, sin canjes
    serverReachable = false;
    api.online = false;
    $('#net-state').classList.remove('hidden');
    setNetStatus('off');
    const local = loadLocal();
    if (local?.profile?.PlayerName) {
      profile = local.profile;
      enterGame(local.partida, profile);
    } else {
      openWelcome('register');
    }
    startLoop();
    return;
  }

  // hay servidor pero no hay sesión guardada: pantalla de cuenta
  let remembered = '';
  try { remembered = localStorage.getItem(LS_NAME) || ''; } catch { /* nada */ }
  openWelcome(remembered ? 'login' : 'register', { PlayerName: remembered });
  startLoop();
}

let loopStarted = false;
function startLoop() {
  if (loopStarted) return;
  loopStarted = true;
  clock.getDelta();
  requestAnimationFrame(frame);
}

// gancho de depuración (?debug=1): solo para pruebas manuales
if (params.has('debug')) {
  window.__vd = {
    state: () => S,
    player: () => P,
    remotes: () => [...remotes.values()].map((r) => ({ id: r.id, name: r.info.name, x: r.x, z: r.z, lot: r.lot })),
    teleport: (x, z) => teleportTo(x, z),
    setTime: (t) => { S.time = t; },
    addCoins: (n) => { S.coins += n; refreshHud(); },
    camera: (yaw, pitch, dist) => { cameraRig.yaw = yaw; cameraRig.pitch = pitch; cameraRig.dist = dist; },
    interact: () => doInteract(),
    spawnAnimal: (kind, x, z) => {
      if (!ANIMALS[kind]) return;
      const entry = { kind, x, z, tx: x, tz: z, yaw: 0, timer: 0, ready: false };
      S.animals.push(entry);
      addAnimalRuntime(entry);
      refreshHud();
    },
    role: () => ({ ...role }),
    voice: () => ({ enabled: voice.enabled, pcs: voice.pcs.size, talking: voice.talking, hasStream: !!voice.stream }),
    openPanel: (which) => { panelOpen.creator = which === 'creator'; panelOpen.admin = which === 'admin'; renderPanels(); },
    refresh: () => refreshHud(),
    own: () => ({ lot: myLot, origin: OWN }),
    quality: () => ({ name: QUALITY_NAME, preset: QUALITY, fps: $('#fps')?.textContent || '' }),
    muted: () => [...mutedNames],
    setMuted: (name, on) => setMutedName(name, on),
    openPlayers: (on = true) => { playersOpen = !!on; $('#players-panel').classList.toggle('hidden', !playersOpen); if (playersOpen) renderPlayersBody(); },
    report: (id, reason = 'otro') => { if (net) net.send({ t: 'report', id, reason }); },
    profile: () => profile,
    redeem: (code) => api.redeemCode(code),
    power: (action) => api.power(action),
    saveNow: () => saveNow(),
  };
}

const IN_APP = location.host === 'valle.local' || /ValleDoradoApp/.test(navigator.userAgent);
if (!IN_APP && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !location.host.includes('appassets')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

boot();
