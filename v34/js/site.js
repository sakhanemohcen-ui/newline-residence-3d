// NEW LINE – site v31 · page d'accueil (sans bibliothèque).
const WA_NUM = '213560939151';                     // numéro WhatsApp public de Sopimem (repris du site v30)
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

// WhatsApp links with a prefilled message
for (const a of $$('[data-wa]')) { a.href = `https://wa.me/${WA_NUM}?text=${encodeURIComponent(a.dataset.wa)}`; a.target = '_blank'; a.rel = 'noopener'; }

// nav becomes solid after the hero
const nav = $('#nav'), onScroll = () => nav.classList.toggle('solid', scrollY > innerHeight * 0.6);
addEventListener('scroll', onScroll, { passive: true }); onScroll();

// hero video: light version on phones, nothing if the user prefers reduced motion / data saving
const hv = $('#heroV');
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !(navigator.connection && navigator.connection.saveData)) {
  hv.src = innerWidth < 900 ? 'assets/video/hero_s1_mobile.mp4' : 'assets/video/hero_s1.mp4';
}

// ambiances of the aerial view (real sun of 20 May: 10:00, 19:15, 20:05, night)
const LOOK = { day: 'day', golden: 'golden', evening: 'evening', night: 'night' };
for (const b of $$('.ambi button')) b.onclick = () => {
  $$('.ambi button').forEach((x) => x.classList.toggle('on', x === b));
  const img = $('#ambiImg'); img.style.opacity = 0.2;
  const n = new Image(); n.onload = () => { img.src = n.src; img.style.opacity = 1; };
  n.src = `assets/img/ext/${LOOK[b.dataset.look]}_01_Aerial_Complex_Hero.jpg`;
};

// galleries
const EXT = [['01_Aerial_Complex_Hero', 'Vue aérienne'], ['02_Aerial_Five_Blocks', 'Les cinq blocs'], ['03_Aerial_Rear_Courtyard', 'La cour et les blocs C et D'],
  ['04_Front_Facades_A_B', 'Façades des blocs A et B'], ['05_Front_Facade_E', 'Façade du bloc E'], ['06_Facades_A_Three_Quarter', 'Bloc A'],
  ['07_Side_Facade_E_West', 'Bloc E, façade ouest'], ['08_Entrance_Street_A', "L'entrée"], ['09_Balconies_Detail', 'Balcons et jardinières'],
  ['10_Rooftop_Penthouses', 'Penthouses et piscines privées'], ['11_Courtyard_Pool', 'La piscine de la cour'], ['12_Courtyard_Eye_Level', 'La cour'],
  ['13_Pedestrian_Sidewalk', 'Le trottoir et les commerces'], ['14_Access_Roads', 'Les accès'], ['15_Context_Wide', 'Dans le quartier']]
  .map(([f, c]) => ({ src: `assets/img/ext/day_${f}`, cap: c }));
const INT = {
  A1: [['A1_01_Living_Room', 'Séjour'], ['A1_02_Living_To_Dining', 'Séjour et salle à manger'], ['A1_03_Dining', 'Salle à manger'],
    ['A1_04_Kitchen', 'Cuisine'], ['A1_05_Bedroom_1', 'Chambre 1'], ['A1_06_Bedroom_2', 'Chambre 2'], ['A1_07_Master_Suite', 'Suite parentale'],
    ['A1_08_Bathroom', 'Salle de bain'], ['A1_09_Shower_Room', "Salle d'eau"], ['A1_11_Window_View', 'Vers le balcon'],
    ['A1_12_Detail_Kitchen', 'Détail cuisine'], ['A1_13_Detail_Bedroom', 'Détail chambre']],
  A3: [['A3_01_Living_Room', 'Séjour'], ['A3_02_Living_From_Window', 'Séjour vers l\'entrée'], ['A3_03_Kitchen', 'Cuisine'],
    ['A3_04_Bedroom_1', 'Chambre 1'], ['A3_05_Bedroom_2', 'Chambre 2'], ['A3_06_Master_Suite', 'Suite parentale'],
    ['A3_07_Bathroom', 'Salle de bain'], ['A3_08_Shower_Room', "Salle d'eau"], ['A3_09_Corridor', 'Couloir']],
};
function fill(el, list) {
  el.innerHTML = '';
  list.forEach((it, i) => {
    const b = document.createElement('button');
    b.innerHTML = `<img src="${it.src}_t.jpg" alt="${it.cap}" loading="lazy"><span class="cap">${it.cap}</span>`;
    b.onclick = () => openLB(list, i); el.appendChild(b);
  });
}
fill($('#extGrid'), EXT);
const intList = (a) => INT[a].map(([f, c]) => ({ src: `assets/img/int/${f}`, cap: `${a.replace('A', 'A-')} · ${c}` }));
fill($('#intGrid'), intList('A1'));
for (const b of $$('#intTabs button')) b.onclick = () => { $$('#intTabs button').forEach((x) => x.classList.toggle('on', x === b)); fill($('#intGrid'), intList(b.dataset.apt)); };

// lightbox
const lb = $('#lb'), lbImg = $('img', lb), lbCap = $('.lb-c', lb); let cur = null, idx = 0;
function show() { lbImg.src = cur[idx].src + '.jpg'; lbCap.textContent = `${cur[idx].cap}  ·  ${idx + 1} / ${cur.length}`; }
function openLB(list, i) { cur = list; idx = i; show(); lb.hidden = false; }
const step = (d) => { idx = (idx + d + cur.length) % cur.length; show(); };
$('.lb-x', lb).onclick = () => (lb.hidden = true); $('.lb-p', lb).onclick = () => step(-1); $('.lb-n', lb).onclick = () => step(1);
lb.onclick = (e) => { if (e.target === lb) lb.hidden = true; };
addEventListener('keydown', (e) => { if (lb.hidden) return; if (e.key === 'Escape') lb.hidden = true; if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); });
let tx = 0; lb.addEventListener('touchstart', (e) => (tx = e.touches[0].clientX), { passive: true });
lb.addEventListener('touchend', (e) => { const d = e.changedTouches[0].clientX - tx; if (Math.abs(d) > 50) step(d < 0 ? 1 : -1); });
