// NEW LINE – site v34 (from v33): résidence interactive (three.js, sans compilation).
// Coordonnées : plan (m, x à droite, y vers le bas) -> Blender (x-88, 70.82-y, z) -> three (x-88, z, y-70.82).
// Données : data/blocks.json (étages lus sur le modèle validé), data/units.json (emprises de l'étage courant A/B),
// data/lots.csv (seule source commerciale ; les cases vides s'affichent « information à venir », jamais inventées).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCity, prefetchCity } from './city.js?v=46';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = (id) => document.getElementById(id);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const P2T = (x, y, z = 0) => V(x - 88, z, y - 70.82);
const B2T = (x, y, z) => V(x, z, -y);
const MOBILE = matchMedia('(max-width: 760px)').matches;
const TOUCH = matchMedia('(pointer: coarse)').matches;
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// v35 pixel density: iPhone stays at 1.25 (graphics memory), Android and other touch screens up to 2 (at 1.25 a 2.6x screen
// was upscaled: hard, stair-stepped edges on windows, balconies and road markings); desktop up to 2
const DPR_CAP = IOS ? 1.25 : TOUCH ? 2 : MOBILE ? 1.5 : 2;
const CITY_PRE = prefetchCity(TOUCH || MOBILE, IOS);           // v35b: neighbourhood files requested now, in parallel with the residence            // phones and tablets: cap the pixel density
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const WA_NUM = '213560939151';                                // Sopimem's public WhatsApp number (from site v30)

// ---------------------------------------------------------------- renderer / scene
const canvas = $('c');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: /shot/.test(location.search) }); }
catch (err) {
  $('ld-txt').textContent = "Votre navigateur n'affiche pas la 3D (WebGL désactivé). Essayez Chrome, Edge ou Safari à jour.";
  throw err;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, DPR_CAP));
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
// v33: integrated / mobile GPUs get the lighter v32 settings for foliage density and shadow map size
const GPU_NAME = (() => { try { const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; } catch { return ''; } })();
const WEAK_GPU = MOBILE || TOUCH || /Intel|UHD|Iris|Mali|Adreno|PowerVR|Apple GPU|Microsoft Basic/i.test(GPU_NAME);
window.__nl_gpu = { name: GPU_NAME, weak: WEAK_GPU };
// v36 LOOK: more contrast between sunlit and shaded faces (stronger sun, less flat ambient), off-white render instead of a
// near-paper white, glazing that mirrors the sky. ?look=35 restores the v35 balance (comparison only).
const L35 = /look=35/.test(location.search);
const LOOK = L35 ? { exp: 0.96, sun: 4.3, env: 1.05, hemi: 0.5, soffit: 0.8, band: 0xeceae6, nuance: 0, ao: 0.9, aoR: 2.2 }
                 : { exp: 1.04, sun: 5.0, env: 0.95, hemi: 0.36, soffit: 0.55, band: 0xe1ded6, nuance: 1, ao: 1.0, aoR: 2.8 };
{ const q = /[?&]lk=([\d.,]+)/.exec(location.search); if (q) { const [exp, sun, env, hemi] = q[1].split(',').map(Number); Object.assign(LOOK, { exp, sun, env, hemi }); } }   // QA tuning only
window.__nl_look = LOOK;
renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = LOOK.exp;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;                       // static sun: shadow map rendered once (and after a section cut)
renderer.localClippingEnabled = true;
let dirty = true;                                             // render on demand: a frame only when something changed
const invalidate = () => { dirty = true; };

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xc2d3e7, 2200, 46000);                 // v32: the whole of Bab Ezzouar is modelled; bluish haze (sky v2)
const camera = new THREE.PerspectiveCamera(MOBILE ? 50 : 36, innerWidth / innerHeight, 1, 90000);
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, maxPolarAngle: Math.PI * 0.46, minDistance: 18,
  maxDistance: 9000, screenSpacePanning: false, rotateSpeed: 0.6, zoomSpeed: 0.8, enablePan: false, minPolarAngle: 0 });   // v35: down to a vertical view (0 = looking straight down), never below the ground (max 0.46 pi)   // pan only inside a block (see go)

// sky v2 (2026-11-29, user request "bleu plus saturé comme Bay"): deeper blue reaching lower, bluish horizon (Bay: about #96b2d9 -> #c4d0dc).
// The LIGHTING (environment map) keeps the v1 sky so the facade colours do not turn blue.
const SKY_V2 = { top: 0x2f6fcf, bot: 0x9ebde3, k: 3.4, g: 0.55 }, SKY_V1 = { top: 0x5f93cf, bot: 0xe4eaf0, k: 1.7, g: 0.65 };
const mkSky = (c) => new THREE.Mesh(new THREE.SphereGeometry(80000, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color(c.top) }, bot: { value: new THREE.Color(c.bot) }, k: { value: c.k }, g: { value: c.g } },
  vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform vec3 top; uniform vec3 bot; uniform float k; uniform float g; varying vec3 vP; void main(){ float h = clamp(vP.y * k, 0.0, 1.0);' +
    ' gl_FragColor = vec4(mix(bot, top, pow(h, g)), 1.0); \n#include <colorspace_fragment>\n }',
}));
const sky = mkSky(SKY_V2);
scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
{ const es = new THREE.Scene(); es.add(mkSky(SKY_V1));                 // v32 sky environment: used until the HDRI is loaded
  scene.environment = pmrem.fromScene(es, 0, 10, 200000).texture; }
scene.environmentIntensity = 0.75;
const hemi = new THREE.HemisphereLight(0xdfe9f6, 0x8f8576, 0.62); scene.add(hemi);
// v33: REAL SKY HDRI (Poly Haven "kloofendal_43d_clear_puresky", CC0, reduced to 1024 x 512, sun disk removed because the scene
// has its own sun light) for the ambient light and the reflections of glazing and water. Turned so its bright side faces our sun.
const HDR_READY = new RGBELoader().loadAsync('assets/env/sky_kloofendal_43d_1k.hdr').then((t) => {   // v35b: awaited before the warm-up (it used to land during the arrival move)
  t.mapping = THREE.EquirectangularReflectionMapping;
  const env = pmrem.fromEquirectangular(t).texture; t.dispose();
  scene.environment = env; scene.environmentIntensity = LOOK.env;
  const d = SUN_DIR, uT = Math.atan2(d.z, d.x) / (2 * Math.PI) + 0.5;                 // u of our sun in three's equirect mapping
  scene.environmentRotation.set(0, (0.6 - uT) * 2 * Math.PI, 0);                      // the HDRI sun was at u = 0.60
  hemi.intensity = LOOK.hemi; invalidate();
}).catch((e) => console.warn('HDRI not loaded', e));

// real sun of the Phase 2 "day" look: 20 May 2026, 10:00, elevation 50.6 deg, bearing 104.1 deg (model +X = 346, +Y = 256)
function sunDir(el, az) {
  const r = (d) => d * Math.PI / 180, e = Math.sin(r(az)), n = Math.cos(r(az));
  const bx = e * Math.sin(r(346)) + n * Math.cos(r(346)), by = e * Math.sin(r(256)) + n * Math.cos(r(256));
  const h = Math.cos(r(el));
  return B2T(bx * h, by * h, Math.sin(r(el))).normalize();
}
const SITE_C = V(-27, 0, -30);
// v33: sun ALIGNED ON THE SHADOWS OF THE DRONE FOOTAGE. The nadir frames (clips 0121-0122, 26/10) show the shadows of the blocks
// falling toward the airport road (ENE): sun in the WSW, afternoon. Sun of the 15/09/2026 flight at 15:26 local time
// (NOAA formula): elevation 39.8 deg, bearing 238.2 deg. Shadows = 1.2 x the height (0.8 x with the v32 sun of 20 May 10:00).
const WIDE_TXT = MOBILE ? 'Vue élargie' : "Vue élargie · repères d'Alger"; $('wide').textContent = WIDE_TXT;
const SUN_EL = 39.8, SUN_AZ = 238.2, SUN_DIR = sunDir(SUN_EL, SUN_AZ);
const sun = new THREE.DirectionalLight(0xfff2e0, LOOK.sun);
sun.position.copy(SITE_C).addScaledVector(SUN_DIR, 500); sun.target.position.copy(SITE_C);
const SH = TOUCH ? 1024 : WEAK_GPU ? 2048 : 4096;                 // v34: phones 1024 (graphics memory)
sun.castShadow = true; sun.shadow.mapSize.set(SH, SH);
Object.assign(sun.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 50, far: 1300 });   // v33: tighter (0.15 m per texel): crisper balcony shadows; beyond, baked in the ground   // v32: the whole Phase 2 perimeter; beyond, shadows are baked in the ground
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

// ---------------------------------------------------------------- data
const [BLK, UNITS, LOTS] = await Promise.all([
  fetch('data/blocks.json').then((r) => r.json()),
  fetch('data/units.json').then((r) => r.json()),
  fetch('data/lots.csv', { cache: 'no-cache' }).then((r) => r.text()).then(parseCSV),
]);
function parseCSV(t) {
  const rows = t.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(';').map((c) => c.trim()));
  const head = rows.shift(), out = {};
  for (const r of rows) { const o = {}; head.forEach((h, i) => (o[h] = r[i] || '')); out[o["Numéro d'appartement"]] = o; }
  return out;
}
const floorZ = (f) => BLK.floor0_z + (f - 1) * BLK.floor_h;

