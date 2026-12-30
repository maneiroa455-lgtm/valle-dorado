// Valle Dorado — modelos low-poly hechos con primitivas de three.js (sin assets externos).

import * as THREE from 'three';

const matCache = new Map();

export function mat(color, opts = {}) {
  const rough = opts.roughness ?? 0.86;
  const metal = opts.metalness ?? 0;
  const flat = opts.flat ?? true;
  const key = [color, rough, metal, flat, opts.emissive ?? '', opts.emissiveIntensity ?? 0, opts.transparent ?? false, opts.opacity ?? 1].join('|');
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: rough,
      metalness: metal,
      flatShading: flat,
      transparent: !!opts.transparent,
      opacity: opts.opacity ?? 1,
    });
    if (opts.emissive) {
      m.emissive = new THREE.Color(opts.emissive);
      m.emissiveIntensity = opts.emissiveIntensity ?? 1;
    }
    matCache.set(key, m);
  }
  return m;
}

export function shadows(obj, cast = true, receive = false) {
  obj.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return obj;
}

export function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.isMesh && o.geometry) o.geometry.dispose();
  });
}

// ------------------------------------------------------------------ granjero

export function buildFarmer(opts = {}) {
  const root = new THREE.Group();
  const skin = mat(opts.skin || '#f0c69d');
  const shirt = mat(opts.shirt || '#cf5137');
  const denim = mat(opts.denim || '#3f628f');
  const straw = mat(opts.straw || '#e8b954');
  const dark = mat('#28262f');
  const boot = mat('#5a3a26');

  const body = new THREE.Group();
  body.position.y = 0.9;
  root.add(body);

  // piernas
  const legGeo = new THREE.CapsuleGeometry(0.12, 0.62, 4, 10);
  const mkLeg = (x) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, 0);
    const m = new THREE.Mesh(legGeo, denim);
    m.position.y = -0.44;
    pivot.add(m);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.15, 0.36), boot);
    b.position.set(0, -0.82, 0.06);
    pivot.add(b);
    body.add(pivot);
    return pivot;
  };
  const legL = mkLeg(-0.14);
  const legR = mkLeg(0.14);

  // torso
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.44, 4, 12), shirt);
  torso.position.y = 0.5;
  body.add(torso);

  const bib = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.46), denim);
  bib.position.set(0, 0.44, 0);
  body.add(bib);
  const strapGeo = new THREE.BoxGeometry(0.07, 0.3, 0.05);
  for (const x of [-0.15, 0.15]) {
    const strap = new THREE.Mesh(strapGeo, denim);
    strap.position.set(x, 0.72, 0.2);
    strap.rotation.x = 0.25;
    body.add(strap);
  }
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.275, 0.275, 0.075, 14), boot);
  belt.position.y = 0.25;
  body.add(belt);

  // brazos
  const armGeo = new THREE.CapsuleGeometry(0.09, 0.36, 4, 8);
  const mkArm = (x) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.78, 0);
    const m = new THREE.Mesh(armGeo, shirt);
    m.position.y = -0.27;
    pivot.add(m);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), skin);
    hand.position.y = -0.54;
    pivot.add(hand);
    body.add(pivot);
    return pivot;
  };
  const armL = mkArm(-0.34);
  const armR = mkArm(0.34);

  // cabeza
  const head = new THREE.Group();
  head.position.y = 1.2;
  body.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.235, 18, 14), skin);
  head.add(skull);
  const eyeGeo = new THREE.SphereGeometry(0.036, 8, 8);
  for (const x of [-0.085, 0.085]) {
    const eye = new THREE.Mesh(eyeGeo, dark);
    eye.position.set(x, 0.02, 0.205);
    head.add(eye);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), mat('#e0a57c'));
  nose.position.set(0, -0.03, 0.235);
  head.add(nose);

  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.45, 0.055, 18), straw);
  brim.position.y = 0.18;
  head.add(brim);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.3, 14), straw);
  crown.position.y = 0.34;
  head.add(crown);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.06, 14), shirt);
  band.position.y = 0.22;
  head.add(band);

  shadows(root, true, false);
  root.scale.setScalar(0.88);

  return { group: root, parts: { body, legL, legR, armL, armR, head } };
}

// ------------------------------------------------------------- cultivos 3D

