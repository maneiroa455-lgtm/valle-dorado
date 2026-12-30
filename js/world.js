// Valle Dorado v2 — mundo grande: plaza central, 4 granjas (lotes), lago, bosque y montañas.

import * as THREE from 'three';
import { mat, shadows, buildBroadleaf, buildRock } from './actors.js';

// ---------------------------------------------------------------- posiciones

export const LAYOUT = {
  lots: [[-62, -62], [62, -62], [-62, 62], [62, 62]],
  village: [0, 0],
  plazaRadius: 15,
  villageStallPoint: { x: 0, z: -8.4 },
  lake: { x: 0, z: 112, r: 22 },
  radius: 148,
};

// desfases locales dentro de cada granja (compartidos con game.js)
export const LOT = {
  plots: [-4.8, -1.6, 1.6, 4.8],
  treeSpots: [[11.6, -4.4], [11.6, 0], [11.6, 4.4], [15.8, -4.4], [15.8, 0], [15.8, 4.4]],
  pen: { x0: -21, x1: -11, z0: -2, z1: 8 },
  stall: { x: 0, z: -12.7 },
  stallPoint: { x: 0, z: -11.1 },
  spawn: { x: 0, z: 15.5 },
};

// ----------------------------------------------------------------- utilidades

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function vnoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function canvasTex(w, h, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function grassTexture() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#5b9749';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const light = Math.random();
      ctx.strokeStyle = light > 0.6 ? 'rgba(126,182,88,0.55)' : light > 0.3 ? 'rgba(72,132,64,0.5)' : 'rgba(96,160,74,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (Math.random() - 0.5) * 4, y - 3 - Math.random() * 4);
      ctx.stroke();
    }
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = `rgba(140,170,90,${0.05 + Math.random() * 0.06})`;
      ctx.beginPath();
      ctx.arc(Math.random() * w, Math.random() * h, 14 + Math.random() * 26, 0, Math.PI * 2);
      ctx.fill();
    }
  }, 60, 60);
}

function dirtTexture() {
  return canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#a98a60';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const v = Math.random();
      ctx.fillStyle = v > 0.55 ? 'rgba(126,98,66,0.5)' : 'rgba(200,174,132,0.45)';
      const r = 0.5 + Math.random() * 1.6;
      ctx.beginPath();
      ctx.arc(Math.random() * w, Math.random() * h, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }, 1, 1);
}

function cobbleTexture() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#9c9384';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const px = x * 32 + (y % 2 ? 16 : 0);
        const py = y * 32;
        ctx.fillStyle = ['#a79e8e', '#948b7c', '#b0a695', '#8d8476'][Math.floor(Math.random() * 4)];
        ctx.beginPath();
        ctx.roundRect((px + 2) % w, py + 2, 28, 28, 6);
        ctx.fill();
      }
    }
  }, 6, 6);
}

function soilTexture(rows = true, wet = false) {
  return canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = wet ? '#402c1c' : '#6b4a2e';
    ctx.fillRect(0, 0, w, h);
    if (rows) {
      for (let y = 10; y < h; y += 22) {
        ctx.fillStyle = wet ? 'rgba(22,14,8,0.6)' : 'rgba(52,34,20,0.55)';
        ctx.fillRect(0, y, w, 7);
        ctx.fillStyle = wet ? 'rgba(92,66,44,0.3)' : 'rgba(146,110,70,0.4)';
        ctx.fillRect(0, y - 4, w, 3);
      }
    }
    for (let i = 0; i < 500; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,220,170,0.07)';
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
    }
  }, 1, 1);
}

// ------------------------------------------------------------------ cielo

const SKY_KEYS = [
  [0.0, '#070b1a', '#141d36'],
  [0.2, '#101a3a', '#2a3a63'],
  [0.27, '#3b5c98', '#f29e5c'],
  [0.36, '#3f7fc4', '#b9dcf2'],
  [0.5, '#2e74c8', '#a9d8f0'],
  [0.64, '#4a6fb5', '#efc08a'],
  [0.73, '#43396f', '#ff8f52'],
  [0.8, '#121a38', '#26294d'],
  [1.0, '#070b1a', '#141d36'],
].map(([t, a, b]) => [t, new THREE.Color(a), new THREE.Color(b)]);

const _top = new THREE.Color();
const _bottom = new THREE.Color();

export function sampleSky(t) {
  t = ((t % 1) + 1) % 1;
  let i = 0;
  while (i < SKY_KEYS.length - 2 && t > SKY_KEYS[i + 1][0]) i++;
  const [t0, a0, b0] = SKY_KEYS[i];
  const [t1, a1, b1] = SKY_KEYS[i + 1];
  const k = Math.min(1, Math.max(0, (t - t0) / (t1 - t0 || 1)));
  _top.copy(a0).lerp(a1, k);
  _bottom.copy(b0).lerp(b1, k);
  return { top: _top, bottom: _bottom };
}

// ------------------------------------------------------------------ mundo