// ---------------------------------------------------------------- model
const ldFill = $('ld-fill'), ldTxt = $('ld-txt');
const draco = new DRACOLoader().setDecoderPath('vendor/draco/')   /* v36: self-hosted (three 0.170 copy) */;
const T0 = performance.now(); window.__nl_t = {};
const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync('assets/residence_v32.glb', (e) => {
  if (e.total) { const p = Math.round(100 * e.loaded / e.total); ldFill.style.width = p + '%'; ldTxt.textContent = `Chargement de la résidence… ${p} %`; }
});
ldTxt.textContent = 'Préparation de la scène…'; window.__nl_t.glb = Math.round(performance.now() - T0);
const model = gltf.scene; scene.add(model);
const cutPlane = new THREE.Plane(V(0, -1, 0), 1e5);        // keeps y <= constant on blocks A and B
const cloned = new Map();
const blockOf = (o) => { for (let p = o; p; p = p.parent) { const m = /^(A|B|C|D|E)\d?_/.exec(p.name || ''); if (m) return m[1]; } return null; };
const blockMeshes = { A: [], B: [], C: [], D: [], E: [] };
// procedural Blender materials export as white: colours taken from the Cycles renders (Phase 2)
const FIX = {
  M_Wall_Beige: 0xe9e3d8, M_Wall_Dark: 0x2b2a2a, M_Leaf: 0x5b783c, M_Leaf_Palm: 0x647e41, M_Flowers: 0xd7a0b4, M_Wood_Deck: 0x9b7a56,
  M_Shop_Interior: 0xe6dccb, P2_Field_Crops: 0x98a063, P3_Road_Paint: 0xf0f0ec, P4_Leaf_Shrub: 0x587340, P4_Flower_Pink: 0xd07898,
  P4_Flower_White: 0xecebe4, P4_Leaf_Broadleaf: 0x557138, P4_Leaf_Cypress: 0x3c5430, P4_Bark_Eucalyptus: 0xb3a895,
  P4_Leaf_Eucalyptus: 0x7b8862, P4_Leaf_AleppoPine: 0x4d6437, P4_Leaf_Olive: 0x7a845e, P4_Leaf_GardenPalm: 0x5d793a,
  P4_Leaf_Ornamental: 0x5e7c41, P4_Flower_Bougainvillea: 0xb53f78, P4_Leaf_DatePalm: 0x6b7c44, P4_Leaf_DatePalm_Dry: 0x9a8a5a,
  P4_Dates_Fruit: 0x7a4a20, P4_Pool_Tile_Mosaic: 0x5fb6c6, P4_Reed_Arundo: 0x989862, P5_Facade_Procedural: 0xd8d3c9, M_Band_White: LOOK.band,
  P5_Roof_Gravel: 0xa29c91, P5_Roof_Metal_Sheet: 0x9aa0a4, P6_Car_Paint: 0xcfd1d3,
};
const TINT = { P2_Ground_DrySoil: 0xc4beb8, P2_Estate_Ground: 0xc8c2bc, P2_Orchard_Ground: 0xc8c2bc, P2_Plot_Paving: 0xc8c2bc };   // v33: + the plot ground (lawn, see below)  // tone the orange soil down
const COVER = new THREE.TextureLoader().load('assets/env/city_ground_p2.jpg?v=7', (t) => { invalidate(); }); COVER.colorSpace = THREE.SRGBColorSpace;
// v33: the GLB has NO texture coordinates (Blender procedural mapping), so its textures used to show as one flat colour.
// Textures are now projected in WORLD space at their real scale (tile = metres per repeat, from the KHR transform of the
// export): ground and roofs from above, walls from the side (dominant axis of the face normal).
function worldUV(m, tile, key, soffit = 1) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uTile = { value: tile }; sh.uniforms.uSoffit = { value: soffit };
    // v34: (1) large-scale variation sampled from the same texture at another scale: breaks the visible repetition of pavers,
    // lawn and asphalt; (2) undersides of balconies and slabs a little darker (less bounce light): relief even without AO (phones)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSoffit; varying vec2 vTUV; varying float vWNy;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      #ifdef USE_MAP
      float mL = dot(texture2D(map, vTUV * 0.137 + vec2(0.31, 0.17)).rgb, vec3(0.3333));
      diffuseColor.rgb *= 0.86 + 0.28 * smoothstep(0.12, 0.8, mL);
      #endif
      if (vWNy < -0.5) diffuseColor.rgb *= uSoffit;
      #if defined(USE_ROUGHNESSMAP) && defined(NL_NUANCE)
      float nA = texture2D(roughnessMap, vTUV * 0.071 + vec2(0.13, 0.41)).g, nB = texture2D(roughnessMap, vTUV * 0.017 + vec2(0.57, 0.29)).g;
      diffuseColor.rgb *= 0.955 + 0.09 * nA;
      diffuseColor.rgb *= mix(vec3(1.0, 0.985, 0.965), vec3(0.975, 0.985, 1.0), nB);
      #endif`);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTile; varying vec2 vTUV; varying float vWNy;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
      vec4 wpU = modelMatrix * vec4(position, 1.0); vec3 wnU = normalize(mat3(modelMatrix) * normal);
      vec2 tUV = abs(wnU.y) > 0.6 ? vec2(wpU.x, -wpU.z) : (abs(wnU.x) > abs(wnU.z) ? vec2(wpU.z, wpU.y) : vec2(wpU.x, wpU.y));
      tUV /= uTile; vTUV = tUV; vWNy = wnU.y;
      #ifdef USE_MAP
      vMapUv = tUV;
      #endif
      #ifdef USE_NORMALMAP
      vNormalMapUv = tUV;
      #endif
      #ifdef USE_ROUGHNESSMAP
      vRoughnessMapUv = tUV;
      #endif
      #ifdef USE_AOMAP
      vAoMapUv = tUV;
      #endif`);
  };
  m.customProgramCacheKey = () => prevKey + '|wuv' + key;
}
const TEX_WAIT = [];
// v36: relief textures decoded through fetch + ImageBitmap. With <img> elements their 'load' event reached the page ~4 s after
// the bytes had arrived (all at once, during start-up), and the warm-up waited for them; now they are ready as soon as received.
const IBL = typeof createImageBitmap === 'function' && !IOS ? new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY' }) : null;
const TL = new THREE.TextureLoader(), PBR = (f, srgb) => { let ok; TEX_WAIT.push(new Promise((r) => (ok = r))); const t = new THREE.Texture();
  const done = (img) => { if (img) { t.image = img; t.needsUpdate = true; } invalidate(); ok(); (window.__nl_pbr = window.__nl_pbr || []).push([f, img ? Math.round(performance.now()) : 'ERR']); };
  if (IBL) { t.flipY = false; IBL.load('assets/env/pbr/' + f, done, undefined, () => done(null)); } else TL.load('assets/env/pbr/' + f, (x) => done(x.image), undefined, () => done(null));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
const STUCCO_N = WEAK_GPU ? null : PBR('stucco_nor.jpg'), STUCCO_R = PBR('stucco_rough.jpg');
const LAWN_D = PBR('lawn_diff.jpg', true), LAWN_N = WEAK_GPU ? null : PBR('lawn_nor.jpg');   // v36: requested at once (it used to be asked after the model and waited ~4 s behind the neighbourhood files on phones)   // v35b: no relief map download on weak GPUs
// light render / stone of the five blocks and their outdoor fittings: stucco relief + roughness (colours unchanged)
const RENDER_MATS = /^(M_Band_White|M_Wall_Beige|M_Wall_Dark|M_Coping|M_Slab|M_Soffit_Light|M_Fascia_Dark|P4_Planter_White_Render|P4_Pergola_White|P4_Pool_Coping_White_Stone|P4_Deck_Light_Stone)$/;
const RELIEF = [], NRM = new WeakMap();   // materials with a relief map, and that map (kept aside on modest GPUs)
const fixed = new Set();
function fixMat(m) {
  if (fixed.has(m)) return; fixed.add(m);
  if (FIX[m.name] !== undefined) m.color.setHex(FIX[m.name]);
  if (TINT[m.name] !== undefined) {                         // v32: Phase 2 bare soil takes the REAL land cover (ESA WorldCover + OSM) of its place
    m.color.setHex(0xdcdcdc);
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uCover = { value: COVER };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vCov;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vec4 wp_ = modelMatrix * vec4(transformed, 1.0); vCov = vec2((wp_.x + 512.0) / 1024.0, (-wp_.z + 482.0) / 1024.0);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uCover; varying vec2 vCov;')
        .replace('#include <map_fragment>', '#include <map_fragment>\n float lum_ = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = texture2D(uCover, vCov).rgb * clamp(lum_ / 0.33, 0.75, 1.22);');
    };
    m.customProgramCacheKey = () => 'soil32d';
  }
  if (m.map && !/Bark|Trunk/.test(m.name)) {                // v33: real-scale world projection of the GLB textures
    const tile = 1 / Math.max(0.05, m.map.repeat.x || 1);
    for (const t of [m.map, m.normalMap, m.roughnessMap, m.aoMap]) if (t) { t.repeat.set(1, 1); t.offset.set(0, 0); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; }
    if (m.normalMap) m.normalScale.set(0.9, 0.9);
    worldUV(m, tile, m.name);
  } else if (RENDER_MATS.test(m.name)) {
    m.normalMap = STUCCO_N; m.normalScale.set(0.55, 0.55); m.roughnessMap = STUCCO_R; m.roughness = 1; m.metalness = 0;
    if (LOOK.nuance) m.defines = Object.assign(m.defines || {}, { NL_NUANCE: '' });
    worldUV(m, 2.4, 'stucco' + (LOOK.nuance ? 'n' : ''), LOOK.soffit);
  }
  if (m.normalMap) { if (WEAK_GPU) m.normalMap = null; else RELIEF.push(m); }   // v33 relief maps; v34: never on weak GPUs (no recompile mid-gesture)
  // v34 FLICKER FIX: soil, plot, roads and road paint of Phase 2 are coplanar (y = 0.0) and lie on the city terrain; at a
  // distance the depth buffer cannot separate them and they alternate frame to frame. Explicit layer priority instead:
  // soils behind (polygon offset +), roads in between, road paint in front (-).
  if (/^P2_(Ground_DrySoil|Estate_Ground|Orchard_Ground|Grass_Dry|Field_Crops|Plot_Paving)$|^P4_(Lawn_Base|Planting_Mulch)$|^P3_(Planting_Soil|Median_Soil_Grass)$/.test(m.name)) { m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 3; }
  if (/^P3_Road_Paint$/.test(m.name)) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -3; }
  if (/Leaf|Flower|Reed/.test(m.name)) { m.roughness = 0.85; m.metalness = 0; }
  if (/Interior_Window/.test(m.name)) { m.emissiveIntensity = 0.1; m.color.setHex(0x1b1c1f); }      // v32: day look, interior lights off
  if (/Shop_Interior/.test(m.name)) { m.emissiveIntensity = 0.35; }
  if (/Glass_(Window|Shop)/.test(m.name)) {                 // v32: dark reflective glazing that mirrors the sky
    m.transmission = 0; m.color.setHex(0x3b4f61); m.metalness = 0.62; m.roughness = 0.05; m.envMapIntensity = 1.6; m.transparent = true; m.opacity = 0.93; m.depthWrite = true;   // v34: lighter glazing mirroring the sky (was nearly black)
    if (!L35) {                                               // v36: credible reflections, pane-to-pane variation
      m.color.setHex(0x52687c); m.metalness = 0.82; m.roughness = 0.035; m.envMapIntensity = 2.3; m.opacity = 0.96;
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vGW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW;')
          .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 cG = floor(vGW / vec3(1.6, 3.0, 1.6)); float hG = fract(sin(dot(cG, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          diffuseColor.rgb *= 0.78 + 0.42 * hG; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 1.0, 0.92), step(0.82, hG));`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(0.02, 0.09, fract(hG * 7.31));');
      };
      m.customProgramCacheKey = () => 'glass36';
    }
  } else if (/Glass_Rail|Glass_Shelter/.test(m.name)) { m.transmission = 0; m.transparent = true; m.opacity = L35 ? 0.32 : 0.38; m.metalness = 0.6; m.roughness = 0.05; m.envMapIntensity = L35 ? 1.4 : 1.9; m.depthWrite = false; if (!L35) m.color.setHex(0x9fb8bd); }
  if (m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = 0.38; m.roughness = 0.05; m.metalness = 0.2; m.depthWrite = false; }
  if (m.map) m.map.anisotropy = 4;
}
// merge static meshes per (block | environment) x material x vertex layout: ~14 000 draw calls -> a few hundred
window.__nl_t.fix0 = Math.round(performance.now() - T0);
model.updateMatrixWorld(true);
const buckets = new Map();
// Foliage = 10.5 M of the 11.7 M triangles (leaf cards). Thinned in the browser: a share of the real leaf cards is kept and
// each kept card is enlarged around its own centre, so crowns keep their real shape and colour with far fewer triangles.
const FOLIAGE = /^(P4_Leaf_(?!DatePalm)|M_Leaf_Core|P4_Shrub_Core)/;
const NEAR = new THREE.Box3(V(-110, -10, -90), V(55, 120, 30));        // around the five blocks (forecourt, courtyard, street)
function thin(geo, keep, grow, mw) {                       // one pass on raw arrays, world transform included
  const P = geo.attributes.position.array, Nn = geo.attributes.normal.array, I = geo.index ? geo.index.array : null;
  const nt = (I ? I.length : P.length / 3) / 3, lim = keep * 1000, e = mw.elements;
  let kept = 0;
  for (let t = 0; t < nt; t++) if (((t * 2654435761) >>> 0) % 1000 < lim) kept++;
  const op = new Float32Array(kept * 9), on = new Float32Array(kept * 9);
  const nm = new THREE.Matrix3().getNormalMatrix(mw).elements;
  let o = 0;
  for (let t = 0; t < nt; t++) {
    if (((t * 2654435761) >>> 0) % 1000 >= lim) continue;
    const a = I ? I[3 * t] : 3 * t, b = I ? I[3 * t + 1] : 3 * t + 1, c = I ? I[3 * t + 2] : 3 * t + 2;
    const mx = (P[3 * a] + P[3 * b] + P[3 * c]) / 3, my = (P[3 * a + 1] + P[3 * b + 1] + P[3 * c + 1]) / 3, mz = (P[3 * a + 2] + P[3 * b + 2] + P[3 * c + 2]) / 3;
    for (let k = 0; k < 3; k++) { const v = k === 0 ? a : k === 1 ? b : c;
      const x = mx + (P[3 * v] - mx) * grow, y = my + (P[3 * v + 1] - my) * grow, z = mz + (P[3 * v + 2] - mz) * grow;
      op[o] = e[0] * x + e[4] * y + e[8] * z + e[12]; op[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; op[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const nx = Nn[3 * v], ny = Nn[3 * v + 1], nz = Nn[3 * v + 2];
      const qx = nm[0] * nx + nm[3] * ny + nm[6] * nz, qy = nm[1] * nx + nm[4] * ny + nm[7] * nz, qz = nm[2] * nx + nm[5] * ny + nm[8] * nz, l = Math.hypot(qx, qy, qz) || 1;
      on[o] = qx / l; on[o + 1] = qy / l; on[o + 2] = qz / l; o += 3;
    }
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.BufferAttribute(op, 3)); r.setAttribute('normal', new THREE.BufferAttribute(on, 3));
  return r;
}
// Split a WORLD-space geometry into the triangles standing on the blocks A+B slab above the podium (cut with the section)
// and the others (scenery). Returns [[geometry, 'B'|'ENV'], ...] without empty parts.
const AB_BOX = { x0: -39.5, x1: 34.5, z0: -25.5, z1: 4.5, y0: 6.3 };
function splitAB(g) {
  g.computeBoundingBox(); const bb = g.boundingBox;
  if (bb.max.x < AB_BOX.x0 || bb.min.x > AB_BOX.x1 || bb.max.z < AB_BOX.z0 || bb.min.z > AB_BOX.z1 || bb.max.y < AB_BOX.y0) return [[g, 'ENV']];
  const src = g.index ? g.toNonIndexed() : g, P = src.attributes.position.array, nt = P.length / 9, inside = new Uint8Array(nt);
  let nin = 0;
  for (let t = 0; t < nt; t++) {
    const x = (P[9 * t] + P[9 * t + 3] + P[9 * t + 6]) / 3, y = (P[9 * t + 1] + P[9 * t + 4] + P[9 * t + 7]) / 3, z = (P[9 * t + 2] + P[9 * t + 5] + P[9 * t + 8]) / 3;
    if (x > AB_BOX.x0 && x < AB_BOX.x1 && z > AB_BOX.z0 && z < AB_BOX.z1 && y > AB_BOX.y0) { inside[t] = 1; nin++; }
  }
  if (!nin) return [[g, 'ENV']];
  if (nin === nt) return [[src, 'B']];
  const pick = (want, n) => {
    const r = new THREE.BufferGeometry();
    for (const [k, at] of Object.entries(src.attributes)) {
      const s = at.itemSize, out = new at.array.constructor(n * 3 * s); let o = 0;
      for (let t = 0; t < nt; t++) if (inside[t] === want) { out.set(at.array.subarray(t * 3 * s, (t + 1) * 3 * s), o); o += 3 * s; }
      r.setAttribute(k, new THREE.BufferAttribute(out, s, at.normalized));
    }
    return r;
  };
  return [[pick(1, nin), 'B'], [pick(0, nt - nin), 'ENV']];
}
let proxied = 0;
const USERS = new Map();                                    // geometries shared by several objects (cars, trees...)
model.traverse((o) => { if (o.isMesh) USERS.set(o.geometry, (USERS.get(o.geometry) || 0) + 1); });
model.traverse((o) => {
  if (!o.isMesh) return;
  fixMat(o.material);
  if (/^P5_(Facade_Procedural|Roof_)/.test(o.material.name)) return;   // v32: Phase 2 generic white volumes -> replaced by city.js
  // v35 SEAMS: the generic Phase 2 soils around the plot covered the detailed city ground (0.6 m/px, real roads, land cover,
  // baked shadows) with their own colour and hard edges: green bands and roads cut short from above. They are dropped; the
  // city ground shows through everywhere outside the plot, so roads, soil colours and vegetation continue without a seam.
  if (/^P2_(Ground_DrySoil|Estate_Ground|Orchard_Ground|Grass_Dry|Field_Crops)$/.test(o.material.name)) return;
  if (FOLIAGE.test(o.material.name)) {
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld), near = NEAR.intersectsBox(bb);
    const g2 = IOS ? thin(o.geometry, near ? 0.12 : 0.05, near ? 2.3 : 3.4, o.matrixWorld)    // v35b iPhone: half the leaf cards (graphics memory)
      : thin(o.geometry, near ? (WEAK_GPU ? 0.2 : 0.3) : 0.08, near ? (WEAK_GPU ? 1.9 : 1.6) : 2.9, o.matrixWorld);   // v33: fuller shrubs around the blocks (v32 density on weak GPUs)
    // v32 (2026-11-29, user: "les plantes restent affichées" in the floor section): balcony foliage of blocks A/B goes with the
    // block (cut by the section), the rest stays scenery
    for (const [part, bb2] of splitAB(g2)) {
      const sig = bb2 + '|thin|' + o.material.uuid;
      if (!buckets.has(sig)) buckets.set(sig, { b: bb2, mat: o.material, geos: [] });
      buckets.get(sig).geos.push(part);
    }
    proxied++; return;
  }
  const g = o.geometry;
  let b = blockOf(o);
  if (!b) {                                                  // roof signs etc. standing on blocks A/B: cut with them
    g.computeBoundingBox(); const bb = g.boundingBox.clone().applyMatrix4(o.matrixWorld), c = bb.getCenter(new THREE.Vector3());
    if (bb.min.y > 8 && c.x > -37.5 && c.x < 32.5 && c.z > -23.5 && c.z < 2.5) b = 'B';
  }
  b = b || 'ENV';
  const c = USERS.get(g) > 1 ? g.clone() : g; c.applyMatrix4(o.matrixWorld);   // in place unless shared by several objects
  for (const k of Object.keys(c.morphAttributes)) delete c.morphAttributes[k];
  // scenery pieces (planters, shrubs...) standing on the A/B balconies go with the block, so the floor section cuts them too
  for (const [part, bb2] of b === 'ENV' ? splitAB(c) : [[c, b]]) {
    const sig = [bb2, o.material.uuid, !!part.index, Object.keys(part.attributes).sort().join(',')].join('|');
    if (!buckets.has(sig)) buckets.set(sig, { b: bb2, mat: o.material, geos: [] });
    buckets.get(sig).geos.push(part);
  }
});
window.__nl_t.thin = Math.round(performance.now() - T0);
// v33: the Phase 2 plot was one beige tiled surface; the developer renders show lawns and planted beds around the blocks:
// it takes the lawn texture, coloured by the land-cover map (lawn with darker beds, city_ground_p2.jpg)
{ const mats = new Map(); model.traverse((o) => o.isMesh && mats.set(o.material.name, o.material));
  const plot = mats.get('P2_Plot_Paving'), lawn = mats.get('P4_Lawn_Base');
  // the GLB 'leafy_grass' texture is in fact brown leaf litter (mean RGB 151,131,89): the lawns read as sand from above.
  // Green lawn texture made from Poly Haven 'sparse_grass' (CC0): its relief kept, recoloured to a maintained Mediterranean lawn
  if (lawn) { lawn.map = LAWN_D; lawn.normalMap = LAWN_N; lawn.normalScale.set(0.7, 0.7); lawn.roughnessMap = null; lawn.roughness = 0.95; lawn.needsUpdate = true; }
  if (plot && lawn && lawn.map) { plot.map = lawn.map; plot.normalMap = lawn.normalMap; plot.roughnessMap = lawn.roughnessMap; plot.roughness = 1; plot.needsUpdate = true; }
  // the large mulch beds of the garden (sandy gravel) read as bare sand from above: ground-cover planting instead, darker green
  const mulch = mats.get('P4_Planting_Mulch');
  if (mulch && lawn && lawn.map) { mulch.map = lawn.map; mulch.normalMap = lawn.normalMap; mulch.roughnessMap = lawn.roughnessMap; mulch.color.setHex(0x9fb08a); mulch.roughness = 1; mulch.needsUpdate = true; } }
scene.remove(model);
const world = new THREE.Group(); scene.add(world);
function FREE() { this.array = null; }
for (const { b, mat, geos } of buckets.values()) {
  let g = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
  if (!g) { console.warn('merge failed', mat.name); continue; }
  geos.forEach((x) => x !== g && x.dispose());
  let m = mat;
  if (b === 'A' || b === 'B') {                          // own material copies so the section cut does not touch C/D/E
    if (!cloned.has(mat)) { const c = mat.clone(); c.clippingPlanes = [cutPlane]; c.clipShadows = true;
      if (c.normalMap) RELIEF.push(c);
      if (mat.onBeforeCompile) { c.onBeforeCompile = mat.onBeforeCompile; const k = mat.customProgramCacheKey(); c.customProgramCacheKey = () => k + '|cut'; }   // v33: keep the world-UV shader
      cloned.set(mat, c); }
    m = cloned.get(mat);
  }
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = !mat.transparent; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
  if (b === 'ENV') {                                    // scenery is never picked: free its CPU copy once uploaded to the GPU
    g.computeBoundingSphere(); g.computeBoundingBox();
    for (const at of Object.values(g.attributes)) at.onUpload(FREE);
    if (g.index) g.index.onUpload(FREE);
  }
  if (b !== 'ENV') { mesh.userData.block = b; blockMeshes[b].push(mesh); }
  world.add(mesh);
}
const inUse = new Set(world.children.map((m) => m.geometry));
gltf.scene.traverse((o) => o.geometry && !inUse.has(o.geometry) && o.geometry.dispose());
model.clear(); buckets.clear(); USERS.clear(); gltf.scene = gltf.scenes = gltf.parser = null; draco.dispose();   // let the decoded GLB be collected
console.info('foliage meshes thinned', proxied); window.__nl_t.merge = Math.round(performance.now() - T0);
const city = await buildCity(scene, { onProgress: (t) => (ldTxt.textContent = t), anisotropy: Math.min(TOUCH ? 4 : 8, renderer.capabilities.getMaxAnisotropy()), lite: TOUCH || MOBILE, ios: IOS, pre: CITY_PRE });
window.__nl_t.city = Math.round(performance.now() - T0); console.info('city', city.buildings, 'buildings', Math.round(city.tris), 'tris');

// ---------------------------------------------------------------- blocks: labels, bands
const blocks = {};
for (const [k, b] of Object.entries(BLK.blocks)) {
  const [x0, y0, , x1, y1, z1] = b.bounds;
  const units = Object.entries(UNITS.units).filter(([, u]) => u.block === k).map(([id]) => id);
  blocks[k] = { ...b, key: k, units, center: B2T((x0 + x1) / 2, (y0 + y1) / 2, z1 / 2), top: B2T((x0 + x1) / 2, (y0 + y1) / 2, z1 + 1),
    size: Math.max(x1 - x0, y1 - y0) };
}
const HERO = { A: V(0.55, 0, 1), B: V(-0.35, 0, 1), C: V(0.5, 0, -1), D: V(-0.5, 0, -1), E: V(-0.55, 0, 1) };
const labelsEl = $('labels');
for (const b of Object.values(blocks)) {
  const el = document.createElement('div'); el.className = 'blabel';
  const sub = b.units.length ? `${b.floors.length} étages · ${b.units.length} logements / étage courant`
    : (b.parts ? 'Bâtiment en gradins' : `${b.floors.length} étages`);
  el.innerHTML = `<b>${b.key}</b><small>Bloc ${b.key} · ${sub}</small>`;
  const bc = el.querySelector('b'); bc.onclick = (e) => { e.stopPropagation(); go({ block: b.key }); };   // v34: the circle is the click / tap zone
  bc.setAttribute('role', 'button'); bc.setAttribute('aria-label', 'Bloc ' + b.key);
  labelsEl.appendChild(el); b.label = el;
}
const band = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xc8a464, transparent: true, opacity: 0.45, depthWrite: false }));
band.visible = false; scene.add(band);
function showBand(k, f) {
  invalidate();
  if (!k || !f) { band.visible = false; return; }
  const [x0, y0, , x1, y1] = blocks[k].bounds, z = floorZ(f);
  band.position.copy(B2T((x0 + x1) / 2, (y0 + y1) / 2, z + 1.5)); band.scale.set(x1 - x0 + 1.2, 3.02, y1 - y0 + 1.2); band.visible = true;
}

// ---------------------------------------------------------------- floor section (blocks A+B share the vector plan)
const PI = UNITS.plan_image;
// v35b: the floor plan (4096 px, 37 MB of graphics memory) is loaded only when a floor is opened; phones take a 2048 px copy
let planTex = null;
const loadPlan = () => { if (planTex) return; planTex = new THREE.TextureLoader().load('data/' + (TOUCH || MOBILE ? PI.file.replace('.png', '_2k.png') : PI.file), () => invalidate());
  planTex.colorSpace = THREE.SRGBColorSpace; planTex.anisotropy = renderer.capabilities.getMaxAnisotropy(); plan.material.map = planTex; plan.material.needsUpdate = true; };
const plan = new THREE.Mesh(new THREE.PlaneGeometry(PI.w, PI.h).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ map: null, transparent: false, alphaTest: 0.5, toneMapped: false, color: 0xffffff }));   // opaque pass (alpha-tested): never drawn over the flats
plan.position.copy(P2T(PI.x0 + PI.w / 2, PI.y0 + PI.h / 2)); plan.visible = false; plan.receiveShadow = false; scene.add(plan);

const unitGroup = new THREE.Group(); unitGroup.visible = false; scene.add(unitGroup);
const C_UNIT = new THREE.Color(0x9aa3b0), C_TOUR = new THREE.Color(0x1f4e8c), C_HOVER = new THREE.Color(0xc8a464);
const TYPE_COL = { F3: new THREE.Color(0x1f8a7a), F4: new THREE.Color(0x1f4e8c), F5: new THREE.Color(0x7b3f8f) };
// flat border ribbon (WebGL lines are 1 px): a strip of width w drawn INSIDE the closed polygon pts (XZ plane)
function ribbon(pts, w) {
  const n = pts.length, pos = [];
  let area = 0; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a.x * b.z - b.x * a.z; }
  const s = area > 0 ? -1 : 1;                                   // inward side
  const off = (i) => {                                            // mitred inward offset of vertex i
    const p = pts[(i - 1 + n) % n], c = pts[i], q = pts[(i + 1) % n];
    const n1 = new THREE.Vector2(-(c.z - p.z), c.x - p.x).normalize().multiplyScalar(s), n2 = new THREE.Vector2(-(q.z - c.z), q.x - c.x).normalize().multiplyScalar(s);
    const m = n1.clone().add(n2); const l = m.length() < 1e-6 ? n1 : m.normalize(); const k = w / Math.max(0.35, l.dot(n1));
    return new THREE.Vector3(c.x + l.x * k, c.y, c.z + l.y * k);
  };
  const inner = pts.map((_, i) => off(i));
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], ai = inner[i], bi = inner[(i + 1) % n];
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, bi.x, bi.y, bi.z, a.x, a.y, a.z, bi.x, bi.y, bi.z, ai.x, ai.y, ai.z);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g;
}
const unitMeshes = [];
for (const [id, u] of Object.entries(UNITS.units)) {
  const pts = u.poly.map(([x, y]) => new THREE.Vector2(x - 88, -(y - 70.82)));        // shape in XY, rotated to XZ below
  const shape = new THREE.Shape(pts);
  const lot = LOTS[id] || {};
  // v32 (2026-11-29, user: "chaque appartement affiché avec des bordures"): every flat gets a clear 30 cm border, coloured by
  // type (F3 teal, F4 blue, F5 plum); the tour flats keep their "· visite" label
  const base = TYPE_COL[lot.Type] || C_UNIT;
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: base, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false }));
  const line = new THREE.Mesh(ribbon(u.poly.map(([x, y]) => P2T(x, y, 0)), 0.32),
    new THREE.MeshBasicMaterial({ color: base, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  line.position.y = 0.02; mesh.renderOrder = 2; line.renderOrder = 3;   // always over the plan
  const g = new THREE.Group(); g.add(mesh, line); unitGroup.add(g);
  const cx = u.poly.reduce((s, p) => s + p[0], 0) / u.poly.length, cy = u.poly.reduce((s, p) => s + p[1], 0) / u.poly.length;
  const el = document.createElement('div'); el.className = 'ulabel hidden' + (lot['Visite virtuelle'] ? ' tour' : ''); el.textContent = id; labelsEl.appendChild(el);
  Object.assign(mesh.userData, { id, base, line, label: el, anchor: P2T(cx, cy, 0), type: lot.Type || '' });
  unitMeshes.push(mesh);
}
function setFloorSection(f) {
  const on = !!f;
  if (on) loadPlan();
  const z = on ? floorZ(f) : 0;
  cutPlane.constant = on ? z + 1.35 : 1e5;                // architectural section at 1.35 m above the floor
  plan.visible = unitGroup.visible = on;
  plan.position.y = z + 0.06; unitGroup.position.y = z + 0.1;
  renderer.shadowMap.needsUpdate = true;
  for (const m of unitMeshes) m.userData.label.classList.toggle('hidden', !on);
}

// ---------------------------------------------------------------- camera flights
let flight = null;
// v32 (2026-11-29, user: "il fait genre une cut, c'est pas une animation"): the camera now SWINGS around the residence
// (its offset to the target is interpolated in azimuth / elevation / distance, not in a straight line), lasts 2-3.4 s
// depending on the move, eases in and out gently, and never skips: a slow frame (shader warm-up, panel layout) pauses
// the clock instead of jumping ahead. Reduced-motion users get a short, plain glide (1.2 s) instead of a cut.
const sph = (o) => { const r = o.length(); return { r, az: Math.atan2(o.x, o.z), el: Math.asin(Math.max(-1, Math.min(1, o.y / Math.max(r, 1e-6)))) }; };
function fly(pos, target, dur) {
  const p0 = camera.position.clone(), t0 = controls.target.clone();
  const a = sph(p0.clone().sub(t0)), b = sph(pos.clone().sub(target));
  let daz = b.az - a.az; daz -= Math.round(daz / (2 * Math.PI)) * 2 * Math.PI;           // shortest way round
  const travel = p0.distanceTo(pos) + t0.distanceTo(target);
  const auto = Math.min(3.4, Math.max(2.0, 1.7 + 0.45 * Math.abs(daz) + travel / 450));
  const d = REDUCED ? 1.2 : dur === undefined ? auto : Math.max(dur, 0.6);
  flight = { p0, t0, p1: pos, t1: target, a, b, daz, el: 0, last: 0, d: d * 1000, swing: !REDUCED,
    lift: REDUCED ? 0 : Math.min(30, 0.12 * p0.distanceTo(pos)) };                         // small arc over the roofs
  invalidate();
}
const ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);                                 // gentle in and out
const O_ = new THREE.Vector3();
// ---------------------------------------------------------------- v36: guided outdoor walks
// Each walk is a smooth curve (Catmull-Rom) for the eye and one for the look-at point, travelled at a speed that rises and
// falls gently (no jerk at start or stop). Eye height 1.65 m above the ground at street level. Touching or dragging the
// scene stops the walk where it is; the user then keeps a natural street-level framing (camera allowed down to the horizon).
const WALKS = {
  // in front of blocks A and B, on the forecourt along the airport road, then past block E
  rue: { dur: 34, eye: [[70, 1.65, 30], [42, 1.65, 27], [14, 1.65, 26], [-14, 1.65, 26], [-42, 1.65, 27], [-66, 1.65, 28], [-84, 1.65, 33]],
         look: [[34, 8, 2], [12, 9.5, 0], [-8, 10, 0], [-28, 10, 0], [-50, 9.5, -2], [-62, 9, -6], [-66, 9, -10]] },
  // from the east garden, across the courtyard between the street row (A, B) and the rear row (C, D), out to the west
  entre: { dur: 32, eye: [[78, 1.65, -10], [52, 1.65, -24], [30, 1.65, -27], [8, 1.65, -27], [-16, 1.65, -27], [-38, 1.65, -27], [-60, 1.65, -32]],
           look: [[40, 6, -26], [16, 6.5, -27], [-6, 7, -28], [-28, 7, -28], [-50, 6.5, -30], [-75, 6, -34], [-95, 6, -36]] },
  // a full turn around the five blocks at a low drone height
  tour: { dur: 40, ring: true },
};
let walk = null;
const LIM = { maxPolar: controls.maxPolarAngle, minDist: controls.minDistance };
// v36: pedestrian mode = the eye may stay at 1.65 m and LOOK UP at the facades (camera below its target, polar angle > 90 deg);
// a floor keeps the eye above the ground
let street = false;
function streetLimits(on) { street = on; controls.maxPolarAngle = on ? Math.PI * 0.7 : LIM.maxPolar; controls.minDistance = on ? 1 : LIM.minDist; }
window.__nl_street = streetLimits;
function startWalk(k) {
  if (lmMode) setLandmarkMode(false);
  if (state.block || state.floor || state.unit) go({});
  const W = WALKS[k]; let eye, look;
  if (W.ring) {
    eye = []; look = [];
    for (let i = 0; i <= 12; i++) { const a = 0.9 + (i / 12) * Math.PI * 2; eye.push(V(CEN.x + 190 * Math.sin(a), 95, CEN.z + 190 * Math.cos(a))); look.push(V(CEN.x, 22, CEN.z)); }
  } else { eye = W.eye.map((p) => V(...p)); look = W.look.map((p) => V(...p)); }
  const ce = new THREE.CatmullRomCurve3(eye, false, 'centripetal'), cl = new THREE.CatmullRomCurve3(look, false, 'centripetal');
  streetLimits(!W.ring);
  // glide from the current view to the first point of the walk, then travel the walk
  walk = { k, ce, cl, d: W.dur * 1000, el: 0, last: 0 };
  fly(ce.getPoint(0), cl.getPoint(0), 2.2);
  document.querySelectorAll('#walkbar button[data-w]').forEach((b) => b.classList.toggle('on', b.dataset.w === k));
  $('walk-stop').classList.remove('hidden'); invalidate();
}
function stopWalk(resetUi = true) {
  walk = null; $('walk-stop').classList.add('hidden');
  document.querySelectorAll('#walkbar button[data-w]').forEach((b) => b.classList.remove('on'));
  if (resetUi) invalidate();
}
// travelled share of the walk with a gentle speed profile: accelerates over the first 12 %, cruises, slows over the last 12 %
const walkS = (u) => { const a = 0.12, v = 1 / (1 - a); if (u < a) return v * u * u / (2 * a); if (u > 1 - a) { const w = 1 - u; return 1 - v * w * w / (2 * a); } return v * (u - a / 2); };
function stepWalk(now) {
  if (!walk || flight) { if (walk) walk.last = 0; return false; }
  if (walk.last) walk.el += Math.min(now - walk.last, 34); walk.last = now;
  const u = Math.min(1, walk.el / walk.d), s = walkS(u);
  camera.position.copy(walk.ce.getPointAt(s)); controls.target.copy(walk.cl.getPointAt(s));
  if (u >= 1) stopWalk();
  return true;
}
for (const b of document.querySelectorAll('#walkbar button[data-w]')) b.onclick = () => startWalk(b.dataset.w);
$('walk-stop').onclick = () => stopWalk();
window.__nl_walk = { start: startWalk, stop: stopWalk, active: () => (walk ? walk.k : null) };
function stepFlight(now) {
  if (!flight) return;
  const f = flight;
  if (f.last) f.el += Math.min(now - f.last, 34); f.last = now;                         // a long frame does not make the camera jump
  const k = Math.min(1, f.el / f.d), e = ease(k);
  controls.target.lerpVectors(f.t0, f.t1, e);
  if (f.swing) {
    const r = Math.exp(Math.log(Math.max(f.a.r, 1)) * (1 - e) + Math.log(Math.max(f.b.r, 1)) * e);
    const az = f.a.az + f.daz * e, el = f.a.el + (f.b.el - f.a.el) * e;
    O_.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(r);
    camera.position.copy(controls.target).add(O_);
  } else camera.position.lerpVectors(f.p0, f.p1, e);
  camera.position.y += Math.sin(Math.PI * e) * f.lift;
  if (k >= 1) { camera.position.copy(f.p1); controls.target.copy(f.t1); flight = null; }
}
controls.addEventListener('start', () => { flight = null; if (walk) stopWalk(false); });                           // the user grabs the camera: stop the flight there
const CEN = V(-27, 12, -30);                                     // centre of the five blocks (three.js): pivot of the global views
const HOME = { pos: V(105, 215, 175), target: CEN.clone() };
function heroView(k) {
  const b = blocks[k], d = HERO[k].clone().normalize(), dist = b.size * (MOBILE ? 4.0 : 2.0) + (MOBILE ? 45 : 30);
  return { pos: b.center.clone().addScaledVector(d, dist * 1.12).add(V(0, 30, 0)), target: b.center.clone().add(V(0, 9, 0)) };   // v34: wider and higher, roof marker in frame
}
function floorView(f) {                                       // oblique top view of the A+B section, from the street side
  const z = floorZ(f), t = P2T(85, 60, z);
  // phone (portrait): look along the building so its 70 m length runs up the screen
  return { pos: t.clone().add(MOBILE ? V(52, 118, 4) : V(6, 62, 44)), target: t };
}

// ---------------------------------------------------------------- UI state
const state = { block: null, floor: null, unit: null, type: null };
let tourOpen = null, tourPushed = false, lmMode = false, lmCur = null;
const panel = $('panel'), sheet = $('sheet');
function readHash() {
  const h = new URLSearchParams(location.hash.slice(1)), s = {};
  if (blocks[h.get('bloc')]) s.block = h.get('bloc');
  const f = +h.get('etage'); if (s.block && blocks[s.block].floors.includes(f)) s.floor = f;
  if (s.floor && UNITS.units[h.get('appt')]) s.unit = h.get('appt');
  if (s.unit && h.get('visite') === '1' && (LOTS[s.unit] || {})['Visite virtuelle']) s.tour = true;
  return s;
}
function writeHash(push = false) {
  const h = new URLSearchParams();
  if (state.block) h.set('bloc', state.block); if (state.floor) h.set('etage', state.floor); if (state.unit) h.set('appt', state.unit);
  if (tourOpen) h.set('visite', '1');
  const t = h.toString(), url = t ? '#' + t : location.pathname + location.search;
  push ? history.pushState(null, '', url) : history.replaceState(null, '', url);
}
function applyOffset() {                                   // phone: the bottom sheet covers the lower half -> lift the view
  if (MOBILE && state.block) camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.22, innerWidth, innerHeight);
  else camera.clearViewOffset();
}
function go(s, jump = false) {
  if (s && s.block && lmMode) setLandmarkMode(false);
  const prev = { ...state };
  const { tour: _t, ...ss } = s; Object.assign(state, { block: null, floor: null, unit: null }, ss);
  controls.enablePan = !!state.block;                      // global view: no panning, the residence stays the pivot
  if (walk) stopWalk(false); streetLimits(false);
  { const wb = document.getElementById('walkbar'); if (wb) wb.classList.toggle('in-block', !!state.block); }   // v36: walks start from the overall view

  if (state.block !== prev.block) state.type = null;
  const k = state.block, f = state.floor;
  const section = f && (k === 'A' || k === 'B');
  setFloorSection(section ? f : null);
  showBand(!section && k && f ? k : null, f);
  for (const b of Object.values(blocks)) {
    b.label.classList.toggle('hidden', !!section);
    b.label.classList.toggle('dim', !!k && b.key !== k); b.label.classList.toggle('sel', b.key === k);
  }
  renderCrumbs(); renderPanel(); renderSheet(); paintUnits(); writeHash(); applyOffset(); invalidate();
  if (jump) {                                               // deep link: place the camera directly
    const v = section ? floorView(f) : k ? heroView(k) : HOME;
    camera.position.copy(v.pos); controls.target.copy(v.target); flight = null; invalidate(); return;
  }
  if (state.unit) return;                                   // keep the camera when opening a sheet
  if (section && prev.floor !== f) { const v = floorView(f); fly(v.pos, v.target); }
  else if (!f && k && (prev.block !== k || prev.floor)) { const v = heroView(k); fly(v.pos, v.target); }
  else if (!k && (prev.block || prev.floor)) fly(HOME.pos.clone(), HOME.target.clone(), 2.0);
}
function renderCrumbs() {
  renderBlockbar();
  const c = $('crumbs'); c.innerHTML = '';
  const add = (t, s) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => go(s); c.appendChild(b); };
  if (!state.block) return;
  add('Résidence', {});
  add('Bloc ' + state.block, { block: state.block });
  if (state.floor) add(`Étage ${state.floor}`, { block: state.block, floor: state.floor });
  if (state.unit) add(state.unit, { block: state.block, floor: state.floor, unit: state.unit });
}
function renderPanel() {
  const k = state.block;
  panel.classList.toggle('hidden', !k); panel.classList.toggle('section', !!(state.floor && (k === 'A' || k === 'B')));
  if (!k) return;
  const b = blocks[k];
  $('p-eyebrow').textContent = 'NEW LINE Résidence';
  $('p-title').textContent = 'Bloc ' + k;
  $('p-sub').textContent = b.parts
    ? 'Bâtiment en gradins : E1 13 étages, E2 14 étages, E3 15 étages, au-dessus du rez-de-chaussée commercial.'
    : `Rez-de-chaussée commercial, ${b.floors.length} étages d'habitation${b.penthouse ? ' et penthouses avec piscines privées sur le toit' : ''}.`;
  const fl = $('floors'); fl.innerHTML = '<div class="lbl">Choisir un étage</div>';
  for (const f of [...b.floors].reverse()) {
    const btn = document.createElement('button'); btn.textContent = f; btn.className = f === state.floor ? 'on' : '';
    btn.onclick = () => go({ block: k, floor: f });
    btn.onmouseenter = () => { if (!state.floor && !MOBILE) showBand(k, f); };
    btn.onmouseleave = () => { if (!state.floor) showBand(null); };
    fl.appendChild(btn);
  }
  const section = state.floor && (k === 'A' || k === 'B');
  $('filters').classList.toggle('hidden', !section);
  if (section) {
    const chips = $('type-chips'); chips.innerHTML = '';
    const types = [...new Set(unitMeshes.map((m) => m.userData.type).filter(Boolean))].sort();
    for (const t of ['Tous', ...types]) {
      const c = document.createElement('button'); c.textContent = t;
      c.className = (state.type || 'Tous') === t ? 'on' : '';
      c.onclick = () => { state.type = t === 'Tous' ? null : t; renderPanel(); paintUnits(); };
      chips.appendChild(c);
    }
    // v34: the lots of the floor as buttons (same as tapping the plan): sheet, then the tour for A-1 and A-3
    const lots = $('lot-chips'); lots.innerHTML = '';
    for (const m of [...unitMeshes].sort((a, b) => a.userData.id.localeCompare(b.userData.id))) {
      const d = m.userData, tour = !!(LOTS[d.id] || {})['Visite virtuelle'];
      if (state.type && d.type !== state.type) continue;
      const c = document.createElement('button'); c.innerHTML = d.id + ' <small>' + d.type + (tour ? ' · visite' : '') + '</small>';
      c.className = (state.unit === d.id ? 'on ' : '') + (tour ? 'tour' : '');
      c.onclick = () => go({ block: state.block, floor: state.floor, unit: d.id });
      lots.appendChild(c);
    }
  }
  $('p-note').textContent = section
    ? `Coupe de l'étage ${state.floor} sur le plan vectoriel de l'étage courant (blocs A et B). Les étages concernés par ce plan sont à confirmer par Sopimem. Touchez un appartement pour sa fiche ; en bleu : visite virtuelle disponible.`
    : (k === 'A' || k === 'B' ? "Choisissez un étage pour voir la coupe et les appartements." :
      'Le découpage des appartements de ce bloc sera ajouté dès réception des plans.');
}
function fact(dt, v, fallback = 'Information à venir') {
  return `<dt>${dt}</dt><dd class="${v ? '' : 'na'}">${v || fallback}</dd>`;
}
function renderSheet() {
  const id = state.unit;
  sheet.classList.toggle('hidden', !id); document.body.classList.toggle('has-sheet', !!id);
  if (!id) return;
  const lot = LOTS[id] || {}, u = UNITS.units[id];
  $('s-eyebrow').textContent = `Bloc ${u.block} · étage ${state.floor}`;
  $('s-title').textContent = `Appartement ${id}${lot.Type ? ' · ' + lot.Type : ''}`;
  $('s-facts').innerHTML = fact('Type', lot.Type) + fact('Orientation', lot.Orientation)
    + fact('Étage', `${state.floor} (plan de l'étage courant)`) + fact('Surface', lot.Surface)
    + fact('Disponibilité', lot['Disponibilité'], 'À confirmer') + fact('Prix', lot.Prix, 'Sur demande') + fact('Plan 2D', lot['Plan 2D']);
  $('s-rooms').textContent = 'Pièces (plan) : ' + u.rooms + '.';
  const act = $('s-actions');
  act.innerHTML = lot['Visite virtuelle']
    ? '<button class="btn primary" id="s-enter">Entrer · visite virtuelle</button>'
    : '<span class="btn ghost">Visite bientôt disponible</span>';
  if (lot['Visite virtuelle']) $('s-enter').onclick = () => enterTour(id);
  const msg = `Bonjour, je suis intéressé(e) par l'appartement ${id}${lot.Type ? ' (' + lot.Type + ')' : ''}, bloc ${u.block}, étage ${state.floor}, de la résidence NEW LINE à Bab Ezzouar. Pouvez-vous me donner plus d'informations ?`;
  act.insertAdjacentHTML('beforeend', `<a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/${WA_NUM}?text=${encodeURIComponent(msg)}">Demander des informations · WhatsApp</a>`);
}

// ---------------------------------------------------------------- picking
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), tip = $('tip');
let hovered = null, down = null;
function pick(e, list) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.intersectObjects(list, false)[0] || null;
}
function paintUnits() {
  invalidate();
  for (const m of unitMeshes) {
    const d = m.userData, match = !state.type || d.type === state.type;
    const hot = hovered === m || state.unit === d.id;
    m.material.color.copy(hot ? C_HOVER : d.base); d.line.material.color.copy(hot ? C_HOVER : d.base);
    m.material.opacity = !match ? 0.04 : hot ? 0.5 : 0.22; d.line.material.opacity = match ? 0.95 : 0.2;
    d.label.style.opacity = match ? 1 : 0.3;
  }
}
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointermove', (e) => {
  if (!unitGroup.visible || e.pointerType === 'touch') return;
  const h = pick(e, unitMeshes), m = h ? h.object : null;
  if (m !== hovered) { hovered = m; paintUnits(); canvas.style.cursor = m ? 'pointer' : ''; }
  if (m) { tip.classList.remove('hidden'); tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px';
    tip.textContent = `${m.userData.id} · ${m.userData.type}${(LOTS[m.userData.id] || {})['Visite virtuelle'] ? ' · visite disponible' : ''}`; }
  else tip.classList.add('hidden');
});
canvas.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
  if (unitGroup.visible) {
    const h = pick(e, unitMeshes);
    if (h) { go({ block: UNITS.units[h.object.userData.id].block === state.block ? state.block : state.block, floor: state.floor, unit: h.object.userData.id }); return; }
  }
  if (!state.floor) {                                           // tap a building to select it
    const all = Object.values(blockMeshes).flat();
    const h = pick(e, all);
    if (h && h.object.userData.block && h.object.userData.block !== state.block) go({ block: h.object.userData.block });
  }
});
$('home').onclick = () => go({});
$('p-close').onclick = () => go({});
$('s-close').onclick = () => go({ block: state.block, floor: state.floor });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && tourOpen) { $('tour-back').click(); return; } if (e.key === 'Escape') go(state.unit ? { block: state.block, floor: state.floor } : state.floor ? { block: state.block } : {}); });

