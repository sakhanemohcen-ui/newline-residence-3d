// NEW LINE v32 - Bab Ezzouar around the residence: textured terrain (Copernicus DEM + OSM ground map) and 45 000 buildings
// (OSM + Overture footprints, documented heights) with facade / roof atlases. Data built by tools/make_city_data.py.
// Coordinates: Blender model metres (x, y, z) -> three.js (x, z, -y).
import * as THREE from 'three';

const ATLAS = { fc: 4, fr: 8, rc: 2, rr: 2, bay: 6.0, storey: 3.0, roof: 12.0 };
const CELL = 640;                                       // grouping for frustum culling / shadows

function atlasMaterial(map, cols, rows, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: opts.rough ?? 0.92, metalness: 0, ...opts.extra });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 tiles;\nvarying vec4 vTiles;\nvarying vec2 vUvA;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTiles = tiles;\nvUvA = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vTiles;\nvarying vec2 vUvA;')
      .replace('#include <map_fragment>', `
        vec2 cell = (${opts.groundRow ? 'vUvA.y < 1.0 ? vTiles.zw : vTiles.xy' : 'vTiles.xy'});
        vec2 f = clamp(fract(vUvA), 0.006, 0.994);
        vec2 auv = vec2((cell.x + f.x) / ${cols.toFixed(1)}, 1.0 - (cell.y + 1.0 - f.y) / ${rows.toFixed(1)});
        vec2 gx = dFdx(vUvA) / vec2(${cols.toFixed(1)}, ${rows.toFixed(1)}), gy = dFdy(vUvA) / vec2(${cols.toFixed(1)}, ${rows.toFixed(1)});
        vec4 sampledDiffuseColor = textureGrad(map, auv, gx, gy);
        diffuseColor *= sampledDiffuseColor;`);
  };
  m.customProgramCacheKey = () => 'atlas' + cols + rows + (opts.groundRow ? 'g' : '');
  return m;
}