const cropGeoCache = new Map();
function cached(geoKey, make) {
  let g = cropGeoCache.get(geoKey);
  if (!g) {
    g = make();
    cropGeoCache.set(geoKey, g);
  }
  return g;
}

export function buildCrop(kind, stage, def = {}) {
  const g = new THREE.Group();
  const leafColor = def.leaf || '#6ba552';
  const fruitColor = def.color || '#e7c76a';
  const leaf = mat(leafColor);
  const fruitMat = mat(fruitColor);

  if (kind === 'trigo') {
    const n = stage === 0 ? 7 : 14;
    const h = stage === 0 ? 0.24 : stage === 1 ? 0.52 : 0.86;
    const col = stage === 2 ? mat('#e7c460') : stage === 1 ? mat('#b7c25c') : mat('#7fae55');
    const geo = cached('trigo' + h, () => new THREE.ConeGeometry(0.03, h, 5));
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, col);
      const a = (i / n) * Math.PI * 2 + i * 0.7;
      const r = 0.16 + (i % 3) * 0.17;
      m.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
      m.rotation.set((i % 5 - 2) * 0.06, 0, (i % 3 - 1) * 0.12);
      g.add(m);
    }
    if (stage === 2) {
      const head = cached('trigoHead', () => new THREE.SphereGeometry(0.055, 6, 6));
      for (let i = 0; i < 6; i++) {
        const m = new THREE.Mesh(head, mat('#f3d877'));
        const a = (i / 6) * Math.PI * 2;
        m.position.set(Math.cos(a) * 0.42, h + 0.02, Math.sin(a) * 0.42);
        m.scale.set(1, 1.9, 1);
        g.add(m);
      }
    }
  } else if (kind === 'maiz') {
    const h = stage === 0 ? 0.26 : stage === 1 ? 0.95 : 1.6;
    const stalk = new THREE.Mesh(cached('maizStalk' + h, () => new THREE.CylinderGeometry(0.045, 0.06, h, 6)), leaf);
    stalk.position.y = h / 2;
    g.add(stalk);
    const leafGeo = cached('maizLeaf', () => new THREE.BoxGeometry(0.62, 0.025, 0.16));
    const leaves = stage === 0 ? 2 : 5;
    for (let i = 0; i < leaves; i++) {
      const m = new THREE.Mesh(leafGeo, leaf);
      const y = 0.14 + (i / leaves) * h * 0.85;
      const a = i * 2.1;
      m.position.set(Math.cos(a) * 0.24, y, Math.sin(a) * 0.24);
      m.rotation.y = -a;
      m.rotation.z = 0.5 - (i % 2) * 0.15;
      m.userData.leaf = true;
      g.add(m);
    }
    if (stage === 2) {
      const cobGeo = cached('maizCob', () => new THREE.CapsuleGeometry(0.055, 0.16, 3, 6));
      const cobMat = mat('#f2d15c');
      for (let i = 0; i < 3; i++) {
        const c = new THREE.Mesh(cobGeo, cobMat);
        const a = i * 2.1 + 0.4;
        c.position.set(Math.cos(a) * 0.13, 0.7 + i * 0.25, Math.sin(a) * 0.13);
        c.rotation.z = 0.35;
        g.add(c);
      }
    }
  } else if (kind === 'tomate') {
    const r = stage === 0 ? 0.16 : stage === 1 ? 0.34 : 0.46;
    const bush = new THREE.Mesh(cached('tomBush' + r, () => new THREE.IcosahedronGeometry(r, 1)), leaf);
    bush.position.y = r * 0.95;
    bush.scale.set(1.1, 0.9, 1.1);
    g.add(bush);
    const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.15, 5), mat('#8a6a45'));
    stake.position.set(0, 0.55, -0.12);
    g.add(stake);
    if (stage === 2) {
      const tGeo = cached('tomFruit', () => new THREE.SphereGeometry(0.1, 8, 6));
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05;
        const t = new THREE.Mesh(tGeo, fruitMat);
        t.position.set(Math.cos(a) * 0.36, 0.32 + (i % 2) * 0.26, Math.sin(a) * 0.36);
        g.add(t);
      }
    }
  } else if (kind === 'calabaza') {
    const leafGeo = cached('calLeaf', () => new THREE.CircleGeometry(0.3, 7));
    const leafMat = mat(leafColor, { flat: true });
    const nl = stage === 0 ? 2 : stage === 1 ? 4 : 6;
    for (let i = 0; i < nl; i++) {
      const m = new THREE.Mesh(leafGeo, leafMat);
      const a = (i / nl) * Math.PI * 2;
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = a;
      m.position.set(Math.cos(a) * 0.5, 0.07 + (i % 2) * 0.03, Math.sin(a) * 0.5);
      g.add(m);
    }
    if (stage === 1) {
      const small = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), mat('#7aa04f'));
      small.position.y = 0.16;
      small.scale.set(1, 0.75, 1);
      g.add(small);
    } else if (stage === 2) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 7), fruitMat);
      p.position.y = 0.32;
      p.scale.set(1.1, 0.78, 1.1);
      g.add(p);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.14, 5), mat('#59763c'));
      stem.position.y = 0.6;
      g.add(stem);
    }
  } else if (kind === 'manzano' || kind === 'cerezo') {
    const isCherry = kind === 'cerezo';
    const trunkMat = mat('#6b4a2f');
    if (stage === 0) {
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.55, 6), trunkMat);
      tr.position.y = 0.28;
      g.add(tr);
      const lf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), leaf);
      lf.position.set(0.05, 0.56, 0);
      g.add(lf);
      const lf2 = lf.clone();
      lf2.position.set(-0.12, 0.46, 0.06);
      lf2.scale.setScalar(0.8);
      g.add(lf2);
    } else {
      const th = stage === 1 ? 1.15 : 1.65;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.15, th, 7), trunkMat);
      trunk.position.y = th / 2;
      g.add(trunk);
      const blobs = [
        [0, th + 0.42, 0, 0.8],
        [0.52, th + 0.16, 0.18, 0.56],
        [-0.5, th + 0.18, -0.16, 0.58],
        [0.1, th + 0.2, 0.5, 0.52],
        [-0.12, th + 0.26, -0.48, 0.54],
      ];
      const kb = stage === 1 ? 0.78 : 1;
      for (const [x, y, z, r] of blobs) {
        const m = new THREE.Mesh(cached('canopy' + r.toFixed(2), () => new THREE.IcosahedronGeometry(r, 1)), leaf);
        m.position.set(x * kb, y - (1 - kb) * 0.3, z * kb);
        m.scale.setScalar(kb);
        g.add(m);
      }
      if (stage === 2 && def.fruiting !== false) {
        const fGeo = cached('fruitBall' + (isCherry ? 'c' : 'm'), () => new THREE.SphereGeometry(isCherry ? 0.075 : 0.1, 8, 6));
        const pts = [
          [0.42, th + 0.5, 0.52], [-0.32, th + 0.55, 0.62], [0.1, th + 0.2, 0.86],
          [-0.62, th + 0.3, 0.42], [0.72, th + 0.25, 0.1], [-0.2, th + 0.85, 0.5],
          [0.3, th + 0.72, -0.62],
        ];
        for (const [x, y, z] of pts) {
          const f = new THREE.Mesh(fGeo, fruitMat);
          f.position.set(x * kb, y, z * kb);
          g.add(f);
        }
      }
    }
  } else if (kind === 'decor') {
    // brote decorativo para macetas
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 6), leaf);
    m.position.y = 0.15;
    g.add(m);
  }

  shadows(g, true, false);
  g.userData.kind = kind;
  g.userData.stage = stage;
  return g;
}