// ---------------------------------------------------------------- loop
const tmp = new THREE.Vector3();
// v34: the five A-E markers never overlap: when two circles are closer than 46 px, the farther one is lifted on a longer
// stem (the stem still points to its own roof), so a tap on A always opens A
function declutterBlocks() {
  const L = [];
  for (const b of Object.values(blocks)) {
    const el = b.label; el.style.setProperty('--lift', '0px');
    if (el.style.display === 'none' || el.classList.contains('hidden') || el.style.visibility === 'hidden') continue;
    tmp.copy(b.top).project(camera);
    L.push({ el, x: (tmp.x * 0.5 + 0.5) * innerWidth, y: (-tmp.y * 0.5 + 0.5) * innerHeight, z: tmp.z, lift: 0 });
  }
  L.sort((a, b) => a.z - b.z);                                // the nearest keeps its place
  // v35: no long stems any more (confusing from above): a marker may rise by 26 px at most; if it still overlaps a nearer
  // one it is hidden for this view (the block bar always gives access to every block)
  for (let i = 0; i < L.length; i++) {
    L[i].el.classList.remove('hid');
    const clash = (lift) => L.slice(0, i).some((o) => !o.hid && Math.abs(o.x - L[i].x) < 44 && Math.abs((o.y - o.lift) - (L[i].y - lift)) < 44);
    if (!clash(0)) continue;
    if (!clash(26)) { L[i].lift = 26; L[i].el.style.setProperty('--lift', '26px'); continue; }
    L[i].hid = true; L[i].el.classList.add('hid');
  }
}
function place(el, p) {
  tmp.copy(p).project(camera);
  const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
  el.style.display = vis ? '' : 'none';
  if (vis) el.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * innerWidth}px, ${(-tmp.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`;
}
function placeUnit(el, p) {
  tmp.copy(p).project(camera);
  el.style.left = (tmp.x * 0.5 + 0.5) * innerWidth + 'px'; el.style.top = (-tmp.y * 0.5 + 0.5) * innerHeight + 'px';
}
// v34 iPhone FIX: if the phone reclaims the graphics memory (WebGL context lost), the picture used to freeze while the DOM
// labels kept moving, then the buildings vanished. Now the labels are hidden and a clear message offers to restart the 3D
// at the same block / floor (the hash keeps them). Returning from the background forces a fresh frame.
const lostEl = document.createElement('div'); lostEl.id = 'gl-lost'; lostEl.className = 'hidden';
lostEl.innerHTML = '<div><b id="gl-t">Reprise de l’affichage 3D…</b><p id="gl-p">Le téléphone a libéré sa mémoire graphique. La scène revient au même bloc, au même étage et au même lot.</p><button class="btn primary hidden" id="gl-reload">Relancer la 3D</button></div>';
document.body.appendChild(lostEl);
// v35: automatic recovery. The current block / floor / lot are in the address (#bloc=..&etage=..&appt=..). When the browser
// gives the graphics context back (or the page comes back from the background), the 3D restarts by itself at the same place.
// At most 2 automatic restarts in 3 minutes; after that, or if nothing comes back within 4 s, the button is offered.
const autoRestart = () => {
  const now = Date.now(), log = JSON.parse(sessionStorage.getItem('nl_gl') || '[]').filter((t) => now - t < 180000);
  if (log.length >= 2) { showReloadBtn(); return; }
  log.push(now); sessionStorage.setItem('nl_gl', JSON.stringify(log)); writeHash(); location.reload();
};
const showReloadBtn = () => { $('gl-t').textContent = 'L’affichage 3D a été interrompu par l’appareil.'; $('gl-reload').classList.remove('hidden'); };
$('gl-reload').onclick = () => { sessionStorage.removeItem('nl_gl'); writeHash(); location.reload(); };
let glLost = false;
let glTimer = 0;
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); glLost = true; renderer.setAnimationLoop(null); labelsEl.style.visibility = 'hidden'; lostEl.classList.remove('hidden');
  clearTimeout(glTimer); glTimer = setTimeout(() => (document.visibilityState === 'visible' ? autoRestart() : 0), 4000); }, false);
canvas.addEventListener('webglcontextrestored', () => autoRestart(), false);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (renderer.getContext().isContextLost() || glLost) { lostEl.classList.remove('hidden'); labelsEl.style.visibility = 'hidden'; autoRestart(); return; }
  renderer.shadowMap.needsUpdate = true; invalidate();
});
window.__nl_gl = { lost: () => glLost, simulateLoss: () => renderer.getContext().getExtension('WEBGL_lose_context')?.loseContext() };
let rsT = 0;
const onResize = () => { camera.aspect = innerWidth / innerHeight; applyOffset(); camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight, false); if (composer) composer.setSize(innerWidth, innerHeight); invalidate(); };
addEventListener('resize', () => { if (!TOUCH) return onResize(); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); invalidate(); clearTimeout(rsT); rsT = setTimeout(onResize, 250); });   // v35b: debounced on phones
camera.position.copy(HOME.pos).add(V(60, 80, 120)); controls.target.copy(HOME.target);
controls.addEventListener('change', invalidate);
// adaptive resolution: if frames take > 36 ms while moving, render fewer pixels (back up when it is fast again)
const MAX_DPR = Math.min(devicePixelRatio, DPR_CAP);
let rscale = 1, lastF = 0, accF = 0, nF = 0;
// v32 detail by distance for modest GPUs: when the adaptive scale has dropped to 70 % or less, the neighbourhood beyond 2.6 km
// is not drawn (except in the wide landmark view) and the soft shadows are off (useAO). Full detail everywhere on fast GPUs.
let lowRelief = false; const reliefMats = RELIEF;
function applyTier() {
  const low = rscale <= 0.7;
  // 'Encore plus vert' (157 000 trees): on modest GPUs trees stop at 900 m (2.2 km in the wide view); buildings unchanged
  for (const m of city.group.children) if (m.userData.cityDist !== undefined) m.visible = !(low && (m.userData.tree ? m.userData.cityDist > (lmMode ? 2200 : 900) : !lmMode && m.userData.cityDist > 2600));
  // v33 on modest GPUs: no rooftop details on the neighbours, and the fine relief maps (stucco, pavers, lawn) are switched off
  for (const nm of ['CITY_PARAPETS', 'CITY_ROOF_CAGES', 'CITY_ROOF_TANKS']) { const o = city.group.getObjectByName(nm); if (o) o.visible = !low; }
  if (low !== lowRelief) { lowRelief = low; for (const m of reliefMats) { if (low && m.normalMap) NRM.set(m, m.normalMap); m.normalMap = low ? null : NRM.get(m) || m.normalMap; m.needsUpdate = true; } }
  invalidate();
}
function adapt(now) {
  if (lastF && now - lastF < 150) { accF += now - lastF; nF++; }
  lastF = now;
  if (nF < 12) return;
  const ms = accF / nF; accF = nF = 0;
  const prev = rscale;
  if (ms > 36 && rscale > 0.5) rscale = Math.max(0.5, rscale - (ms > 60 ? 0.25 : 0.15));
  else if (ms < 19 && rscale < 1) rscale = Math.min(1, rscale + 0.1);
  if (rscale !== prev) { renderer.setPixelRatio(MAX_DPR * rscale); renderer.setSize(innerWidth, innerHeight, false); }
  if (composer && rscale >= 0.99 && prev < 0.99) { composer.setPixelRatio(MAX_DPR); composer.setSize(innerWidth, innerHeight); }
  if (rscale !== prev) applyTier();
}
// ---------------------------------------------------------------- v32: Algiers landmarks (positions from OpenStreetMap)
// A label per landmark; off-screen ones stick to the screen edge with an arrow (direction). The card states what is really
// visible from block A, floor by floor (line of sight computed by tools/make_landmarks.py), with a real drone frame.
const LM = (city.landmarks || []).map((l) => ({ ...l, p3: V(l.pos[0], l.pos[2], -l.pos[1]) }));
const CARD = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
const PHOTO = {
  mosquee: ['assets/img/reperes/drone_mosquee_baie.jpg', 'Image réelle du drone (16/11/2026), prise à 84 m au-dessus du site : la résidence en chantier, le minaret et la baie.'],
  mer: ['assets/img/reperes/drone_baie.jpg', "Image réelle du drone (16/11/2026), prise à 110 m au-dessus du site : la baie d'Alger."],
};
const KM = (m) => (m / 1000).toFixed(1).replace('.', ',') + ' km';
// Bay label: pinned on the water just off the NEAREST shore (about 400 m out), searched on the terrain around the direction of
// the bay, instead of a point 3.7 km out that was often outside the frame.
{ const sea = LM.find((l) => l.id === 'mer');
  if (sea && city.zAt) {
    const a0 = Math.atan2(sea.pos[1] - 10.7, sea.pos[0] - 15.5), zs = city.zAt(sea.pos[0], sea.pos[1]); let best = null;
    for (let da = -0.7; da <= 0.7; da += 0.05) {
      const dx = Math.cos(a0 + da), dy = Math.sin(a0 + da);
      for (let r = 400; r < 6000; r += 25) {
        const x = 15.5 + dx * r, y = 10.7 + dy * r;
        if (city.zAt(x, y) < zs + 3) { if (!best || r < best.r) best = { r, x: x + dx * 400, y: y + dy * 400 }; break; }
      }
    }
    if (best) sea.p3 = V(best.x, zs + 8, -best.y);
  } }
for (const l of LM) {
  const el = document.createElement('div'); el.className = 'llabel hidden';
  el.innerHTML = `<span>${l.short}</span><small>${KM(l.dist_m)}</small>`;
  el.onclick = () => showLandmark(l.id); labelsEl.appendChild(el); l.el = el;
}
const A3 = V(15.5, 30, -10.7);                                  // block A (three.js coordinates)
const nlMark = document.createElement('div'); nlMark.className = 'llabel hidden'; nlMark.innerHTML = '<span style="background:#14171c">NEW LINE</span>';
nlMark.onclick = () => $('wide').click(); labelsEl.appendChild(nlMark);
function floorsText(v) {
  const fl = ['1', '4', '7', '10', '13', '15'].filter((f) => v[f] > 0);
  if (!fl.length) return null;
  const part = fl.some((f) => v[f] < 5);
  return `à partir du ${fl[0] === '1' ? '1er' : fl[0] + 'e'} étage${part ? ', depuis une partie de la façade seulement' : ''}`;
}
// Wide view framed so that the residence AND every landmark are on screen with their label (searched around the residence,
// closest camera that fits, for the current screen shape); falls back to the old framing.
function wideView() {
  const c = new THREE.Vector3(); LM.forEach((l) => c.add(l.p3)); c.multiplyScalar(1 / Math.max(1, LM.length)); c.y = 0;
  const d = A3.clone().setY(0).sub(c).normalize();
  const old = { pos: A3.clone().addScaledVector(d, MOBILE ? 2600 : 1900).add(V(0, MOBILE ? 1700 : 1150, 0)), target: A3.clone().lerp(c, 0.42).setY(0) };
  // v32 (2026-11-29, user: "quand je fais la rotation, elle reste au centre"): the pivot of the wide view is the CENTRE OF THE
  // RESIDENCE, so turning around keeps NEW LINE in the middle; the search only picks distance / angle so all landmarks fit.
  const cam = camera.clone(); cam.clearViewOffset(); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
  const pts = [A3.clone().setY(40), ...LM.map((l) => l.p3)], P = new THREE.Vector3(), target = CEN.clone().setY(0);
  const XM = 1 - 2 * 95 / innerWidth;                            // keep each label (about 190 px wide) inside the screen
  let fallback = null;                                            // phones: the framing that overflows the least
  for (const dist of [2400, 3000, 3700, 4500, 5500, 6500, 7500, 8500]) {
    let best = null;
    for (let az = 0; az < 360; az += 5) {
      const a = (az * Math.PI) / 180;
      for (const pitch of [0.62, 0.75, 0.9, 1.05]) {
        const pos = target.clone().add(V(Math.sin(a) * Math.cos(pitch), Math.sin(pitch), Math.cos(a) * Math.cos(pitch)).multiplyScalar(dist));
        cam.position.copy(pos); cam.lookAt(target); cam.updateMatrixWorld();
        let over = 0, spread = 0;
        for (const p of pts) { P.copy(p).project(cam); over = Math.max(over, P.z > 1 ? 9 : 0, Math.abs(P.x) - XM, P.y - 0.74, -0.86 - P.y); spread += Math.abs(P.x) + Math.abs(P.y); }
        if (over <= 0 && (!best || spread > best.spread)) best = { pos, target: target.clone(), spread };
        if (!fallback || over < fallback.over - 1e-3) fallback = { pos, target: target.clone(), over };
      }
    }
    if (best) return best;
  }
  if (fallback) return fallback;
  return old;
}
function setLandmarkMode(on) {
  lmMode = on;                                               // landmark labels: placeLandmarks() shows them (pinned) in all views
  if (on) controls.enablePan = false;
  for (const b of Object.values(blocks)) b.label.style.visibility = on ? 'hidden' : '';     // one marker for the residence in the wide view
  nlMark.classList.toggle('hidden', !on);
  const wb = document.getElementById('walkbar'); if (wb) wb.style.display = on ? 'none' : '';   // v36: the wide-view labels near the top bar stay clear
  $('wide').textContent = on ? (MOBILE ? 'Retour' : 'Revenir à la résidence') : WIDE_TXT;
  applyTier();
  if (!on) { $('lm').classList.add('hidden'); lmCur = null; }
  invalidate();
}
function showLandmark(id) {
  const l = LM.find((x) => x.id === id); if (!l) return;
  if (!lmMode) { go({}); setLandmarkMode(true); }
  lmCur = id; const v = l.visible, cour = floorsText(v.cour), rue = floorsText(v.rue);
  $('lm-eyebrow').textContent = 'Repère · Alger'; $('lm-title').textContent = l.name;
  $('lm-facts').innerHTML = `<dt>Distance</dt><dd>${KM(l.dist_m)}</dd><dt>Direction</dt><dd>${CARD[Math.round(l.bearing / 22.5) % 16]} (cap ${l.bearing}°)</dd>`;
  const line = (lab, t, ang) => `<div>${lab} : ${t ? `<b class="ok">visible ${t}</b>` : `<b class="no">non visible</b>${ang > 80 ? ' (hors du champ de cette façade)' : ' (masqué par les bâtiments)'}`}</div>`;
  const roof = v.cour.toit || v.rue.toit;
  $('lm-vis').innerHTML = `<div class="eyebrow">Depuis le bloc A</div>${line('Façade côté cour', cour, v.cour.angle_facade)}${line('Façade côté rue', rue, v.rue.angle_facade)}`
    + `<div>Toit et penthouses : <b class="${roof ? 'ok' : 'no'}">${roof ? 'visible' : 'non visible'}</b></div>`
    + `<div class="note">Calcul de ligne de vue sur la maquette (relief et bâtiments). ${l.note}</div>`;
  const ph = PHOTO[id]; $('lm-photo').innerHTML = ph ? `<img src="${ph[0]}" alt="" loading="lazy"><figcaption>${ph[1]}</figcaption>` : '';
  $('lm-actions').innerHTML = '<button class="btn primary" id="lm-high">Voir depuis un point plus haut</button><button class="btn ghost" id="lm-wide" style="cursor:pointer">Vue élargie</button>';
  const d = l.p3.clone().sub(A3).setY(0).normalize();
  $('lm-high').onclick = () => fly(A3.clone().addScaledVector(d, -260).add(V(0, 190, 0)), A3.clone().lerp(l.p3, 0.5).setY(l.p3.y * 0.3));
  $('lm-wide').onclick = () => { const w = wideView(); fly(w.pos, w.target); };
  $('lm-src').textContent = 'Source : ' + l.source + '.';
  $('lm').classList.remove('hidden'); sheet.classList.add('hidden');
  fly(A3.clone().addScaledVector(d, -520).add(V(0, 330, 0)), A3.clone().lerp(l.p3, 0.45).setY(0), 2.0);
}
// v34: back from the wide view = back to the block / floor being explored (not always the home view)
let wideFrom = null;
$('wide').onclick = () => {
  if (lmMode) { setLandmarkMode(false); const f = wideFrom; wideFrom = null; if (f && f.block) go(f); else fly(HOME.pos.clone(), HOME.target.clone(), 1.8); return; }
  wideFrom = { block: state.block, floor: state.floor, unit: state.unit };
  go({}); setLandmarkMode(true); const w = wideView(); fly(w.pos, w.target, 2.2);
};
// v34: block bar, always reachable (also when a marker is hidden behind another block or off screen)
for (const bt of document.querySelectorAll('#blockbar button')) bt.onclick = () => go({ block: bt.dataset.b });
if (MOBILE) $('blockbar').appendChild($('wide'));             // phones: the wide view sits in the block bar, reachable from every block / floor
function renderBlockbar() { for (const bt of document.querySelectorAll('#blockbar button')) bt.classList.toggle('on', bt.dataset.b === state.block); }
$('lm-close').onclick = () => { $('lm').classList.add('hidden'); lmCur = null; };
function placeLandmarks() {
  // v32 (2026-11-29, user: labels "pas épinglés dans l'environnement"): the labels are pinned on the landmark itself (stem + dot)
  // in EVERY exterior view, not only in the wide view. Outside the wide view an off-screen landmark is simply not shown
  // (no edge arrows), and they are hidden in the floor section and during a tour.
  const W = innerWidth, H = innerHeight, m = 24;
  if (!lmMode) {
    const show = !tourOpen && !street && !(state.floor && (state.block === 'A' || state.block === 'B'));   // v36: not at street level (they floated over the facades)
    for (const l of LM) {
      tmp.copy(l.p3).project(camera);
      const x = (tmp.x * 0.5 + 0.5) * W, y = (-tmp.y * 0.5 + 0.5) * H;
      const on = show && tmp.z < 1 && x > m && x < W - m && y > 70 && y < H - 20;
      l.el.classList.toggle('hidden', !on); l.el.classList.remove('edge');
      if (on) { const hw = (l.el.offsetWidth || 160) / 2 + 6; l.el.style.transform = `translate(${Math.min(W - hw, Math.max(hw, x))}px, ${y}px) translate(-50%, -100%)`; }
    }
    return;
  }
  tmp.copy(A3).setY(62).project(camera);
  nlMark.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * innerWidth}px, ${(-tmp.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`;
  nlMark.style.display = tmp.z < 1 ? '' : 'none';
  for (const l of LM) {
    l.el.classList.remove('hidden');
    tmp.copy(l.p3).project(camera);
    let x = (tmp.x * 0.5 + 0.5) * W, y = (-tmp.y * 0.5 + 0.5) * H; const behind = tmp.z > 1;
    if (behind) { x = W - x; y = H - y; }
    const off = behind || x < m || x > W - m || y < 70 || y > H - 20;
    l.el.classList.toggle('edge', off);
    if (off) {                                                  // clamp to the screen edge, arrow towards the landmark
      const cx = W / 2, cy = H / 2; let dx = x - cx, dy = y - cy; if (behind) { dx *= 50; dy *= 50; }
      const k = Math.min((W / 2 - m) / Math.abs(dx || 1e-6), (H / 2 - 100) / Math.abs(dy || 1e-6));
      x = cx + dx * k; y = cy + dy * k; l.el.style.setProperty('--rot', (Math.atan2(dy, dx) * 180) / Math.PI + 'deg');
      const hw = (l.el.offsetWidth || 160) / 2 + 6; x = Math.min(W - hw, Math.max(hw, x));   // v33: the whole label stays on screen (phones)
      l.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    } else { const hw = (l.el.offsetWidth || 160) / 2 + 6; l.el.style.transform = `translate(${Math.min(W - hw, Math.max(hw, x))}px, ${y}px) translate(-50%, -100%)`; }   // v34: label fully on screen
  }
}

// v32: ground-truth ambient occlusion (GTAO) = soft shade under the balconies and at the foot of the walls. Desktop GPUs only;
// switched off automatically when the frame rate drops (adaptive scale < 1), on touch devices and in the floor section.
let composer = null, aoWanted = !TOUCH && !MOBILE && !/noao/.test(location.search);
function buildComposer() {
  const w = innerWidth, h = innerHeight, pr = renderer.getPixelRatio();
  const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { samples: 4, type: THREE.HalfFloatType });
  composer = new EffectComposer(renderer, rt); composer.setPixelRatio(pr); composer.setSize(w, h);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, w, h); ao.blendIntensity = LOOK.ao;
  ao.updateGtaoMaterial({ radius: LOOK.aoR, distanceExponent: 1.2, thickness: 1.2, scale: 1.15, samples: 12, screenSpaceRadius: false });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  composer.addPass(ao); composer.addPass(new OutputPass());
}
if (aoWanted) { try { buildComposer(); } catch (e) { console.warn('AO off', e); composer = null; } }
let camDist = 300;
const useAO = () => composer && rscale >= 0.99 && camDist < 700 && !(state.floor && (state.block === 'A' || state.block === 'B'));   // v34: no AO from far away (shimmer, cost)
window.__nl_ao = () => !!useAO();
// v36: no frame is drawn behind the loading screen before the warm-up: the first frame used to compile every shader at once
// (~4 s frozen on a PC, more on phones); the warm-up compiles them in parallel (compileAsync) instead
let booted = false;
function loop(now) {
  if (!booted) return;
  const moving = !!flight | stepWalk(now); stepFlight(now);
  const changed = controls.update();
  if (street && camera.position.y < 1.2) camera.position.y = 1.2;
  // v34 FLICKER FIX: near plane follows the camera distance (1 m in the street, up to 40 m from 4 km up) so the depth
  // precision stays fine at every zoom level
  camDist = camera.position.distanceTo(controls.target);
  const nr = Math.min(40, Math.max(0.8, camDist * 0.012));
  if (Math.abs(nr - camera.near) > camera.near * 0.08) { camera.near = nr; camera.updateProjectionMatrix(); }
  if (!(dirty || moving || changed)) { lastF = 0; return; }       // nothing moves: no frame (battery, GPU)
  dirty = false; adapt(now);
  const tR = performance.now(), pr0 = renderer.info.programs ? renderer.info.programs.length : 0;
  if (useAO()) composer.render(); else renderer.render(scene, camera);   // labels after the render: camera matrices are up to date
  if (window.__rt && window.__rt.length < 40) window.__rt.push([Math.round(performance.now() - tR), (renderer.info.programs ? renderer.info.programs.length : 0) - pr0, useAO() ? 'ao' : 'plain', Math.round(camDist)]);
  for (const b of Object.values(blocks)) { b.label.style.left = '0'; b.label.style.top = '0'; place(b.label, b.top); }
  declutterBlocks();
  if (unitGroup.visible) for (const m of unitMeshes) placeUnit(m.userData.label, m.userData.anchor.clone().setY(unitGroup.position.y));
  placeLandmarks();
}
renderer.setAnimationLoop(loop);
window.__nl_scale = () => rscale;