// v35b: every file of the neighbourhood is requested at once, in parallel with the residence model (was one after the other)
export function prefetchCity(lite, ios) {
  const base = 'assets/env/', tl = new THREE.TextureLoader(), G2 = lite ? '_2k' : '', A1 = ios ? '_1k' : '';
  const bin = (f) => fetch(base + f).then((r) => r.arrayBuffer());
  return {
    meta: fetch(base + 'city_meta.json').then((r) => r.json()),
    // phones download only what they show: buildings within 3 km (1.2 MB instead of 2.4) and trees within 1.5 km (0.5 MB instead of 3.7)
    bb: bin(lite ? 'city_buildings_near.bin' : 'city_buildings.bin'), tb: bin('city_terrain.bin'), trees: bin(lite ? 'city_trees_near.bin?v=1' : 'city_trees.bin?v=11'),
    tex: Promise.all(['atlas_facades' + A1 + '.jpg', 'atlas_roofs.jpg', 'city_ground' + G2 + '.jpg', 'city_ground_near' + G2 + '.jpg'].map((u) => tl.loadAsync(base + u + '?v=12'))),
    landmarks: fetch(base + 'landmarks.json').then((r) => r.json()),
  };
}
export async function buildCity(scene, { onProgress = () => {}, anisotropy = 4, near = 900, lite = false, ios = false, pre = null } = {}) {
  pre = pre || prefetchCity(lite, ios);
  const R_BLD = ios ? 2500 : 3000, R_TREE = ios ? 1200 : 1500;   // v35b: iPhone keeps less of the far neighbourhood
  // v34 lite (phones / tablets: iOS Safari has a small graphics memory budget): buildings beyond 3 km, trees beyond 1.5 km
  // and the rooftop details are not built at all
  const base = 'assets/env/';
  const [meta, bb, tb] = await Promise.all([pre.meta, pre.bb, pre.tb]);
  const tl = new THREE.TextureLoader();
  // v35: phones load 2048 px ground maps (a 4096 px map takes ~90 MB of graphics memory once decoded: iPhone context loss)
  const [fac, roof, ground, groundNear] = await pre.tex;
  for (const t of [fac, roof, ground, groundNear]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropy; }
  ground.wrapS = ground.wrapT = THREE.ClampToEdgeWrapping;
  onProgress('Quartier : relief…');
  const group = new THREE.Group(); group.name = 'CITY';
  // ---- terrain
  const N = meta.grid, S = meta.size, [sx, sy] = meta.site, H = new Float32Array(tb);
  const pos = new Float32Array(N * N * 3), uv = new Float32Array(N * N * 2), idx = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const i = r * N + c, x = sx - S / 2 + (c * S) / (N - 1), y = sy + S / 2 - (r * S) / (N - 1);
    const d = Math.hypot(x - 15, y - 10);
    pos.set([x, H[i] - (d < 700 ? 0.25 : 0), -y], i * 3); uv.set([c / (N - 1), 1 - r / (N - 1)], i * 2);
  }
  const idxN = [], mid = (N - 1) / 2, hc = Math.round(((meta.near_size || 0) / S) * (N - 1) / 2), c0n = mid - hc, c1n = mid + hc;
  for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) {
    const a = r * N + c, near = hc > 0 && c >= c0n && c < c1n && r >= c0n && r < c1n;
    (near ? idxN : idx).push(a, a + N, a + 1, a + 1, a + N, a + N + 1);
  }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  tg.setIndex(idx); tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ map: ground, color: 0xdcdcdc, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 6 }));   // v34: always behind the Phase 2 ground
  terrain.receiveShadow = true; terrain.name = 'CITY_TERRAIN'; group.add(terrain);
  if (idxN.length) {
    const uvN = new Float32Array(N * N * 2);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) uvN.set([(c - c0n) / (2 * hc), 1 - (r - c0n) / (2 * hc)], (r * N + c) * 2);
    const ng = new THREE.BufferGeometry(); ng.setAttribute('position', tg.attributes.position);
    ng.setAttribute('uv', new THREE.BufferAttribute(uvN, 2)); ng.setIndex(idxN); ng.computeVertexNormals();   // own normals (the far mesh skips these cells)
    const nearMesh = new THREE.Mesh(ng, new THREE.MeshStandardMaterial({ map: groundNear, color: 0xdcdcdc, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 6 }));
    nearMesh.receiveShadow = true; nearMesh.name = 'CITY_TERRAIN_NEAR'; group.add(nearMesh);
  }
  const zAt = (x, y) => {                                 // terrain height at model (x, y)
    const c = Math.min(N - 1.001, Math.max(0, ((x - (sx - S / 2)) / S) * (N - 1))), r = Math.min(N - 1.001, Math.max(0, (((sy + S / 2) - y) / S) * (N - 1)));
    const c0 = c | 0, r0 = r | 0, dc = c - c0, dr = r - r0, q = (rr, cc) => H[rr * N + cc];
    return q(r0, c0) * (1 - dc) * (1 - dr) + q(r0, c0 + 1) * dc * (1 - dr) + q(r0 + 1, c0) * (1 - dc) * dr + q(r0 + 1, c0 + 1) * dc * dr;
  };
  // ---- buildings
  onProgress('Quartier : bâtiments…');
  const dv = new DataView(bb); let o = 4; const n = dv.getUint32(0, true);
  const cells = new Map();
  // v33: rooftop detail of the NEAR neighbours (as on the drone footage of Bab Ezzouar): a 90 cm parapet around each roof,
  // a stair-cage block and 1-4 water tanks (citernes) per roof, within 700 m of the residence. Positions are plausible, not surveyed.
  const PAR = { p: [], n: [], c: [] }, cages = [], tanks = [];
  const inPoly = (x, y, P, np) => { let c = false; for (let i = 0, j = np - 1; i < np; j = i++) { const xi = P[2 * i], yi = P[2 * i + 1], xj = P[2 * j], yj = P[2 * j + 1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const rnd = (k, s) => { const v = Math.sin(k * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v); };
  const tileCR = (t, cols) => [t % cols, Math.floor(t / cols)];
  for (let k = 0; k < n; k++) {
    const np = dv.getUint16(o, true), wt = dv.getUint8(o + 2), gt = dv.getUint8(o + 3), rt = dv.getUint8(o + 4), h = dv.getFloat32(o + 6, true), bz = dv.getFloat32(o + 10, true);
    o += 14; const pts = [];
    for (let i = 0; i < np; i++) { pts.push(dv.getFloat32(o, true), dv.getFloat32(o + 4, true)); o += 8; }
    let cx = 0, cy = 0; for (let i = 0; i < np; i++) { cx += pts[2 * i]; cy += pts[2 * i + 1]; } cx /= np; cy /= np;
    if (lite && Math.hypot(cx - 15, cy - 10) > R_BLD) continue;
    const key = Math.floor(cx / CELL) + ',' + Math.floor(cy / CELL);
    if (!cells.has(key)) cells.set(key, { w: { p: [], n: [], u: [], t: [] }, r: { p: [], n: [], u: [], t: [] }, cx: (Math.floor(cx / CELL) + 0.5) * CELL, cy: (Math.floor(cy / CELL) + 0.5) * CELL });
    const C = cells.get(key), W = C.w, R = C.r, z0 = Math.min(bz, zAt(cx, cy)) - 0.5, z1 = bz + h;
    const [wc, wr] = tileCR(wt, ATLAS.fc), [gc, gr] = tileCR(gt, ATLAS.fc), [rc, rr] = tileCR(rt, ATLAS.rc);
    let u0 = 0;
    for (let i = 0; i < np; i++) {
      const j = (i + 1) % np, ax = pts[2 * i], ay = pts[2 * i + 1], bx = pts[2 * j], by = pts[2 * j + 1], L = Math.hypot(bx - ax, by - ay);
      if (L < 0.05) continue;
      const nx = (by - ay) / L, ny = -(bx - ax) / L, u1 = u0 + L / ATLAS.bay, va = (z0 - bz) / ATLAS.storey, vb = h / ATLAS.storey;
      // two triangles a(base i) b(base j) c(top j) / a c d(top i); three = (x, z, -y)
      const P = [ax, z0, -ay, bx, z0, -by, bx, z1, -by, ax, z0, -ay, bx, z1, -by, ax, z1, -ay];
      const UV = [u0, va, u1, va, u1, vb, u0, va, u1, vb, u0, vb];
      W.p.push(...P); W.u.push(...UV);
      for (let q = 0; q < 6; q++) { W.n.push(nx, 0, -ny); W.t.push(wc, wr, gc, gr); }
      u0 = u1;
    }
    if (!lite && h > 5 && Math.hypot(cx - 15, cy - 10) < 700) {
      const shade = 0.86 + 0.1 * rnd(k, 1), pc = [0.93 * shade, 0.9 * shade, 0.85 * shade];
      for (let i = 0; i < np; i++) {
        const j = (i + 1) % np, ax = pts[2 * i], ay = pts[2 * i + 1], bx = pts[2 * j], by = pts[2 * j + 1], L = Math.hypot(bx - ax, by - ay);
        if (L < 0.05) continue;
        const nx = (by - ay) / L, ny = -(bx - ax) / L, t = z1 + 0.9;
        PAR.p.push(ax, z1, -ay, bx, z1, -by, bx, t, -by, ax, z1, -ay, bx, t, -by, ax, t, -ay);
        for (let q = 0; q < 6; q++) { PAR.n.push(nx, 0, -ny); PAR.c.push(...pc); }
      }
      if (h > 7 && inPoly(cx, cy, pts, np)) {
        let ex = 0, ey = 0, bl = 0; for (let i = 0; i < np; i++) { const j = (i + 1) % np, dx = pts[2 * j] - pts[2 * i], dy = pts[2 * j + 1] - pts[2 * i + 1], l = Math.hypot(dx, dy); if (l > bl) { bl = l; ex = dx / l; ey = dy / l; } }
        cages.push([cx, cy, z1, Math.atan2(ey, ex)]);
        const nt = 1 + Math.floor(rnd(k, 2) * 4);
        for (let q = 0; q < nt; q++) {
          const s0 = 3 + q * 1.6, side = rnd(k, 3) < 0.5 ? 1 : -1, tx = cx + ex * s0 * side - ey * 1.2, ty = cy + ey * s0 * side + ex * 1.2;
          if (inPoly(tx, ty, pts, np)) tanks.push([tx, ty, z1, Math.floor(rnd(k, 4 + q) * 3)]);
        }
      }
    }
    const contour = []; for (let i = 0; i < np; i++) contour.push(new THREE.Vector2(pts[2 * i], pts[2 * i + 1]));
    for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
      for (const v of [tri[0], tri[1], tri[2]]) {                  // CCW in model XY -> upward normal in three
        const x = pts[2 * v], y = pts[2 * v + 1]; R.p.push(x, z1, -y); R.n.push(0, 1, 0); R.u.push(x / ATLAS.roof, y / ATLAS.roof); R.t.push(rc, rr, rc, rr);
      }
    }
  }
  onProgress('Quartier : assemblage…');
  if (PAR.p.length) {                                             // parapets (both faces lit: DoubleSide)
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(PAR.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(PAR.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(PAR.c, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }));
    m.name = 'CITY_PARAPETS'; m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData.cityDist = 300; group.add(m);
  }
  { const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), Pp = new THREE.Vector3(), Cc = new THREE.Color();
    const cageG = new THREE.BoxGeometry(3, 2.7, 3.2).translate(0, 1.35, 0), tankG = new THREE.CylinderGeometry(0.62, 0.62, 1.35, 10).translate(0, 0.68 + 0.3, 0);
    const im1 = new THREE.InstancedMesh(cageG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), cages.length);
    cages.forEach(([x, y, z, a], i) => { Q.setFromAxisAngle(UP, a); M4.compose(Pp.set(x, z, -y), Q, S.set(1, 1, 1)); im1.setMatrixAt(i, M4); im1.setColorAt(i, Cc.setRGB(0.86, 0.83, 0.78)); });
    const TC = [[0.93, 0.93, 0.9], [0.55, 0.68, 0.8], [0.8, 0.74, 0.62]];        // white PVC, blue, beige tanks
    const im2 = new THREE.InstancedMesh(tankG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }), tanks.length);
    tanks.forEach(([x, y, z, c], i) => { M4.compose(Pp.set(x, z, -y), Q.identity(), S.set(1, 1, 1)); im2.setMatrixAt(i, M4); im2.setColorAt(i, Cc.setRGB(...TC[c])); });
    for (const [im, nm] of [[im1, 'CITY_ROOF_CAGES'], [im2, 'CITY_ROOF_TANKS']]) { im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); im.name = nm; im.matrixAutoUpdate = false; im.userData.cityDist = 300; group.add(im); }
    window.__nl_roof = { parapets: PAR.p.length / 18, cages: cages.length, tanks: tanks.length };
  }
  const wallMat = atlasMaterial(fac, ATLAS.fc, ATLAS.fr, { groundRow: true });
  const roofMat = atlasMaterial(roof, ATLAS.rc, ATLAS.rr, { rough: 0.95 });
  const mk = (A, mat, name) => {
    if (!A.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(A.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(A.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(A.u, 2)); g.setAttribute('tiles', new THREE.Float32BufferAttribute(A.t, 4));
    g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.name = name; m.matrixAutoUpdate = false;
    for (const at of Object.values(g.attributes)) at.onUpload(FREE);              // v34: CPU copy freed once on the GPU (phone memory)
    A.p = A.n = A.u = A.t = null; return m;
  };
  function FREE() { this.array = null; }
  let tris = 0;
  for (const [key, C] of cells) {
    const dist = Math.hypot(C.cx - 15, C.cy - 10);
    for (const m of [mk(C.w, wallMat, 'CITY_W_' + key), mk(C.r, roofMat, 'CITY_R_' + key)]) {
      if (!m) continue;
      m.castShadow = dist < near; m.receiveShadow = true; m.userData.cityDist = dist; group.add(m);
      tris += m.geometry.attributes.position.count / 3;
    }
  }
  // ---- trees of the neighbourhood (tools/make_trees.py): instanced low-poly crowns, grouped in cells; their shadows are baked
  // in the ground maps. Near cells (< 700 m, was 1.5 km before "Encore plus vert") use a rounder crown (80 triangles), far cells a 20-triangle one.
  let trees = 0;
  try {
    const tb2 = new Float32Array(await pre.trees);
    const mkTree = (kind, detail) => {
      const parts = [], col = (g, r, gg, b) => { const n = g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set([r, gg, b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
      const bark = [0.30, 0.24, 0.17];
      if (kind === 0) { parts.push(col(new THREE.CylinderGeometry(0.035, 0.05, 0.42, 5).translate(0, 0.21, 0), ...bark));
        const g = new THREE.IcosahedronGeometry(0.44, detail).scale(1, 0.80, 1).translate(0, 0.64, 0); parts.push(col(g, 0.15, 0.27, 0.10)); }
      if (kind === 1) { parts.push(col(new THREE.CylinderGeometry(0.03, 0.04, 0.2, 5).translate(0, 0.1, 0), ...bark));
        parts.push(col(new THREE.ConeGeometry(0.17, 0.86, detail ? 8 : 6).translate(0, 0.57, 0), 0.09, 0.19, 0.09)); }
      if (kind === 2) { parts.push(col(new THREE.CylinderGeometry(0.028, 0.04, 0.84, 5).translate(0, 0.42, 0), 0.38, 0.31, 0.22));
        const g = new THREE.IcosahedronGeometry(0.30, detail).scale(1, 0.36, 1).translate(0, 0.9, 0); parts.push(col(g, 0.19, 0.30, 0.12)); }
      const pos = [], nor = [], colr = [];
      for (const g0 of parts) { const g = g0.index ? g0.toNonIndexed() : g0; g.computeVertexNormals(); pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); colr.push(...g.attributes.color.array); }
      const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); return o;
    };
    const GEO = [0, 1, 2].map((k) => [mkTree(k, 0), mkTree(k, 1)]);
    const tmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    const tcells = new Map();
    for (let i = 0; i < tb2.length; i += 6) {
      if (lite && Math.hypot(tb2[i] - 15, tb2[i + 1] - 10) > R_TREE) continue;
      const x = tb2[i], y = tb2[i + 1], k = Math.floor(x / CELL) + ',' + Math.floor(y / CELL) + ',' + tb2[i + 4];
      if (!tcells.has(k)) tcells.set(k, []); tcells.get(k).push(i);
    }
    const TG = [[0.40, 0.58, 0.44], [0.62, 0.80, 0.60], [1, 1, 1], [1.38, 1.20, 1.0], [1.30, 1.30, 0.72]];
    const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), SC = new THREE.Vector3(), PP = new THREE.Vector3(), CC = new THREE.Color();
    for (const [k, list] of tcells) {
      const [cxk, cyk, typ] = k.split(',').map(Number), cxm = (cxk + 0.5) * CELL, cym = (cyk + 0.5) * CELL, dist = Math.hypot(cxm - 15, cym - 10);
      const im = new THREE.InstancedMesh(GEO[typ][dist < 700 ? 1 : 0], tmat, list.length);
      list.forEach((i, n2) => {
        const h = tb2[i + 3], w = h * (0.9 + ((i * 7) % 13) / 40); Q.setFromAxisAngle(UP, (i * 2.399) % 6.283);
        M4.compose(PP.set(tb2[i], tb2[i + 2] - 0.2, -tb2[i + 1]), Q, SC.set(w, h, w)); im.setMatrixAt(n2, M4);
        // varied greens (2026-11-29, user: "les espaces verts ont presque la même couleur, rajoute du vert foncé"):
        // dark evergreen 30 %, deep green 22 %, base 18 %, grey-olive 18 %, fresh yellow-green 12 %, picked per tree
        const t = tb2[i + 5], hsh = ((i / 6) * 2654435761 >>> 0) % 100, G = hsh < 30 ? TG[0] : hsh < 52 ? TG[1] : hsh < 70 ? TG[2] : hsh < 88 ? TG[3] : TG[4];
        im.setColorAt(n2, CC.setRGB(t * G[0], (0.92 + (t - 0.97) * 0.9) * G[1], t * 0.96 * G[2]));
      });
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.castShadow = dist < 800; im.receiveShadow = false; im.matrixAutoUpdate = false;   // live shadows only inside the Phase 2 perimeter (baked elsewhere)
      im.name = 'CITY_TREES_' + k; im.userData.cityDist = dist; im.userData.tree = true; group.add(im); trees += list.length;
    }
  } catch (e) { console.warn('trees not loaded', e); }
  // ---- first rows with REAL facades (drone frames projected by tools/facade_project.py), optional file
  let real = 0;
  try {
    const rf = null;   // v35b: rejected v32 test (archived), no request
    if (rf && rf.buildings.length) {
      const rtex = await tl.loadAsync(base + 'real_facades.jpg'); rtex.colorSpace = THREE.SRGBColorSpace; rtex.anisotropy = anisotropy;
      const [AW, AH] = rf.atlas, RP = [], RN = [], RU = [], TP = [], TN = [], TC = [], RR = { p: [], n: [], u: [], t: [] };
      for (const b of rf.buildings) {
        const pts = b.xy, np = pts.length; let cx = 0, cy = 0; for (const q of pts) { cx += q[0]; cy += q[1]; } cx /= np; cy /= np;
        const bz = zAt(cx, cy), z0 = bz - 0.5, z1 = bz + b.h, wl = new Map(b.walls.map((w) => [w.i, w.rect]));
        const col = new THREE.Color().setRGB(b.tint[0] / 255, b.tint[1] / 255, b.tint[2] / 255, THREE.SRGBColorSpace);
        for (let i = 0; i < np; i++) {
          const j = (i + 1) % np, [ax, ay] = pts[i], [bx, by] = pts[j], L = Math.hypot(bx - ax, by - ay); if (L < 0.05) continue;
          const nx = (by - ay) / L, ny = -(bx - ax) / L, P = [ax, z0, -ay, bx, z0, -by, bx, z1, -by, ax, z0, -ay, bx, z1, -by, ax, z1, -ay];
          const r = wl.get(i);
          if (r) {
            const u0 = (r[0] + 0.5) / AW, u1 = (r[0] + r[2] - 0.5) / AW, v0 = 1 - (r[1] + r[3] - 0.5) / AH, v1 = 1 - (r[1] + 0.5) / AH;
            RP.push(...P); RU.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1); for (let q = 0; q < 6; q++) RN.push(nx, 0, -ny);
          } else { TP.push(...P); for (let q = 0; q < 6; q++) { TN.push(nx, 0, -ny); TC.push(col.r, col.g, col.b); } }
        }
        const contour = pts.map((q) => new THREE.Vector2(q[0], q[1]));
        for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) for (const v of tri) {
          RR.p.push(pts[v][0], z1, -pts[v][1]); RR.n.push(0, 1, 0); RR.u.push(pts[v][0] / ATLAS.roof, pts[v][1] / ATLAS.roof); RR.t.push(1, 0, 1, 0);
        }
        real++;
      }
      const g1 = new THREE.BufferGeometry(); g1.setAttribute('position', new THREE.Float32BufferAttribute(RP, 3)); g1.setAttribute('normal', new THREE.Float32BufferAttribute(RN, 3)); g1.setAttribute('uv', new THREE.Float32BufferAttribute(RU, 2));
      const m1 = new THREE.Mesh(g1, new THREE.MeshStandardMaterial({ map: rtex, roughness: 0.95, metalness: 0 })); m1.name = 'CITY_REAL';
      const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(TP, 3)); g2.setAttribute('normal', new THREE.Float32BufferAttribute(TN, 3)); g2.setAttribute('color', new THREE.Float32BufferAttribute(TC, 3));
      const m2 = new THREE.Mesh(g2, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })); m2.name = 'CITY_REAL_PLAIN';
      const m3 = mk(RR, roofMat, 'CITY_REAL_ROOF');
      for (const m of [m1, m2, m3]) if (m) { m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m); }
    }
  } catch (e) { console.warn('real facades not loaded', e); }
  // ---- horizon: bay of Algiers + Atlas (Copernicus DEM), sea, landmarks
  // v35b: landmarks list now (labels), the far horizon / sea / landmark massing built LATER (after the arrival move)
  const landmarks = (await pre.landmarks).landmarks;
  const later = async () => { try {
    const hm = await fetch(base + 'horizon_meta.json').then((r) => r.json());
    const hb = new Float32Array(await fetch(base + 'horizon_terrain.bin').then((r) => r.arrayBuffer()));
    const htex = await tl.loadAsync(base + (ios ? 'horizon_ground_1k.jpg' : 'horizon_ground.jpg')); htex.colorSpace = THREE.SRGBColorSpace; htex.anisotropy = anisotropy;
    const M = hm.grid, HS = hm.size, hp = new Float32Array(M * M * 3), hu = new Float32Array(M * M * 2), hi = [], hole = hm.hole / 2 - 160;
    for (let r = 0; r < M; r++) for (let c = 0; c < M; c++) {
      const i = r * M + c, x = sx - HS / 2 + (c * HS) / (M - 1), y = sy + HS / 2 - (r * HS) / (M - 1);
      hp.set([x, hb[i] - 1.5, -y], i * 3); hu.set([c / (M - 1), 1 - r / (M - 1)], i * 2);
    }
    const inHole = (i) => Math.abs(hp[i * 3] - sx) < hole && Math.abs(-hp[i * 3 + 2] - sy) < hole;
    for (let r = 0; r < M - 1; r++) for (let c = 0; c < M - 1; c++) {
      const a = r * M + c, q = [a, a + M, a + 1, a + M + 1];
      if (q.every(inHole)) continue;                       // the 10 km city square is drawn by the detailed terrain
      hi.push(a, a + M, a + 1, a + 1, a + M, a + M + 1);
    }
    const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.BufferAttribute(hp, 3)); hg.setAttribute('uv', new THREE.BufferAttribute(hu, 2));
    hg.setIndex(hi); hg.computeVertexNormals();
    const hmesh = new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ map: htex, roughness: 1, metalness: 0 })); hmesh.name = 'HORIZON'; hmesh.matrixAutoUpdate = false; group.add(hmesh);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(HS * 1.6, HS * 1.6).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x2f6494, roughness: 0.42, metalness: 0.05, envMapIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: 6, polygonOffsetUnits: 20 }));   // v33 no glare; v34 always behind the land layers
    sea.position.set(sx, -(meta.z0 ?? hm.z0) - 0.6, -sy); sea.name = 'SEA'; group.add(sea);   // sea level = z0 metres below the site ground
    const stone = new THREE.MeshStandardMaterial({ color: 0xe6dcc6, roughness: 0.85 }), glassy = new THREE.MeshStandardMaterial({ color: 0xcfd6da, roughness: 0.4, metalness: 0.2 });
    const extrude = (ring, z0, z1, mat) => {
      const sh = new THREE.Shape(ring.map((q) => new THREE.Vector2(q[0], q[1])));
      const g = new THREE.ExtrudeGeometry(sh, { depth: z1 - z0, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, z0, 0);
      const m = new THREE.Mesh(g, mat); m.castShadow = false; m.receiveShadow = true; group.add(m); return m;
    };
    for (const l of landmarks) {
      if (l.id === 'mosquee') {                             // simplified massing: prayer hall, dome, 265 m minaret with its lantern
        const g = l.geom, b0 = g.base;
        extrude(g.hall, b0, b0 + g.hall_h, stone);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(g.dome_r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd8c9a0, roughness: 0.5, metalness: 0.25 }));
        dome.position.set(g.dome_c[0], b0 + g.dome_top - g.dome_r, -g.dome_c[1]); group.add(dome);
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(g.dome_r, g.dome_r, g.dome_top - g.dome_r - g.hall_h, 32), stone);
        drum.position.set(g.dome_c[0], b0 + (g.hall_h + g.dome_top - g.dome_r) / 2, -g.dome_c[1]); group.add(drum);
        extrude(g.minaret, b0, b0 + g.minaret_h * 0.94, stone);
        let mx = 0, my = 0; for (const q of g.minaret) { mx += q[0]; my += q[1]; } mx /= g.minaret.length; my /= g.minaret.length;
        const lantern = new THREE.Mesh(new THREE.BoxGeometry(18, g.minaret_h * 0.06, 18), glassy); lantern.position.set(mx, b0 + g.minaret_h * 0.97, -my); group.add(lantern);
      }
      if (l.id === 'aeroport') {
        const t = l.geom.tower, tw = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, l.geom.tower_h, 12), stone);
        tw.position.set(t[0], zAt(t[0], t[1]) + l.geom.tower_h / 2, -t[1]); group.add(tw);
        const cab = new THREE.Mesh(new THREE.CylinderGeometry(7, 6, 6, 12), glassy); cab.position.set(t[0], zAt(t[0], t[1]) + l.geom.tower_h + 3, -t[1]); group.add(cab);
      }
    }
  } catch (e) { console.warn('horizon not loaded', e); } };
  scene.add(group);
  return { group, terrain, zAt, buildings: n, real, trees, tris, landmarks, attribution: meta.attribution, later };
}