// ----------------------------------------------------------------- animales

function makeLeg(root, x, z, top, len, r, color) {
  const pivot = new THREE.Group();
  pivot.position.set(x, top, z);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.9, len, 6), color);
  m.position.y = -len / 2;
  pivot.add(m);
  root.add(pivot);
  return pivot;
}

export function buildAnimal(kind) {
  const g = new THREE.Group();
  const legs = [];
  let head = null;

  if (kind === 'vaca') {
    const white = mat('#f2ecdf');
    const black = mat('#3b3735');
    const pink = mat('#e8b3a6');
    const horn = mat('#eadfc6');
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.9, 1.6), white);
    body.position.y = 1.1;
    g.add(body);
    const patchGeo = new THREE.BoxGeometry(0.03, 0.55, 0.6);
    for (const [sx, py, pz] of [[1, 1.22, 0.32], [-1, 1.02, -0.3], [1, 0.88, -0.42], [-1, 1.3, 0.42]]) {
      const p = new THREE.Mesh(patchGeo, black);
      p.position.set(sx * 0.44, py, pz);
      g.add(p);
    }
    head = new THREE.Group();
    head.position.set(0, 1.38, 0.95);
    const skull = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.52, 0.56), white);
    head.add(skull);
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.26, 0.22), pink);
    muzzle.position.set(0, -0.12, 0.34);
    head.add(muzzle);
    for (const x of [-0.17, 0.17]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), black);
      eye.position.set(x, 0.1, 0.29);
      head.add(eye);
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.12), white);
      ear.position.set(x * 2, 0.16, 0);
      ear.rotation.z = x > 0 ? -0.3 : 0.3;
      head.add(ear);
      const h = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.24, 6), horn);
      h.position.set(x * 0.7, 0.34, 0.02);
      h.rotation.z = x > 0 ? -0.35 : 0.35;
      head.add(h);
    }
    g.add(head);
    legs.push(makeLeg(g, -0.32, 0.55, 0.72, 0.74, 0.09, white));
    legs.push(makeLeg(g, 0.32, 0.55, 0.72, 0.74, 0.09, white));
    legs.push(makeLeg(g, -0.32, -0.55, 0.72, 0.74, 0.09, white));
    legs.push(makeLeg(g, 0.32, -0.55, 0.72, 0.74, 0.09, white));
    const udder = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 6), pink);
    udder.position.set(0, 0.68, -0.3);
    g.add(udder);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.02, 0.7, 5), white);
    tail.position.set(0, 1.1, -0.86);
    tail.rotation.x = -0.25;
    g.add(tail);
    const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), black);
    tuft.position.set(0, 0.78, -0.95);
    g.add(tuft);
  } else if (kind === 'gallina') {
    const white = mat('#f6f1e6');
    const red = mat('#d8422f');
    const orange = mat('#e79b33');
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 9), white);
    body.scale.set(1, 0.92, 1.18);
    body.position.y = 0.52;
    g.add(body);
    head = new THREE.Group();
    head.position.set(0, 0.82, 0.26);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), white);
    head.add(skull);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 6), orange);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, -0.01, 0.19);
    head.add(beak);
    const comb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.16), red);
    comb.position.set(0, 0.16, 0.02);
    head.add(comb);
    const wattle = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), red);
    wattle.position.set(0, -0.1, 0.14);
    head.add(wattle);
    for (const x of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), mat('#241f1a'));
      eye.position.set(x, 0.04, 0.14);
      head.add(eye);
    }
    g.add(head);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.36, 7), white);
    tail.position.set(0, 0.68, -0.34);
    tail.rotation.x = -0.75;
    g.add(tail);
    for (const x of [-0.27, 0.27]) {
      const wing = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), mat('#ebe5d6'));
      wing.scale.set(0.35, 0.8, 1);
      wing.position.set(x, 0.52, 0);
      g.add(wing);
    }
    legs.push(makeLeg(g, -0.09, 0.02, 0.3, 0.3, 0.022, orange));
    legs.push(makeLeg(g, 0.09, 0.02, 0.3, 0.3, 0.022, orange));
  } else if (kind === 'cabra') {
    const tan = mat('#d8c3a0');
    const dark = mat('#6b5640');
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.54, 1.1), tan);
    body.position.y = 0.86;
    g.add(body);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.5), dark);
    back.position.set(0, 1.15, -0.1);
    g.add(back);
    head = new THREE.Group();
    head.position.set(0, 1.2, 0.66);
    const skull = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.44), tan);
    head.add(skull);
    const beard = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 5), dark);
    beard.position.set(0, -0.26, 0.12);
    beard.rotation.x = Math.PI;
    head.add(beard);
    for (const x of [-0.09, 0.09]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.3, 6), mat('#cbb58f'));
      horn.position.set(x, 0.28, -0.04);
      horn.rotation.x = -0.55;
      head.add(horn);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), mat('#241f1a'));
      eye.position.set(x, 0.04, 0.22);
      head.add(eye);
    }
    for (const x of [-0.22, 0.22]) {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.1), dark);
      ear.position.set(x, 0.1, -0.02);
      ear.rotation.z = x > 0 ? -0.4 : 0.4;
      head.add(ear);
    }
    g.add(head);
    legs.push(makeLeg(g, -0.19, 0.38, 0.62, 0.62, 0.055, tan));
    legs.push(makeLeg(g, 0.19, 0.38, 0.62, 0.62, 0.055, tan));
    legs.push(makeLeg(g, -0.19, -0.38, 0.62, 0.62, 0.055, tan));
    legs.push(makeLeg(g, 0.19, -0.38, 0.62, 0.62, 0.055, tan));
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 5), tan);
    tail.position.set(0, 1.0, -0.58);
    tail.rotation.x = -1.2;
    g.add(tail);
  } else if (kind === 'oveja') {
    const wool = mat('#f7f3e9');
    const dark = mat('#3a3530');
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 11, 9), wool);
    body.scale.set(1.02, 0.92, 1.4);
    body.position.y = 0.86;
    g.add(body);
    const fluffs = [
      [0.3, 1.2, 0.3, 0.28], [-0.32, 1.16, 0.24, 0.26], [0.22, 1.18, -0.4, 0.3],
      [-0.28, 1.14, -0.42, 0.27], [0, 1.3, -0.05, 0.3], [0.36, 0.78, -0.1, 0.24], [-0.36, 0.8, -0.1, 0.24],
    ];
    for (const [x, y, z, r] of fluffs) {
      const f = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), wool);
      f.position.set(x, y, z);
      g.add(f);
    }
    head = new THREE.Group();
    head.position.set(0, 1.0, 0.74);
    const skull = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.38), dark);
    head.add(skull);
    const tuft = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), wool);
    tuft.position.set(0, 0.2, -0.04);
    head.add(tuft);
    for (const x of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), mat('#f6f1e6'));
      eye.position.set(x, 0.05, 0.2);
      head.add(eye);
    }
    for (const x of [-0.21, 0.21]) {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.1), dark);
      ear.position.set(x, 0.1, 0);
      ear.rotation.z = x > 0 ? -0.45 : 0.45;
      head.add(ear);
    }
    g.add(head);
    legs.push(makeLeg(g, -0.24, 0.44, 0.55, 0.58, 0.06, dark));
    legs.push(makeLeg(g, 0.24, 0.44, 0.55, 0.58, 0.06, dark));
    legs.push(makeLeg(g, -0.24, -0.44, 0.55, 0.58, 0.06, dark));
    legs.push(makeLeg(g, 0.24, -0.44, 0.55, 0.58, 0.06, dark));
  }

  shadows(g, true, false);
  const scale = { vaca: 1.0, cabra: 0.86, oveja: 0.9, gallina: 0.82 }[kind] || 1;
  g.scale.setScalar(scale);
  g.userData.kind = kind;

  return { group: g, parts: { legs, head } };
}