export function buildWorld(scene, renderer, quality = {}) {
  // Calidad gráfica (baja / media / alta): sombras, detalle de la vegetación y terreno.
  const Q = {
    shadows: quality.shadows !== false,
    shadowSize: quality.shadowSize || 2048,
    pines: quality.pines ?? 300,
    tufts: quality.tufts ?? 2200,
    flowers: quality.flowers ?? 520,
    rocks: quality.rocks ?? 40,
    terrainSegs: quality.terrainSegs ?? 130,
  };
  const world = {
    lanterns: [], windowMats: [], smokes: [], scarecrows: [], waterMeshes: [],
    clouds: [], lots: [], colliders: [], fx: 0, fz: 0,
  };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const maxAniso = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4;
  const FLAT_R = 152;

  // ---- luces ----
  const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x36441f, 0.6);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d0, 2.6);
  sun.castShadow = Q.shadows;
  sun.shadow.mapSize.set(Q.shadowSize, Q.shadowSize);
  const sc = sun.shadow.camera;
  sc.left = -38;
  sc.right = 38;
  sc.top = 38;
  sc.bottom = -38;
  sc.near = 1;
  sc.far = 300;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);

  const moon = new THREE.DirectionalLight(0x9db4ff, 0);
  scene.add(moon);
  scene.add(moon.target);

  scene.fog = new THREE.Fog(0xa9d8f0, 70, 340);

  // ---- cielo ----
  const skyUniforms = {
    top: { value: new THREE.Color('#3f7fc4') },
    bottom: { value: new THREE.Color('#b9dcf2') },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
    sunColor: { value: new THREE.Color('#fff0c8') },
    sunI: { value: 1 },
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor; uniform float sunI;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(bottom, top, pow(h, 0.8));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * (pow(s, 300.0) * 2.4 + pow(s, 14.0) * 0.30) * sunI;
        float band = exp(-abs(d.y) * 10.0) * 0.3 * sunI;
        col += sunColor * band * pow(s, 4.0);
        gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(520, 32, 16), skyMat);
  sky.frustumCulled = false;
  scene.add(sky);

  // textura redonda para puntos
  const dotTex = canvasTex(32, 32, (ctx) => {
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.85)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
  }, 1, 1);
  dotTex.wrapS = dotTex.wrapT = THREE.ClampToEdgeWrapping;

  // estrellas
  const starCount = 480;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const y = Math.pow(Math.random(), 0.7) * 0.95 + 0.05;
    const r = Math.sqrt(1 - y * y);
    starPos[i * 3] = Math.cos(a) * r * 480;
    starPos[i * 3 + 1] = y * 480;
    starPos[i * 3 + 2] = Math.sin(a) * r * 480;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xfff6e0, size: 2.6, map: dotTex, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  scene.add(stars);

  // nubes
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 0.92, fog: false });
  const cloudGeo = new THREE.IcosahedronGeometry(1, 1);
  for (let i = 0; i < 22; i++) {
    const cluster = new THREE.Group();
    const parts = 3 + Math.floor(Math.random() * 3);
    for (let p = 0; p < parts; p++) {
      const m = new THREE.Mesh(cloudGeo, cloudMat);
      const s = rnd(3.4, 7);
      m.scale.set(s * 1.3, s * 0.7, s);
      m.position.set(rnd(-5, 5), rnd(-0.6, 0.9), rnd(-2.2, 2.2));
      cluster.add(m);
    }
    const a = Math.random() * Math.PI * 2;
    const r = rnd(60, 210);
    cluster.position.set(Math.cos(a) * r, rnd(52, 86), Math.sin(a) * r);
    cluster.userData.speed = rnd(0.3, 0.8);
    scene.add(cluster);
    world.clouds.push(cluster);
  }

  // ---- terreno ----
  const grassTex = grassTexture();
  grassTex.anisotropy = maxAniso;
  const terrainGeo = new THREE.PlaneGeometry(520, 520, Q.terrainSegs, Q.terrainSegs);
  terrainGeo.rotateX(-Math.PI / 2);
  const tp = terrainGeo.attributes.position;
  const colors = new Float32Array(tp.count * 3);
  const colA = new THREE.Color('#ffffff');
  const colB = new THREE.Color('#c9d8a8');
  const tmpC = new THREE.Color();

  function terrainHeight(x, z) {
    const r = Math.hypot(x, z);
    if (r <= FLAT_R) return 0;
    const k = Math.min(1, (r - FLAT_R) / 70);
    let h = Math.pow(k, 1.5) * 26 * (0.5 + 0.5 * vnoise(x * 0.03 + 3, z * 0.03 + 7));
    h += (vnoise(x * 0.09, z * 0.09) - 0.5) * 2.4 * k;
    return h;
  }

  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i);
    const z = tp.getZ(i);
    tp.setY(i, terrainHeight(x, z));
    const n = vnoise(x * 0.05 + 11, z * 0.05 + 5);
    tmpC.copy(colA).lerp(colB, n * 0.45);
    colors[i * 3] = tmpC.r;
    colors[i * 3 + 1] = tmpC.g;
    colors[i * 3 + 2] = tmpC.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({ map: grassTex, vertexColors: true, roughness: 1, metalness: 0 }));
  terrain.receiveShadow = true;
  scene.add(terrain);

  // ---- montañas ----
  const mountainMat = mat('#66729c', { flat: true, roughness: 1 });
  const snowMat = mat('#e3ebf7', { flat: true, roughness: 1 });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + rnd(-0.08, 0.08);
    const r = rnd(215, 262);
    const R = rnd(26, 42);
    const H = rnd(58, 104);
    const m = new THREE.Mesh(new THREE.ConeGeometry(R, H, 7), mountainMat);
    m.position.set(Math.cos(a) * r, H / 2 - 10, Math.sin(a) * r);
    m.rotation.y = Math.random() * 3;
    scene.add(m);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(R * 0.34, H * 0.32, 7), snowMat);
    cap.position.set(m.position.x, H * 0.36 - 10 + H * 0.5 * 0.68, m.position.z);
    cap.rotation.y = m.rotation.y;
    scene.add(cap);
  }

  // --------------------------------------------------------- materials compartidos
  const soilDryMat = new THREE.MeshStandardMaterial({ map: soilTexture(true, false), roughness: 1 });
  const soilWetMat = new THREE.MeshStandardMaterial({ map: soilTexture(true, true), roughness: 0.92 });
  const soilBaseMat = new THREE.MeshStandardMaterial({ map: soilTexture(false, false), roughness: 1, color: 0x9a7a58 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#a9804f', roughness: 0.95 });
  const dirtBase = dirtTexture();
  dirtBase.anisotropy = maxAniso;

  const addPath = (parent, x0, z0, x1, z1, width) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const tex = dirtBase.clone();
    tex.needsUpdate = true;
    tex.repeat.set(len / 2.6, width / 2.6);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, width), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
    m.rotation.order = 'YXZ';
    m.rotation.y = Math.atan2(-dz, dx);
    m.rotation.x = -Math.PI / 2;
    m.position.set((x0 + x1) / 2, 0.045, (z0 + z1) / 2);
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // bordes de parcela (instanciados)
  const rimGeo = new THREE.BoxGeometry(2.94, 0.1, 2.94);
  const tileGeo = new THREE.BoxGeometry(2.7, 0.18, 2.7);
  const rimMatShared = rimMat;

  // ------------------------------------------------------------- una granja
  function buildFarmLot(index, detailed) {
    const [ox, oz] = LAYOUT.lots[index];
    const g = new THREE.Group();
    g.position.set(ox, 0, oz);
    scene.add(g);
    const colliders = [];

    // base de tierra del campo
    const fieldBase = new THREE.Mesh(new THREE.PlaneGeometry(15.2, 15.2), soilBaseMat);
    fieldBase.rotation.x = -Math.PI / 2;
    fieldBase.position.y = 0.025;
    fieldBase.receiveShadow = true;
    g.add(fieldBase);

    // caminos del lote
    addPath(g, -9.6, 8.3, 9.6, 8.3, 2.6);
    addPath(g, -9.6, -8.3, 9.6, -8.3, 2.6);
    addPath(g, 8.3, -9.6, 8.3, 9.6, 2.6);
    addPath(g, -8.3, -9.6, -8.3, 9.6, 2.6);
    addPath(g, 0, 8.3, 0, 18, 2.8);
    addPath(g, -1.7, -8.3, -1.7, -10.9, 3.4);

    // parcelas
    let plots = null;
    if (detailed) {
      plots = [];
      for (let i = 0; i < 16; i++) {
        const mesh = new THREE.Mesh(tileGeo, soilDryMat);
        mesh.position.set(LOT.plots[i % 4], 0.09, LOT.plots[Math.floor(i / 4)]);
        mesh.receiveShadow = true;
        g.add(mesh);
        plots.push(mesh);
      }
    } else {
      const tileIM = new THREE.InstancedMesh(tileGeo, soilDryMat, 16);
      const dm = new THREE.Object3D();
      for (let i = 0; i < 16; i++) {
        dm.position.set(LOT.plots[i % 4], 0.09, LOT.plots[Math.floor(i / 4)]);
        dm.updateMatrix();
        tileIM.setMatrixAt(i, dm.matrix);
      }
      tileIM.instanceMatrix.needsUpdate = true;
      tileIM.receiveShadow = true;
      g.add(tileIM);
    }
    const rimIM = new THREE.InstancedMesh(rimGeo, rimMatShared, 16);
    {
      const dm = new THREE.Object3D();
      for (let i = 0; i < 16; i++) {
        dm.position.set(LOT.plots[i % 4], 0.05, LOT.plots[Math.floor(i / 4)]);
        dm.updateMatrix();
        rimIM.setMatrixAt(i, dm.matrix);
      }
      rimIM.instanceMatrix.needsUpdate = true;
      rimIM.receiveShadow = true;
      g.add(rimIM);
    }

    // discos del huerto
    const discs = [];
    const discGeo = new THREE.CircleGeometry(1.45, 22);
    for (const [tx, tz] of LOT.treeSpots) {
      const disc = new THREE.Mesh(discGeo, soilDryMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(tx, 0.045, tz);
      disc.receiveShadow = true;
      g.add(disc);
      discs.push(disc);
    }

    // ---- casa ----
    const house = new THREE.Group();
    house.position.set(-15.5, 0, -13.5);
    {
      const wall = mat('#ecd9b4', { flat: false, roughness: 0.95 });
      const stone = mat('#8c8172');
      const wood = mat('#6b4728');
      const roofMat = mat('#a9482f', { flat: true });
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.7, 6.1), stone);
      skirt.position.y = 0.35;
      house.add(skirt);
      const walls = new THREE.Mesh(new THREE.BoxGeometry(8, 3.5, 5.6), wall);
      walls.position.y = 2.05;
      house.add(walls);
      for (const x of [-4, 0, 4]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.5, 0.18), wood);
        beam.position.set(x, 2.05, 2.82);
        house.add(beam);
      }
      const topBeam = new THREE.Mesh(new THREE.BoxGeometry(8.3, 0.24, 0.24), wood);
      topBeam.position.set(0, 3.72, 2.82);
      house.add(topBeam);
      const shape = new THREE.Shape();
      shape.moveTo(-4.9, 0);
      shape.lineTo(4.9, 0);
      shape.lineTo(0, 3.1);
      shape.closePath();
      const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: 6.6, bevelEnabled: false });
      roofGeo.translate(0, 0, -3.3);
      const roof = new THREE.Mesh(roofGeo, roofMat);
      roof.position.y = 3.8;
      house.add(roof);
      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.75, 2.6, 0.75), stone);
      chim.position.set(2.3, 5.1, -1.3);
      house.add(chim);
      const chimCap = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.18, 0.95), mat('#6d6558'));
      chimCap.position.set(2.3, 6.45, -1.3);
      house.add(chimCap);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.3, 0.1), wood);
      frame.position.set(0, 1.45, 2.82);
      house.add(frame);
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.05, 0.14), mat('#8a5a30'));
      door.position.set(0, 1.35, 2.86);
      house.add(door);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), mat('#e2b451'));
      knob.position.set(0.38, 1.35, 2.95);
      house.add(knob);
      const windowMat = new THREE.MeshStandardMaterial({ color: '#5b6b7a', emissive: new THREE.Color('#ffcf7a'), emissiveIntensity: 0.15, roughness: 0.3 });
      world.windowMats.push(windowMat);
      for (const x of [-2.6, 2.6]) {
        const wframe = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 0.1), wood);
        wframe.position.set(x, 2.25, 2.82);
        house.add(wframe);
        const glass = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.14), windowMat);
        glass.position.set(x, 2.25, 2.85);
        house.add(glass);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.95, 0.17), wood);
        bar.position.set(x, 2.25, 2.87);
        house.add(bar);
        const barH = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, 0.17), wood);
        barH.position.set(x, 2.25, 2.87);
        house.add(barH);
      }
      for (const x of [-1.8, 1.8]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 2.7, 7), wood);
        post.position.set(x, 1.35, 3.5);
        house.add(post);
      }
      const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.14, 1.9), roofMat);
      porchRoof.position.set(0, 2.95, 3.4);
      porchRoof.rotation.x = 0.2;
      house.add(porchRoof);
      const step = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 1.0), stone);
      step.position.set(0, 0.11, 3.1);
      house.add(step);

      // humo
      const smokeMat = new THREE.MeshStandardMaterial({ color: '#f2ede2', transparent: true, opacity: 0.4, roughness: 1, depthWrite: false });
      for (let i = 0; i < 6; i++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), smokeMat.clone());
        puff.visible = false;
        house.add(puff);
        world.smokes.push({ mesh: puff, phase: i / 6, baseX: 2.3, baseZ: -1.3, top: 6.4 });
      }
    }
    shadows(house, true, true);
    g.add(house);

    // ---- mercado del lote ----
    const stall = new THREE.Group();
    stall.position.set(LOT.stall.x, 0, LOT.stall.z);
    {
      const wood = mat('#9a6b3f');
      const woodLight = mat('#c9955a');
      const counter = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.0, 1.05), wood);
      counter.position.y = 0.5;
      stall.add(counter);
      const top = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.16, 1.35), woodLight);
      top.position.y = 1.07;
      stall.add(top);
      for (const x of [-2.1, 2.1]) for (const z of [-0.55, 0.55]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 2.75, 6), wood);
        post.position.set(x, 1.38, z);
        stall.add(post);
      }
      const stripes = canvasTex(256, 64, (ctx, w, h) => {
        for (let i = 0; i < 8; i++) {
          ctx.fillStyle = i % 2 ? '#f3e6c8' : '#d9583f';
          ctx.fillRect((i * w) / 8, 0, w / 8 + 1, h);
        }
      });
      const canopy = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.3), new THREE.MeshStandardMaterial({ map: stripes, side: THREE.DoubleSide, roughness: 0.95 }));
      canopy.rotation.x = -Math.PI / 2 + 0.3;
      canopy.position.set(0, 2.92, 0.1);
      canopy.userData.noShadow = true;
      stall.add(canopy);
      const signTex = canvasTex(512, 160, (ctx, w, h) => {
        ctx.fillStyle = '#3a2a1c';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#e2b451';
        ctx.lineWidth = 8;
        ctx.strokeRect(8, 8, w - 16, h - 16);
        ctx.fillStyle = '#f6eddc';
        ctx.font = 'bold 96px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('MERCADO', w / 2, h / 2 + 6);
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.78), new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }));
      sign.position.set(0, 2.42, 1.2);
      stall.add(sign);
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.36, 0.55), woodLight);
      crate.position.set(-1.3, 1.33, 0.08);
      stall.add(crate);
      const crate2 = crate.clone();
      crate2.position.set(1.25, 1.33, 0.05);
      stall.add(crate2);
      const fruitColors = ['#d9483b', '#e7c460', '#e88a2e', '#c2185b'];
      for (let i = 0; i < 10; i++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.11, 7, 6), mat(i % 2 ? fruitColors[1] : fruitColors[0]));
        s.position.set(-1.62 + (i % 5) * 0.17, 1.55, 0.0 + (i > 4 ? 0.2 : -0.02));
        stall.add(s);
      }
      for (let i = 0; i < 8; i++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.12, 7, 6), mat(i % 3 === 0 ? fruitColors[2] : fruitColors[3]));
        s.position.set(0.95 + (i % 4) * 0.2, 1.56, -0.04 + (i > 3 ? 0.18 : 0));
        stall.add(s);
      }
    }
    stall.traverse((o) => {
      if (o.isMesh && !o.userData.noShadow) { o.castShadow = true; o.receiveShadow = true; }
    });
    g.add(stall);

    // ---- corral ----
    {
      const wood = mat('#7d5a36');
      const floorTex = dirtTexture();
      floorTex.repeat.set(4, 4);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(11.2, 11.2), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 1, color: 0xcbb07f }));
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(-16, 0.03, 3);
      floor.receiveShadow = true;
      g.add(floor);

      const sides = [
        [[-21.5, -2.5], [-10.5, -2.5]],
        [[-10.5, -2.5], [-10.5, 1.2]],
        [[-10.5, 3.2], [-10.5, 8.5]],
        [[-10.5, 8.5], [-21.5, 8.5]],
        [[-21.5, 8.5], [-21.5, -2.5]],
      ];
      const postGeo = new THREE.BoxGeometry(0.16, 1.2, 0.16);
      const postPositions = [];
      for (const [[x0, z0], [x1, z1]] of sides) {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const n = Math.max(2, Math.round(len / 1.5));
        for (let i = 0; i <= n; i++) {
          const k = i / n;
          postPositions.push([x0 + (x1 - x0) * k, z0 + (z1 - z0) * k]);
        }
        const angle = Math.atan2(z1 - z0, x1 - x0);
        for (const y of [0.45, 0.88]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 0.07), wood);
          rail.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
          rail.rotation.y = -angle;
          g.add(rail);
        }
      }
      const postIM = new THREE.InstancedMesh(postGeo, wood, postPositions.length);
      const pm = new THREE.Object3D();
      postPositions.forEach(([x, z], i) => {
        pm.position.set(x, 0.6, z);
        pm.updateMatrix();
        postIM.setMatrixAt(i, pm.matrix);
      });
      postIM.instanceMatrix.needsUpdate = true;
      postIM.castShadow = true;
      g.add(postIM);
      for (const z of [1.2, 3.2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.0, 0.2), wood);
        post.position.set(-10.5, 1.0, z);
        g.add(post);
        post.castShadow = true;
      }
      const arch = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 2.3), wood);
      arch.position.set(-10.5, 2.05, 2.2);
      g.add(arch);
      const hayMat = mat('#d9b45c');
      for (const [x, z, r] of [[-19.9, 7.3, 0.2], [-19.3, 6.3, 0.9], [-20.4, 6.1, 1.5]]) {
        const bale = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.95, 10), hayMat);
        bale.rotation.z = Math.PI / 2;
        bale.rotation.y = r;
        bale.position.set(x, 0.5, z);
        bale.castShadow = true;
        g.add(bale);
      }
      const trough = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.42, 0.65), wood);
      trough.position.set(-15.4, 0.25, 7.6);
      g.add(trough);
      const troughWater = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.06, 0.45), mat('#4d9fc4', { roughness: 0.2, metalness: 0.2 }));
      troughWater.position.set(-15.4, 0.46, 7.6);
      g.add(troughWater);

      colliders.push({ type: 'rect', x: ox - 21.5, z: oz + 3, hw: 0.3, hd: 5.7 });
      colliders.push({ type: 'rect', x: ox - 16, z: oz - 2.5, hw: 5.7, hd: 0.3 });
      colliders.push({ type: 'rect', x: ox - 16, z: oz + 8.5, hw: 5.7, hd: 0.3 });
      colliders.push({ type: 'rect', x: ox - 10.5, z: oz - 0.65, hw: 0.3, hd: 2.05 });
      colliders.push({ type: 'rect', x: ox - 10.5, z: oz + 5.85, hw: 0.3, hd: 2.85 });
    }

    // ---- espantapájaros ----
    const scare = new THREE.Group();
    scare.position.set(5.9, 0, -5.9);
    {
      const wood = mat('#7d5a36');
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.3, 6), wood);
      pole.position.y = 1.15;
      scare.add(pole);
      const arms = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.1, 0.1), wood);
      arms.position.y = 1.65;
      scare.add(arms);
      const shirt = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.85, 0.4), mat('#b9573f'));
      shirt.position.y = 1.5;
      scare.add(shirt);
      for (const x of [-0.95, 0.95]) {
        const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.3), mat('#a94c36'));
        sleeve.position.set(x, 1.42, 0);
        sleeve.rotation.z = x > 0 ? -0.25 : 0.25;
        scare.add(sleeve);
      }
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), mat('#d9c08a'));
      head.position.y = 2.2;
      scare.add(head);
      for (const x of [-0.1, 0.1]) {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), mat('#2a2733'));
        e.position.set(x, 2.24, 0.27);
        scare.add(e);
      }
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.05, 14), mat('#d8b45c'));
      brim.position.y = 2.44;
      scare.add(brim);
      const crown = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.34, 10), mat('#d8b45c'));
      crown.position.y = 2.62;
      scare.add(crown);
    }
    shadows(scare, true, false);
    g.add(scare);
    world.scarecrows.push({ mesh: scare, phase: index * 1.7 });

    // ---- faroles ----
    const lampMat = new THREE.MeshStandardMaterial({ color: '#4a3a2c', emissive: new THREE.Color('#ffb45e'), emissiveIntensity: 0.15, roughness: 0.6 });
    for (const [lx, lz] of [[2.6, 16.3], [-2.6, 16.3], [2.9, -9.2], [-2.9, -9.2], [10.6, 1.6], [-9.7, -7.5]]) {
      const lg = new THREE.Group();
      lg.position.set(lx, 0, lz);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 2.5, 6), mat('#4a3a2c'));
      post.position.y = 1.25;
      lg.add(post);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.36, 0.3), lampMat);
      lamp.position.y = 2.62;
      lg.add(lamp);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.2, 6), mat('#3d3024'));
      cap.position.y = 2.9;
      lg.add(cap);
      const light = new THREE.PointLight(0xffb066, 0, 15, 2);
      light.position.set(0, 2.6, 0);
      lg.add(light);
      shadows(lg, true, false);
      g.add(lg);
      world.lanterns.push({ light, lamp });
    }

    colliders.push({ type: 'rect', x: ox - 15.5, z: oz - 13.5, hw: 4.3, hd: 2.9 });
    colliders.push({ type: 'rect', x: ox + 0, z: oz - 12.7, hw: 2.35, hd: 0.85 });

    world.colliders.push(...colliders);
    return { index, origin: [ox, oz], group: g, plots, discs, colliders };
  }

  for (let i = 0; i < 4; i++) world.lots.push(buildFarmLot(i, true));

  // ------------------------------------------------------------ la aldea
  const village = new THREE.Group();
  scene.add(village);
  {
    const cobble = cobbleTexture();
    cobble.anisotropy = maxAniso;
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(15, 48), new THREE.MeshStandardMaterial({ map: cobble, roughness: 0.95 }));
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = 0.05;
    plaza.receiveShadow = true;
    village.add(plaza);
    const ring = new THREE.Mesh(new THREE.RingGeometry(15, 15.7, 48), mat('#7f7767'));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.receiveShadow = true;
    village.add(ring);

    // fuente
    const stone = mat('#9c9384');
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.7, 0.75, 16), stone);
    basin.position.y = 0.37;
    village.add(basin);
    const waterMat = new THREE.MeshStandardMaterial({ color: '#31759d', roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.92 });
    const fw = new THREE.Mesh(new THREE.CircleGeometry(2.2, 24), waterMat);
    fw.rotation.x = -Math.PI / 2;
    fw.position.y = 0.72;
    village.add(fw);
    world.waterMeshes.push({ mesh: fw, baseY: 0.72, amp: 0.02 });
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 1.7, 10), stone);
    pillar.position.y = 1.5;
    village.add(pillar);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.5, 0.35, 12), stone);
    bowl.position.y = 2.45;
    village.add(bowl);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), mat('#e2b451'));
    ball.position.y = 3.0;
    village.add(ball);

    // puesto grande del mercado
    const stall = new THREE.Group();
    stall.position.set(0, 0, -10.5);
    {
      const wood = mat('#9a6b3f');
      const woodLight = mat('#c9955a');
      const counter = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.05, 1.2), wood);
      counter.position.y = 0.52;
      stall.add(counter);
      const top = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.16, 1.5), woodLight);
      top.position.y = 1.1;
      stall.add(top);
      for (const x of [-3.5, -1.2, 1.2, 3.5]) for (const z of [-0.6, 0.6]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 3.3, 6), wood);
        post.position.set(x, 1.65, z);
        stall.add(post);
      }
      const stripes = canvasTex(256, 64, (ctx, w, h) => {
        for (let i = 0; i < 10; i++) {
          ctx.fillStyle = i % 2 ? '#f3e6c8' : '#d9583f';
          ctx.fillRect((i * w) / 10, 0, w / 10 + 1, h);
        }
      });
      const canopy = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 4.0), new THREE.MeshStandardMaterial({ map: stripes, side: THREE.DoubleSide, roughness: 0.95 }));
      canopy.rotation.x = -Math.PI / 2 + 0.3;
      canopy.position.set(0, 3.55, 0.1);
      canopy.userData.noShadow = true;
      stall.add(canopy);
      const signTex = canvasTex(768, 180, (ctx, w, h) => {
        ctx.fillStyle = '#33251a';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#e2b451';
        ctx.lineWidth = 9;
        ctx.strokeRect(9, 9, w - 18, h - 18);
        ctx.fillStyle = '#f6eddc';
        ctx.font = 'bold 84px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('MERCADO DEL VALLE', w / 2, h / 2 + 6);
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.05), new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }));
      sign.position.set(0, 2.95, 1.35);
      stall.add(sign);
      const fruitColors = ['#d9483b', '#e7c460', '#e88a2e', '#c2185b'];
      for (let i = 0; i < 22; i++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.13, 7, 6), mat(fruitColors[i % 4]));
        s.position.set(-3.1 + (i % 11) * 0.6, 1.62, i > 10 ? 0.25 : -0.15);
        stall.add(s);
      }
      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.5, 0.7), woodLight);
      crate.position.set(-4.2, 0.25, 1.3);
      stall.add(crate);
      const crate2 = crate.clone();
      crate2.position.set(4.3, 0.25, 1.2);
      stall.add(crate2);
    }
    stall.traverse((o) => {
      if (o.isMesh && !o.userData.noShadow) { o.castShadow = true; o.receiveShadow = true; }
    });
    village.add(stall);
    world.colliders.push({ type: 'rect', x: 0, z: -10.5, hw: 3.7, hd: 0.95 });
    world.colliders.push({ type: 'circle', x: 0, z: 0, r: 2.8 });

    // cartelera
    const board = new THREE.Group();
    board.position.set(11, 0, 5);
    board.rotation.y = -0.6;
    {
      const wood = mat('#6b4728');
      for (const x of [-1.1, 1.1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 2.4, 6), wood);
        post.position.set(x, 1.2, 0);
        board.add(post);
      }
      const panel = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.4, 0.12), mat('#b48a5a'));
      panel.position.y = 2.0;
      board.add(panel);
      const tex = canvasTex(512, 256, (ctx, w, h) => {
        ctx.fillStyle = '#f1e2c2';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#3a2a1c';
        ctx.font = 'bold 56px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText('CARTELERA', w / 2, 74);
        ctx.font = '36px Georgia, serif';
        ctx.fillText('Comparte el valle', w / 2, 140);
        ctx.fillText('con tus amigos', w / 2, 186);
        ctx.fillStyle = '#d9583f';
        ctx.fillRect(60, 200, w - 120, 10);
      });
      const paper = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshBasicMaterial({ map: tex }));
      paper.position.set(0, 2.0, 0.08);
      board.add(paper);
    }
    shadows(board, true, false);
    village.add(board);

    // bancos y faroles de la plaza
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const bx = Math.cos(a) * 11.5;
      const bz = Math.sin(a) * 11.5;
      const bench = new THREE.Group();
      bench.position.set(bx, 0, bz);
      bench.rotation.y = -a + Math.PI / 2;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 0.6), mat('#9a6b3f'));
      seat.position.y = 0.55;
      bench.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.5, 0.1), mat('#9a6b3f'));
      back.position.set(0, 0.85, -0.28);
      bench.add(back);
      for (const x of [-0.9, 0.9]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.55, 0.5), mat('#6b4728'));
        leg.position.set(x, 0.28, 0);
        bench.add(leg);
      }
      shadows(bench, true, true);
      village.add(bench);
    }

    const lampMat2 = new THREE.MeshStandardMaterial({ color: '#4a3a2c', emissive: new THREE.Color('#ffb45e'), emissiveIntensity: 0.15, roughness: 0.6 });
    for (const [lx, lz] of [[10, 10], [-10, 10], [10, -10], [-10, -10]]) {
      const lg = new THREE.Group();
      lg.position.set(lx, 0, lz);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 3.0, 6), mat('#4a3a2c'));
      post.position.y = 1.5;
      lg.add(post);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 0.36), lampMat2);
      lamp.position.y = 3.15;
      lg.add(lamp);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.24, 6), mat('#3d3024'));
      cap.position.y = 3.47;
      lg.add(cap);
      const light = new THREE.PointLight(0xffb066, 0, 18, 2);
      light.position.set(0, 3.1, 0);
      lg.add(light);
      shadows(lg, true, false);
      village.add(lg);
      world.lanterns.push({ light, lamp });
    }

    // molino de viento junto a la plaza
    const windmill = new THREE.Group();
    windmill.position.set(25, 0, -19);
    windmill.rotation.y = 0.72;
    {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 3.0, 11, 8), mat('#e8d8b8', { flat: true }));
      tower.position.y = 5.5;
      windmill.add(tower);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.4, 8), mat('#7d5a36'));
      band.position.y = 4.2;
      windmill.add(band);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(2.45, 2.4, 8), mat('#a9482f'));
      cap.position.y = 12.1;
      windmill.add(cap);
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.0, 0.25), mat('#6b4728'));
      door.position.set(0, 1.05, 2.9);
      windmill.add(door);
      const blades = new THREE.Group();
      blades.position.set(0, 10.6, 2.2);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.7, 8), mat('#5c4028'));
      hub.rotation.x = Math.PI / 2;
      blades.add(hub);
      for (let i = 0; i < 4; i++) {
        const arm = new THREE.Group();
        arm.rotation.z = (i * Math.PI) / 2;
        const spar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 6.0, 0.14), mat('#5c4028'));
        spar.position.y = 3.0;
        arm.add(spar);
        const sail = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 4.3), new THREE.MeshStandardMaterial({ color: '#f1e4c6', side: THREE.DoubleSide, roughness: 1 }));
        sail.position.set(0.52, 3.35, 0.03);
        arm.add(sail);
        blades.add(arm);
      }
      windmill.add(blades);
      world.windmillBlades = blades;
    }
    shadows(windmill, true, false);
    village.add(windmill);
    world.colliders.push({ type: 'circle', x: 25, z: -19, r: 3.3 });
  }

  // caminos: de cada granja a la plaza, y de la plaza al lago
  for (const [ox, oz] of LAYOUT.lots) {
    const sx = ox;
    const sz = oz + (oz > 0 ? 18 : 18);
    const start = new THREE.Vector2(sx, sz);
    const dir = new THREE.Vector2(-sx, -sz).normalize();
    const end = dir.clone().multiplyScalar(15.5);
    addPath(scene, start.x, start.y, end.x, end.y, 3.0);
  }
  addPath(scene, 0, 16, 0, 92, 3.4);

  // ------------------------------------------------------------ el lago
  {
    const lake = LAYOUT.lake;
    const waterMat = new THREE.MeshStandardMaterial({ color: '#31759d', roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.92 });
    world.waterMat = waterMat;
    const water = new THREE.Mesh(new THREE.CircleGeometry(lake.r, 48), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(lake.x, 0.09, lake.z);
    scene.add(water);
    world.water = water;
    world.waterMeshes.push({ mesh: water, baseY: 0.09, amp: 0.03 });

    const bank = new THREE.Mesh(new THREE.RingGeometry(lake.r - 0.5, lake.r + 1.6, 48), mat('#c9b489'));
    bank.rotation.x = -Math.PI / 2;
    bank.position.set(lake.x, 0.06, lake.z);
    bank.receiveShadow = true;
    scene.add(bank);

    // muelle
    const dock = new THREE.Group();
    dock.position.set(lake.x, 0, lake.z - lake.r + 1.2);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 7), mat('#9a6b3f'));
    deck.position.set(0, 0.55, 3.2);
    dock.add(deck);
    for (const [x, z] of [[-1.0, 1.2], [1.0, 1.2], [-1.0, 5.2], [1.0, 5.2]]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.1, 6), mat('#6b4728'));
      p.position.set(x, 0.3, z);
      dock.add(p);
    }
    shadows(dock, true, true);
    scene.add(dock);

    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * (lake.r - 3);
      const pad = new THREE.Mesh(new THREE.CircleGeometry(0.4 + Math.random() * 0.3, 9), mat('#5e9a54'));
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(lake.x + Math.cos(a) * r, 0.105, lake.z + Math.sin(a) * r);
      scene.add(pad);
    }
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + Math.random() * 0.2;
      const r = lake.r + 0.4 + Math.random() * 0.8;
      for (let k = 0; k < 3; k++) {
        const h = 1.0 + Math.random() * 1.0;
        const reed = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, h, 5), mat('#6d8a44'));
        reed.position.set(lake.x + Math.cos(a) * r + (k - 1) * 0.2, h / 2 + 0.05, lake.z + Math.sin(a) * r + (k - 1) * 0.12);
        reed.rotation.z = (Math.random() - 0.5) * 0.15;
        scene.add(reed);
        if (k === 1) {
          const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.2, 3, 5), mat('#7a5230'));
          head.position.set(reed.position.x, h + 0.1, reed.position.z);
          scene.add(head);
        }
      }
    }
    world.colliders.push({ type: 'circle', x: lake.x, z: lake.z, r: lake.r - 0.3 });
  }

  // ------------------------------------------------- zona bloqueada para vegetación
  const roadSegs = [];
  for (const [ox, oz] of LAYOUT.lots) {
    const start = new THREE.Vector2(ox, oz + 18);
    const end = new THREE.Vector2(-ox, -oz).normalize().multiplyScalar(15.5);
    roadSegs.push([start.x, start.y, end.x, end.y]);
  }
  roadSegs.push([0, 16, 0, 92]);

  function distToSeg(px, pz, x1, z1, x2, z2) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const l2 = dx * dx + dz * dz || 1;
    let t = ((px - x1) * dx + (pz - z1) * dz) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
  }

  function blocked(x, z) {
    if (Math.hypot(x, z) < 22) return true;
    for (const [ox, oz] of LAYOUT.lots) {
      if (Math.abs(x - ox) < 25 && Math.abs(z - oz) < 24) return true;
    }
    if (Math.hypot(x - LAYOUT.lake.x, z - LAYOUT.lake.z) < LAYOUT.lake.r + 4) return true;
    for (const [x1, z1, x2, z2] of roadSegs) {
      if (distToSeg(x, z, x1, z1, x2, z2) < 3.0) return true;
    }
    return false;
  }
  world.blocked = blocked;

  // ---------------------------------------------------- pinos (instanciados)
  {
    const PINE_COUNT = Math.max(20, Q.pines);
    const trunkGeo = new THREE.CylinderGeometry(0.2, 0.3, 2.0, 6);
    trunkGeo.translate(0, 1.0, 0);
    const tierGeo = [[2.4, 2.3, 2.1], [1.85, 2.2, 3.4], [1.25, 2.0, 4.6]].map(([r, h, y]) => {
      const g = new THREE.ConeGeometry(r, h, 7);
      g.translate(0, y, 0);
      return g;
    });
    const trunkIM = new THREE.InstancedMesh(trunkGeo, mat('#5d4128'), PINE_COUNT);
    const tierIMs = tierGeo.map((g, i) => new THREE.InstancedMesh(g, mat(['#2f6b45', '#39794e', '#2a6040'][i]), PINE_COUNT));
    const dm = new THREE.Object3D();
    let placed = 0;
    let tries = 0;
    while (placed < PINE_COUNT && tries < 9000) {
      tries++;
      const a = Math.random() * Math.PI * 2;
      const r = 26 + Math.pow(Math.random(), 0.75) * 118;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (blocked(x, z)) continue;
      if (Math.hypot(x - 25, z + 19) < 6) continue;
      dm.position.set(x, terrainHeight(x, z) - 0.25, z);
      dm.rotation.set(0, Math.random() * 6, 0);
      dm.scale.setScalar(0.9 + Math.random() * 1.0);
      dm.updateMatrix();
      trunkIM.setMatrixAt(placed, dm.matrix);
      for (const im of tierIMs) im.setMatrixAt(placed, dm.matrix);
      placed++;
    }
    for (const im of [trunkIM, ...tierIMs]) {
      im.count = placed;
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true;
      scene.add(im);
    }
  }

  // árboles frondosos sueltos
  for (const [x, z, s, tint] of [
    [-11, -22, 1.1, '#5b9a4a'], [11, -22, 1.15, '#6aa64e'], [24, 8, 1.05, '#5b9a4a'],
    [-24, 8, 1.1, '#6aa64e'], [16, 22, 1.0, '#5b9a4a'], [-16, 22, 1.05, '#4f8f44'],
    [90, 4, 1.2, '#5b9a4a'], [-92, -6, 1.15, '#6aa64e'], [8, 76, 1.0, '#5b9a4a'], [-8, 76, 1.05, '#4f8f44'],
    [-8, -90, 1.1, '#5b9a4a'], [90, -88, 1.1, '#6aa64e'],
  ]) {
    const t = buildBroadleaf(s, tint);
    t.position.set(x, 0, z);
    t.rotation.y = Math.random() * 6;
    scene.add(t);
  }

  // rocas
  for (let i = 0; i < Math.max(0, Q.rocks); i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 20 + Math.random() * 120;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (blocked(x, z)) continue;
    const rock = buildRock(0.6 + Math.random() * 1.6);
    rock.position.set(x, terrainHeight(x, z) + 0.25, z);
    scene.add(rock);
  }

  // hierba y flores instanciadas
  const tuftGeo = new THREE.ConeGeometry(0.07, 0.42, 4);
  tuftGeo.translate(0, 0.21, 0);
  const TUFT_MAX = Math.max(100, Q.tufts);
  const tufts = new THREE.InstancedMesh(tuftGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), TUFT_MAX);
  const dummy = new THREE.Object3D();
  const tuftColors = ['#66a851', '#5a9a48', '#70b25a', '#4f8c40'];
  let placed = 0;
  let guard = 0;
  while (placed < TUFT_MAX && guard < 16000) {
    guard++;
    const a = Math.random() * Math.PI * 2;
    const r = 6 + Math.pow(Math.random(), 0.6) * 136;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (blocked(x, z)) continue;
    const h = terrainHeight(x, z);
    dummy.position.set(x, h, z);
    dummy.rotation.set(0, Math.random() * Math.PI, 0);
    const s = 0.7 + Math.random() * 1.2;
    dummy.scale.set(s, s * (0.8 + Math.random() * 0.7), s);
    dummy.updateMatrix();
    tufts.setMatrixAt(placed, dummy.matrix);
    tufts.setColorAt(placed, new THREE.Color(tuftColors[Math.floor(Math.random() * tuftColors.length)]));
    placed++;
  }
  tufts.count = placed;
  tufts.instanceMatrix.needsUpdate = true;
  if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
  tufts.receiveShadow = true;
  scene.add(tufts);

  const FLOWER_MAX = Math.max(40, Q.flowers);
  const flowers = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true }), FLOWER_MAX);
  const flowerColors = ['#fbf3dc', '#f7d154', '#f2a0b8', '#b896e0', '#fbf3dc'];
  placed = 0;
  guard = 0;
  while (placed < FLOWER_MAX && guard < 8000) {
    guard++;
    const a = Math.random() * Math.PI * 2;
    const r = 7 + Math.pow(Math.random(), 0.6) * 120;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (blocked(x, z)) continue;
    dummy.position.set(x, terrainHeight(x, z) + 0.12, z);
    dummy.rotation.set(0, Math.random() * 3, 0);
    dummy.scale.setScalar(0.8 + Math.random() * 0.6);
    dummy.updateMatrix();
    flowers.setMatrixAt(placed, dummy.matrix);
    flowers.setColorAt(placed, new THREE.Color(flowerColors[Math.floor(Math.random() * flowerColors.length)]));
    placed++;
  }
  flowers.count = placed;
  flowers.instanceMatrix.needsUpdate = true;
  if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
  scene.add(flowers);

  // luciérnagas (siguen al jugador)
  const flyCount = 80;
  const flyPos = new Float32Array(flyCount * 3);
  const flyBase = [];
  for (let i = 0; i < flyCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 3 + Math.random() * 22;
    flyBase.push([Math.cos(a) * r, 0.6 + Math.random() * 2.0, Math.sin(a) * r, Math.random() * 6.28, 0.5 + Math.random()]);
  }
  const flyGeo = new THREE.BufferGeometry();
  flyGeo.setAttribute('position', new THREE.BufferAttribute(flyPos, 3));
  const flyMat = new THREE.PointsMaterial({ color: 0xffe98a, size: 0.55, map: dotTex, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const fireflies = new THREE.Points(flyGeo, flyMat);
  fireflies.frustumCulled = false;
  scene.add(fireflies);

  // ------------------------------------------------------------------ día
  const sunColorLow = new THREE.Color('#ff9e5c');
  const sunColorHigh = new THREE.Color('#fff3d8');
  const cloudTint = new THREE.Color();
  const waterDay = new THREE.Color('#31759d');
  const waterNight = new THREE.Color('#152a4a');

  world.setFocus = (x, z) => {
    world.fx = x;
    world.fz = z;
  };

  world.applySky = (t) => {
    const { top, bottom } = sampleSky(t);
    skyUniforms.top.value.copy(top);
    skyUniforms.bottom.value.copy(bottom);

    const a = (t - 0.25) * Math.PI * 2;
    const elev = Math.sin(a);
    const dir = new THREE.Vector3(Math.cos(a) * 90, elev * 90, 42).normalize();
    skyUniforms.sunDir.value.copy(dir);

    const warmth = 1 - THREE.MathUtils.smoothstep(elev, 0.05, 0.45);
    skyUniforms.sunColor.value.copy(sunColorLow).lerp(sunColorHigh, 1 - warmth);
    skyUniforms.sunI.value = THREE.MathUtils.smoothstep(elev, -0.18, 0.08);

    const day = THREE.MathUtils.smoothstep(elev, -0.08, 0.22);
    const night = 1 - day;
    const twilight = 1 - THREE.MathUtils.smoothstep(Math.abs(elev), 0.05, 0.42);

    sun.target.position.set(world.fx, 0, world.fz);
    sun.position.copy(dir).multiplyScalar(120).add(sun.target.position);
    sun.intensity = 2.9 * THREE.MathUtils.smoothstep(elev, -0.04, 0.18);
    sun.color.copy(sunColorLow).lerp(sunColorHigh, 1 - warmth);

    moon.target.position.set(world.fx, 0, world.fz);
    moon.position.set(-dir.x, -dir.y, dir.z * 0.5 + 0.5).normalize().multiplyScalar(120).add(moon.target.position);
    moon.intensity = 0.55 * (1 - THREE.MathUtils.smoothstep(elev, -0.16, 0.04));
    moon.color.set('#9db4ff');

    hemi.intensity = 0.22 + 0.6 * day + 0.85 * twilight;
    hemi.color.copy(top).lerp(new THREE.Color('#ffe1c0'), twilight * 0.7).lerp(new THREE.Color('#cfe6ff'), 0.25);
    hemi.groundColor.set('#36441f');

    scene.fog.color.copy(bottom);
    scene.fog.near = 60;
    scene.fog.far = 330;

    starMat.opacity = night * 0.95;
    cloudTint.set('#ffffff').lerp(bottom, 0.55);
    cloudMat.color.copy(cloudTint).lerp(new THREE.Color('#2c3a5c'), night * 0.75);
    cloudMat.opacity = 0.92 - night * 0.25;

    for (const wm of world.windowMats) wm.emissiveIntensity = 0.15 + 1.9 * night;
    for (const { lamp } of world.lanterns) lamp.material.emissiveIntensity = 0.15 + 1.8 * night;
    for (const { light } of world.lanterns) light.intensity = 15 * night;
    if (world.waterMat) world.waterMat.color.copy(waterDay).lerp(waterNight, night * 0.85);

    flyMat.opacity = night * 0.95;
    fireflies.visible = night > 0.05;
    world.nightFactor = night;
  };

  world.update = (dt, elapsed) => {
    for (const c of world.clouds) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 240) c.position.x = -240;
    }
    if (world.windmillBlades) world.windmillBlades.rotation.z += dt * 0.55;
    for (const w of world.waterMeshes) {
      w.mesh.position.y = w.baseY + Math.sin(elapsed * 0.9) * w.amp;
    }
    for (const s of world.scarecrows) {
      s.mesh.rotation.z = Math.sin(elapsed * 1.1 + s.phase) * 0.035;
    }
    for (const s of world.smokes) {
      const k = (elapsed * 0.16 + s.phase) % 1;
      s.mesh.visible = true;
      s.mesh.position.set(s.baseX + Math.sin((k + s.phase) * 9) * 0.5, s.top + k * 4.2, s.baseZ + Math.cos(k * 7) * 0.3);
      s.mesh.scale.setScalar(0.5 + k * 2.2);
      s.mesh.material.opacity = 0.32 * (1 - k);
    }
    if (fireflies.visible) {
      const pos = fireflies.geometry.attributes.position;
      for (let i = 0; i < flyBase.length; i++) {
        const [bx, y, bz, ph, sp] = flyBase[i];
        pos.setXYZ(
          i,
          world.fx + bx + Math.sin(elapsed * sp * 0.5 + ph) * 1.6,
          y + Math.sin(elapsed * sp * 0.9 + ph * 2) * 0.5,
          world.fz + bz + Math.cos(elapsed * sp * 0.4 + ph * 1.3) * 1.6
        );
      }
      pos.needsUpdate = true;
    }
    for (let i = 0; i < world.lanterns.length; i++) {
      const l = world.lanterns[i].light;
      if (l.intensity > 0) l.intensity *= 0.9 + Math.sin(elapsed * 6 + i * 2.3) * 0.08;
    }
  };

  world.terrainHeight = terrainHeight;
  world.soilDryMat = soilDryMat;
  world.soilWetMat = soilWetMat;
  world.LOT = LOT;
  return world;
}