// ---------------------------------------------------------------- step 5: "Entrer" -> the apartment tour in the same page
// The camera dives towards the apartment, a short fade, then the existing web tour (visites/<APT>/) opens on top;
// the 3D is paused while the tour runs (GPU and battery). "Retour" (or the phone's back button) returns to the floor.
function enterTour(id, instant = false) {
  const lot = LOTS[id]; if (!lot || !lot['Visite virtuelle'] || tourOpen) return;
  if (instant) { openTour(id, false); return; }
  if (REDUCED) { openTour(id); return; }
  const m = unitMeshes.find((x) => x.userData.id === id), a = m.userData.anchor.clone().setY(floorZ(state.floor) + 1.5);
  fly(a.clone().add(MOBILE ? V(14, 16, 0) : V(0, 14, 11)), a, 1.1);
  setTimeout(() => $('fade').classList.add('on'), 750);
  setTimeout(() => openTour(id), 1250);
}
function openTour(id, push = true) {
  tourOpen = id; tourPushed = push; $('blockbar').classList.add('hidden');
  $('tour-frame').src = (LOTS[id] || {})['Visite virtuelle'] + '?v=20261128';
  $('tour-back-t').textContent = state.floor ? `Retour à l'étage ${state.floor}` : 'Retour';
  $('tour').classList.remove('hidden'); renderer.setAnimationLoop(null);
  writeHash(push);
  setTimeout(() => $('fade').classList.remove('on'), 200);
}
function closeTour() {
  if (!tourOpen) return;
  tourOpen = null; tourPushed = false; $('blockbar').classList.remove('hidden');
  $('tour').classList.add('hidden'); $('tour-frame').src = 'about:blank';
  renderer.setAnimationLoop(loop); invalidate();
  if (state.floor) { const v = floorView(state.floor); fly(v.pos, v.target, 1.2); }
  writeHash();
}
$('tour-back').onclick = () => closeTour();     // v34: the button always closes the tour itself (history.back() could land on an older tour entry); the phone's back button still works through popstate
renderer.shadowMap.needsUpdate = true; window.__nl_t.pre = Math.round(performance.now() - T0);
ldTxt.textContent = 'Derniers réglages…';
try {                                                        // v32: no hitch on the first camera move
  // v35b: the sky HDRI (environment of every material) and the relief textures are in place BEFORE shaders are compiled and
  // the views warmed up, so nothing new is prepared during the arrival move (max 5 s wait, then we go on)
  HDR_READY.then(() => (window.__nl_t.hdr = Math.round(performance.now() - T0))); Promise.all(TEX_WAIT).then(() => (window.__nl_t.pbr = Math.round(performance.now() - T0)));
  // v36: phones wait at most 1.5 s for the relief / lawn textures (they used to hold the first interaction ~4 s on Android)
  await Promise.race([Promise.all([HDR_READY, ...TEX_WAIT]), new Promise((r) => setTimeout(r, TOUCH || MOBILE ? 1500 : 5000))]); window.__nl_t.tex = Math.round(performance.now() - T0);
  scene.traverse((o) => { const m = o.material; if (m) for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k] && m[k].image) renderer.initTexture(m[k]); });
  window.__nl_t.prog0 = renderer.info.programs.length; await renderer.compileAsync(scene, camera);
  // v36: the AO path renders into an off-screen target (other shader variants: no tone mapping): compiled in parallel too
  if (composer) { renderer.setRenderTarget(composer.readBuffer); const pc = renderer.compileAsync(scene, camera); renderer.setRenderTarget(null); await pc; }
  window.__nl_t.prog1 = renderer.info.programs.length; window.__nl_t.comp = Math.round(performance.now() - T0);
  const keep = [camera.position.clone(), controls.target.clone()];
  for (const [px, py, pz, tx, ty, tz] of (TOUCH ? (v) => v.slice(0, 3) : (v) => v)([[105, 215, 175, -26, 8, -28], [-216, 215, -28, -26, 8, -28], [-26, 215, -218, -26, 8, -28], [164, 215, -28, -26, 8, -28], [75, 9, 85, 5, 22, -10], [-60, 9, 88, -90, 22, -10], [-170, 60, -120, 15, 20, -10], [1500, 1150, 1700, -600, 0, -900], [-2000, 1150, 600, -600, 0, -900]])) {
    camera.position.set(px, py, pz); camera.lookAt(tx, ty, tz); camera.updateMatrixWorld();
    const tw = performance.now(), pw = renderer.info.programs.length;
    if (composer) composer.render(); renderer.render(scene, camera);           // v34: both paths (AO near, plain far) are warmed up
    (window.__nl_t.warm = window.__nl_t.warm || []).push([Math.round(performance.now() - tw), renderer.info.programs.length - pw]);
    await new Promise((r) => requestAnimationFrame(r));                         // v35b: one view per frame: the loading screen never freezes
  }
  camera.position.copy(keep[0]); controls.target.copy(keep[1]); controls.update();
} catch (e) { console.warn('warm-up skipped', e); }
window.__rt = [];   // QA: duration and new shader programs of the first renders after the loader
booted = true; $('loader').classList.add('out'); window.__nl_t.ready = Math.round(performance.now() - T0);
const start = readHash();
// v35b: the arrival starts after two settled frames (the loader fades over them), and the far scenery (horizon, sea, landmark
// massing) is built only once the move is over and the page is idle
await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
if (start.block) go(start, true); else fly(HOME.pos.clone(), HOME.target.clone(), 2.4);
{ const t0 = performance.now(); const wait = () => (flight && performance.now() - t0 < 8000 ? setTimeout(wait, 300) : (window.requestIdleCallback || setTimeout)(() => city.later().then(() => { renderer.shadowMap.needsUpdate = true; invalidate(); window.__nl_t.later = Math.round(performance.now() - T0); })));
  setTimeout(wait, 400); }
if (start.tour) enterTour(start.unit, true);
function onNav() {
  const s = readHash();
  if (!s.tour && tourOpen) closeTour();
  if (s.block !== state.block || s.floor !== state.floor || s.unit !== state.unit) go(s);
  if (s.tour && !tourOpen) enterTour(s.unit, true);
}
addEventListener('hashchange', onNav); addEventListener('popstate', onNav);
window.__nl_city = city;
window.__nl_lm = { showLandmark, setLandmarkMode, wide: () => $('wide').click() };
window.__nl = { go, state, scene, camera, controls, renderer, enterTour, closeTour, tour: () => tourOpen };       // debug hook for QA