// ---------------------------------------------------- árboles decorativos

export function buildPine(scale = 1) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 1.8, 6), mat('#5d4128'));
  trunk.position.y = 0.9;
  g.add(trunk);
  const greans = ['#2f6b45', '#39794e', '#2a6040'];
  const tiers = [[2.2, 2.1, 1.9], [1.7, 2.0, 3.1], [1.15, 1.8, 4.2]];
  tiers.forEach(([r, h, y], i) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), mat(greans[i]));
    cone.position.y = y;
    cone.rotation.y = i * 0.5;
    g.add(cone);
  });
  shadows(g, true, false);
  g.scale.setScalar(scale);
  return g;
}

export function buildBroadleaf(scale = 1, tint = '#5b9a4a') {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.34, 2.6, 7), mat('#6a4a2e'));
  trunk.position.y = 1.3;
  g.add(trunk);
  const blobs = [[0, 3.4, 0, 1.5], [1.0, 3.0, 0.3, 1.1], [-0.9, 3.1, -0.2, 1.15], [0.2, 3.2, 1.0, 1.0], [-0.3, 3.0, -1.0, 1.05], [0, 4.2, 0.1, 1.0]];
  for (const [x, y, z, r] of blobs) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(tint));
    m.position.set(x, y, z);
    g.add(m);
  }
  shadows(g, true, false);
  g.scale.setScalar(scale);
  return g;
}

export function buildRock(scale = 1) {
  const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.6, 0), mat('#8b8a86'));
  m.scale.set(1, 0.75, 1.1);
  m.rotation.set(Math.random(), Math.random(), Math.random());
  m.castShadow = true;
  m.receiveShadow = true;
  m.scale.multiplyScalar(scale);
  return m;
}
