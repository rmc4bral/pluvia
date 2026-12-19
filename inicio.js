/* Pluvia · página de inicio · rodma.dev
 * Mapa del clima de Argentina: grilla nacional de Open-Meteo (consultada por el servidor y compartida),
 * alertas oficiales del SMN (feed CAP), satélite GOES-East de NASA GIBS, filtros por región y provincia,
 * ubicación del visitante e imagen para compartir con la marca de agua de Pluvia.
 */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
const n1 = v => nf1.format(Math.round((v || 0) * 10) / 10);
const n0 = v => String(Math.round(v || 0));
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DIAS_L = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const REG = { pais: 'Argentina', norte: 'Región norte', centro: 'Región centro', sur: 'Región sur' };
const REG_DESC = { norte: 'NOA y NEA', centro: 'Cuyo y región pampeana', sur: 'Patagonia' };

/* ---------- clima: descripciones e íconos (códigos WMO) ---------- */
const WX = { 0: ['Despejado', 'sol'], 1: ['Mayormente despejado', 'sol'], 2: ['Parcialmente nublado', 'nub-sol'], 3: ['Nublado', 'nube'], 45: ['Niebla', 'niebla'], 48: ['Niebla con escarcha', 'niebla'], 51: ['Llovizna débil', 'llovizna'], 53: ['Llovizna', 'llovizna'], 55: ['Llovizna intensa', 'llovizna'], 56: ['Llovizna helada', 'llovizna'], 57: ['Llovizna helada', 'llovizna'], 61: ['Lluvia débil', 'lluvia'], 63: ['Lluvia', 'lluvia'], 65: ['Lluvia fuerte', 'lluvia'], 66: ['Lluvia helada', 'lluvia'], 67: ['Lluvia helada', 'lluvia'], 71: ['Nevada débil', 'nieve'], 73: ['Nevada', 'nieve'], 75: ['Nevada fuerte', 'nieve'], 77: ['Granos de nieve', 'nieve'], 80: ['Chaparrones', 'lluvia'], 81: ['Chaparrones', 'lluvia'], 82: ['Chaparrones fuertes', 'lluvia'], 85: ['Chaparrones de nieve', 'nieve'], 86: ['Chaparrones de nieve', 'nieve'], 95: ['Tormenta', 'tormenta'], 96: ['Tormenta fuerte', 'tormenta'], 99: ['Tormenta fuerte', 'tormenta'] };
const wx = c => WX[c] || WX[3];
const SEV = c => c >= 95 ? 6 : c >= 80 ? 4 : c >= 71 ? 4 : c >= 61 ? 3 : c >= 51 ? 2 : c >= 45 ? 1.5 : c >= 3 ? 1 : 0;
const icoWx = (c, dia = 1) => { let k = wx(c)[1]; if (!dia) { if (k === 'sol') k = 'luna'; if (k === 'nub-sol') k = 'nub-luna'; } return `<svg class="wx" aria-hidden="true"><use href="#w-${k}"/></svg>`; };
const FOTO = { sol: '1754764979352-ed7ce14dc545', 'nub-sol': '1751398695966-6d04816633b6', nube: '1560928863-e140ee0fc733', llovizna: '1560928863-e140ee0fc733', lluvia: '1754215624552-41ff8ad1819b', tormenta: '1516490981167-dc990a242afe', niebla: '1649530750638-c99f6a623bd5', nieve: '1768215241564-cee8a532c772', 'sol-noche': '1768467040818-3594e3f7ef4f', 'nub-sol-noche': '1572183038168-fd699d68dbc4' };

/* ---------- capas del mapa con escalas de color meteorológicas ----------
   Cada capa toma el valor de la hora elegida en la línea de tiempo (S.t horas desde ahora). */
// por hora: 0 temperatura, 1 lluvia mm, 2 probabilidad %, 3 código, 4 ráfagas km/h, 5 dirección
const hv = (p, k, t = S.t) => { const a = p.hs && p.hs[k]; if (!a) return null; const v = a[H0 + t]; return v == null ? null : v; };
const ahora = () => S.t === 0;
const CAPAS = [
  { k: 'sat', nom: 'Satélite', ico: 'i-sat', col: '#cfd8e3', tit: 'Satélite infrarrojo', u: '', fija: 1 },
  { k: 'nubes', nom: 'Nubes', ico: 'i-nube', col: '#e2e8f0', tit: 'Nubes', u: '', fija: 1 },
  { k: 'lluvia', nom: 'Lluvia', ico: 'i-drop', col: '#4cb4ff', tit: 'Lluvia por hora', u: 'mm/h', val: p => hv(p, 1) ?? (ahora() ? p.pp : 0),
    esc: [[0, 'rgba(160,205,240,0)'], [0.1, 'rgba(160,205,240,.5)'], [0.5, '#7fb8e8'], [1, '#3f8fd6'], [2, '#2468b8'], [5, '#43c29a'], [10, '#f4d03f'], [20, '#e8554e'], [40, '#b03a8f']], marcas: [0.1, 1, 2, 5, 10, 20, 40] },
  { k: 'viento', nom: 'Viento', ico: 'i-wind', col: '#43c29a', tit: 'Ráfagas', u: 'km/h', val: p => ahora() ? p.r : hv(p, 4),
    esc: [[0, '#24507d'], [20, '#2f7fb0'], [40, '#43c29a'], [60, '#f4d03f'], [80, '#f39c3d'], [100, '#e8554e'], [130, '#a3123a']], marcas: [0, 20, 40, 60, 80, 100, 130] },
  { k: 'temp', nom: 'Temperatura', ico: 'i-temp', col: '#f39c3d', tit: 'Temperatura', u: '°C', val: p => ahora() ? p.t : hv(p, 0),
    esc: [[-10, '#7b4fa8'], [0, '#3d6fd1'], [8, '#3aa6d6'], [14, '#43c29a'], [20, '#a8d34c'], [25, '#f4d03f'], [30, '#f39c3d'], [35, '#e8554e'], [40, '#a3123a']], marcas: [-10, 0, 10, 20, 30, 40] },
  { k: 'hum', nom: 'Humedad', ico: 'i-hum', col: '#4a96d9', tit: 'Humedad · ahora', u: '%', val: p => p.h, fija: 1,
    esc: [[10, '#c79a5b'], [30, '#d8c27a'], [50, '#8fc4a8'], [70, '#4a96d9'], [90, '#1b5eab'], [100, '#11478d']], marcas: [10, 30, 50, 70, 90, 100] },
  { k: 'granizo', nom: 'Granizo', ico: 'i-hail', col: '#cfe8ff', tit: 'Granizo · próximas 48 h', u: '', val: p => granizo(p), fija: 1 },
];
const tormenta = p => { const c = hv(p, 3) ?? p.wc; return c >= 96 ? 2 : c >= 95 ? 1 : 0; };
const granizo = p => { const c = p.hs && p.hs[3]; if (c) { const i = c.findIndex((x, k) => k >= H0 && (x === 96 || x === 99)); return i < 0 ? 0 : i - H0 < 24 ? 2 : 1; } return (p.d[0] && [96, 99].includes(p.d[0][0])) ? 2 : (p.d[1] && [96, 99].includes(p.d[1][0])) ? 1 : 0; };

/* ---------- estado ---------- */
const S = { capa: 'sat', sel: { tipo: 'region', id: 'norte' }, yo: null, yoProv: null, t: 0, est: false };
const esSat = (k = S.capa) => k === 'sat' || k === 'nubes';
let H0 = 0, OBS = [], gEst;
let PROV = null, capaAnim = null,  CLIMA = { puntos: [], horas: [] }, ALERTAS = [], map, capaCalor, gProv, gAl, gEtq, gYo, mascara;

/* ---------- utilidades de color ---------- */
function hexRgba(c) {
  if (c.startsWith('rgba')) { const m = c.match(/[\d.]+/g).map(Number); return m; }
  const h = c.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
}
function colorEn(esc, v) {
  if (v == null || isNaN(v)) return [0, 0, 0, 0];
  if (v <= esc[0][0]) return hexRgba(esc[0][1]);
  for (let i = 1; i < esc.length; i++) if (v <= esc[i][0]) {
    const [a, ca] = esc[i - 1], [b, cb] = esc[i], t = (v - a) / (b - a), A = hexRgba(ca), B = hexRgba(cb);
    return A.map((x, k) => x + (B[k] - x) * t);
  }
  return hexRgba(esc[esc.length - 1][1]);
}
const capaDe = k => CAPAS.find(c => c.k === k);

/* ---------- interpolación (inversa de la distancia) ---------- */
function idw(lat, lng, pts, val) {
  let sw = 0, s = 0;
  const cl = Math.cos(lat * Math.PI / 180);
  for (const p of pts) {
    const v = val(p); if (v == null || isNaN(v)) continue;
    const dx = (p.lng - lng) * cl, dy = p.lat - lat, d2 = dx * dx + dy * dy;
    if (d2 < 1e-6) return v;
    const w = 1 / (d2 * d2); sw += w; s += w * v;
  }
  return sw ? s / sw : null;
}

/* ---------- capa de calor recortada a la Argentina ---------- */
const CapaCalor = L.Layer.extend({
  onAdd(m) { this._m = m; this._c = L.DomUtil.create('canvas', 'i-calor leaflet-zoom-hide'); this._c.style.opacity = .78; this._v = L.DomUtil.create('canvas', 'i-calor-prev leaflet-zoom-hide'); m.getPanes().overlayPane.appendChild(this._c); m.getPanes().overlayPane.appendChild(this._v); m.on('moveend zoomend resize', this.mover, this); this.dibujar(); },
  onRemove(m) { m.off('moveend zoomend resize', this.mover, this); this._c.remove(); this._v.remove(); },
  mover() { this.dibujar(false); },
  dibujar(fundir = true) {
    const m = this._m, c = this._c, sz = m.getSize(), cp = capaDe(S.capa);
    // la imagen anterior queda encima y se desvanece: el paso entre horas se ve como una secuencia
    const v = this._v;
    if (fundir && c.width && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      v.width = c.width; v.height = c.height; v.getContext('2d').drawImage(c, 0, 0);
      L.DomUtil.setPosition(v, L.DomUtil.getPosition(c));
      v.style.transition = 'none'; v.style.opacity = .78; void v.offsetWidth; v.style.transition = 'opacity .55s ease'; v.style.opacity = 0;
    } else { v.width = 0; }
    L.DomUtil.setPosition(c, m.containerPointToLayerPoint([0, 0]));
    c.width = sz.x; c.height = sz.y;
    const ctx = c.getContext('2d'); ctx.clearRect(0, 0, sz.x, sz.y);
    if (!cp || !cp.esc || !CLIMA.puntos.length || !PROV) return;
    const paso = 7, w = Math.ceil(sz.x / paso), h = Math.ceil(sz.y / paso);
    const off = document.createElement('canvas'); off.width = w; off.height = h;
    const oc = off.getContext('2d'), img = oc.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const ll = m.containerPointToLatLng([x * paso + paso / 2, y * paso + paso / 2]);
      if (ll.lat > -21 || ll.lat < -56 || ll.lng < -75 || ll.lng > -52) continue;
      const col = colorEn(cp.esc, idw(ll.lat, ll.lng, CLIMA.puntos, cp.val)), i = (y * w + x) * 4;
      img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2]; img.data[i + 3] = Math.round((col[3] ?? 1) * 255);
    }
    oc.putImageData(img, 0, 0);
    ctx.save(); ctx.beginPath();
    PROV.features.forEach(f => anillos(f).forEach(r => r.forEach((q, i) => { const p = m.latLngToContainerPoint([q[1], q[0]]); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); })));
    ctx.clip(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(off, 0, 0, w * paso, h * paso); ctx.restore();
  }
});
const anillos = f => f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map(p => p[0]);

/* ---------- animación sobre el mapa ----------
   Viento: partículas que siguen la dirección y la velocidad (también, suaves, sobre temperatura y humedad).
   Lluvia: gotas que caen donde llueve, más densas cuanto más mm/h. Tormentas: lluvia y destellos de rayos. */
const CapaAnim = L.Layer.extend({
  onAdd(m) {
    this._m = m; this._c = L.DomUtil.create('canvas', 'i-anim leaflet-zoom-hide'); m.getPanes().overlayPane.appendChild(this._c);
    m.on('movestart zoomstart', this.ocultar, this); m.on('moveend zoomend resize', this.campo, this);
    this._vis = () => { if (document.hidden) this.parar(); else this.iniciar(); }; document.addEventListener('visibilitychange', this._vis);
    this.campo();
  },
  onRemove(m) { this.parar(); m.off('movestart zoomstart', this.ocultar, this); m.off('moveend zoomend resize', this.campo, this); document.removeEventListener('visibilitychange', this._vis); this._c.remove(); },
  modo() { return { viento: 'viento', temp: 'suave', hum: 'suave', lluvia: 'lluvia' }[S.capa] || null; },
  ocultar() { this._c.style.opacity = 0; },
  parar() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; },
  iniciar() { if (!this._raf && this._modo && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) { this._t = performance.now(); this._raf = requestAnimationFrame(this.paso.bind(this)); } },
  /* campo en una grilla de 24 px: viento (u, v en km/h) o lluvia mm/h */
  campo() {
    const m = this._m, c = this._c, sz = m.getSize();
    this.parar(); this._modo = this.modo();
    L.DomUtil.setPosition(c, m.containerPointToLayerPoint([0, 0])); c.width = sz.x; c.height = sz.y; c.style.opacity = 1;
    this.n = 0;
    if (!this._modo || !CLIMA.puntos.length || !PROV) return;
    const G = 24, gw = Math.ceil(sz.x / G) + 1, gh = Math.ceil(sz.y / G) + 1, U = new Float32Array(gw * gh), V = new Float32Array(gw * gh), R = new Float32Array(gw * gh);
    const clip = new Path2D();
    PROV.features.forEach(f => anillos(f).forEach(r => r.forEach((q, i) => { const p = m.latLngToContainerPoint([q[1], q[0]]); i ? clip.lineTo(p.x, p.y) : clip.moveTo(p.x, p.y); })));
    const ctx = c.getContext('2d'), lluvias = [];
    const vel = p => ahora() ? p.v : (hv(p, 6) ?? p.v), dir = p => ahora() ? p.dir : (hv(p, 5) ?? p.dir);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const k = y * gw + x, px = x * G, py = y * G;
      if (!ctx.isPointInPath(clip, px, py)) continue;
      const ll = m.containerPointToLatLng([px, py]);
      if (this._modo === 'lluvia') {
        R[k] = idw(ll.lat, ll.lng, CLIMA.puntos, p => hv(p, 1) ?? (ahora() ? p.pp : 0)) || 0;
        if (R[k] >= 0.1) lluvias.push(k);
      } else {
        // la dirección meteorológica indica de dónde viene el viento: se mueve hacia el lado opuesto
        const u = idw(ll.lat, ll.lng, CLIMA.puntos, p => -vel(p) * Math.sin(dir(p) * Math.PI / 180)), v = idw(ll.lat, ll.lng, CLIMA.puntos, p => -vel(p) * Math.cos(dir(p) * Math.PI / 180));
        U[k] = u || 0; V[k] = v || 0;
      }
    }
    Object.assign(this, { G, gw, gh, U, V, R, clip, lluvias, sz });
    const cant = this._modo === 'viento' ? Math.min(2600, sz.x * sz.y / 380) : this._modo === 'suave' ? Math.min(1100, sz.x * sz.y / 900) : Math.min(650, lluvias.length * 4);
    this.parts = [...Array(Math.round(cant))].map(() => this.nueva({}));
    this.n = this.parts.length;
    ctx.clearRect(0, 0, sz.x, sz.y);
    this.iniciar();
  },
  nueva(p) {
    const { sz } = this;
    if (this._modo === 'lluvia') {
      if (!this.lluvias.length) { p.x = -99; p.vida = 1e9; return p; }
      // las celdas con más lluvia reciben más gotas
      let k = this.lluvias[Math.floor(Math.random() * this.lluvias.length)];
      for (let i = 0; i < 2; i++) { const o = this.lluvias[Math.floor(Math.random() * this.lluvias.length)]; if (this.R[o] > this.R[k]) k = o; }
      p.x = (k % this.gw) * this.G + (Math.random() - .5) * this.G; p.y = Math.floor(k / this.gw) * this.G + (Math.random() - .5) * this.G - 10;
      p.mm = this.R[k]; p.vida = 14 + Math.random() * 16; p.edad = 0; return p;
    }
    p.x = Math.random() * sz.x; p.y = Math.random() * sz.y; p.edad = 0; p.vida = 40 + Math.random() * 70; return p;
  },
  viento(x, y) {
    const { G, gw, gh, U, V } = this, fx = x / G, fy = y / G, x0 = Math.floor(fx), y0 = Math.floor(fy);
    if (x0 < 0 || y0 < 0 || x0 >= gw - 1 || y0 >= gh - 1) return null;
    const a = y0 * gw + x0, tx = fx - x0, ty = fy - y0, mix = (A) => (A[a] * (1 - tx) + A[a + 1] * tx) * (1 - ty) + (A[a + gw] * (1 - tx) + A[a + gw + 1] * tx) * ty;
    return [mix(U), mix(V)];
  },
  paso(ahoraT) {
    if (ahoraT - this._t < 31) { this._raf = requestAnimationFrame(this.paso.bind(this)); return; }
    const c = this._c, ctx = c.getContext('2d'), { sz } = this, dt = Math.min(2.5, (ahoraT - this._t) / 16.7); this._t = ahoraT;
    if (this._modo === 'viento' || this._modo === 'suave') {
      // estela: se borra de a poco lo dibujado antes
      ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = `rgba(0,0,0,${this._modo === 'viento' ? .9 : .86})`; ctx.fillRect(0, 0, sz.x, sz.y);
      ctx.globalCompositeOperation = 'source-over';
      ctx.save(); ctx.clip(this.clip);
      ctx.lineWidth = this._modo === 'viento' ? 1.3 : 1; ctx.strokeStyle = this._modo === 'viento' ? 'rgba(255,255,255,.85)' : 'rgba(255,255,255,.42)';
      ctx.beginPath();
      for (const p of this.parts) {
        const w = this.viento(p.x, p.y); p.edad += dt;
        if (!w || p.edad > p.vida) { this.nueva(p); continue; }
        const k = 0.045 * dt, nx = p.x + w[0] * k, ny = p.y - w[1] * k;
        ctx.moveTo(p.x, p.y); ctx.lineTo(nx, ny); p.x = nx; p.y = ny;
      }
      ctx.stroke(); ctx.restore();
    } else {
      // gotas en tres trazos (débil, moderada, fuerte): tres llamadas de dibujo por cuadro en total
      ctx.clearRect(0, 0, sz.x, sz.y);
      const grupos = [new Path2D(), new Path2D(), new Path2D()];
      for (const p of this.parts) {
        p.edad += dt; if (p.edad > p.vida) { this.nueva(p); continue; }
        const vy = 3.2 + Math.min(4, p.mm / 3); p.x -= .9 * dt; p.y += vy * dt;
        const g = grupos[p.mm >= 5 ? 2 : p.mm >= 1 ? 1 : 0], l = 6 + Math.min(6, p.mm);
        g.moveTo(p.x, p.y); g.lineTo(p.x + 2.2, p.y - l);
      }
      ctx.save(); ctx.clip(this.clip); ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      ['rgba(205,232,255,.45)', 'rgba(205,232,255,.7)', 'rgba(225,240,255,.92)'].forEach((c, k) => { ctx.strokeStyle = c; ctx.stroke(grupos[k]); });
      ctx.restore();
    }
    this.cuadros = (this.cuadros || 0) + 1;
    this._raf = requestAnimationFrame(this.paso.bind(this));
  }
});

/* ---------- mapa ---------- */
function iniciarMapa() {
  map = L.map('imap', { zoomControl: false, attributionControl: false, minZoom: 3, maxZoom: 11, worldCopyJump: false, zoomSnap: .25 });
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, className: 'base-gris' }).addTo(map);
  map.createPane('satctx').style.zIndex = 385;
  map.createPane('sat').style.zIndex = 390;
  map.createPane('nombres').style.zIndex = 620; map.getPane('nombres').style.pointerEvents = 'none';
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, pane: 'nombres', opacity: .55 }).addTo(map);
  map.setMaxBounds(L.latLngBounds([-72, -140], [12, 10])); map.options.maxBoundsViscosity = .85;
  zoomMinimo();
  encuadrar([[-55.1, -73.6], [-21.8, -53.6]]);
  $('#bMas').onclick = () => map.zoomIn(); $('#bMenos').onclick = () => map.zoomOut();
  // si cambia el tamaño de la ventana, se vuelve a encuadrar la zona elegida
  let tRes; addEventListener('resize', () => { clearTimeout(tRes); tRes = setTimeout(() => { zoomMinimo(); if (PROV && !S.sel.lugar) encuadrarSel(); }, 250); });
  map.on('zoomend', () => pintarEtiquetas());
}
/* zoom mínimo según el ancho de la pantalla: el mapa no muestra más allá de los 150° de longitud que cubre el satélite */
function zoomMinimo() { const w = map.getSize().x || innerWidth; map.setMinZoom(Math.max(3, Math.ceil(Math.log2(w * 360 / (150 * 256)) * 4) / 4)); }
/* una provincia, un lugar o la ubicación se ubican con el mismo zoom de su región (norte, centro o sur):
   no se acerca más, porque el satélite se pixela */
function zoomRegion(reg) {
  const fs = PROV.features.filter(f => f.properties.region === reg), b = turf.bbox({ type: 'FeatureCollection', features: fs });
  return zoomPara([[b[1], b[0]], [b[3], b[2]]]);
}
function margenes() {
  const ancho = innerWidth > 900, izq = ancho ? ($('#capas').getBoundingClientRect().right || 220) + 24 : 10;
  const der = ancho ? innerWidth - ($('#panel').getBoundingClientRect().left || innerWidth - 370) + 24 : 10;
  return { tl: [izq, ancho ? 130 : 216], br: [der, ancho ? 130 : 110] };
}
const zoomPara = b => { const m = margenes(); return map.getBoundsZoom(L.latLngBounds(b), false, L.point(m.tl[0] + m.br[0], m.tl[1] + m.br[1])); };
function encuadrarSel() {
  if (S.sel.tipo === 'pais') return encuadrar([[-55.1, -73.6], [-21.8, -53.6]]);
  if (S.sel.tipo === 'region') { const fs = provsSel().map(provPor).filter(Boolean); const b = turf.bbox({ type: 'FeatureCollection', features: fs }); return encuadrar([[b[1], b[0]], [b[3], b[2]]]); }
  const f = provPor(S.sel.id); if (!f) return;
  const zr = zoomRegion(f.properties.region), q = punto();
  if (q) return encuadrar([[q.lat - .01, q.lng - .01], [q.lat + .01, q.lng + .01]], zr);
  const b = turf.bbox(f); encuadrar([[b[1], b[0]], [b[3], b[2]]], zr);
}
function encuadrar(b, zMax = 9) {
  // el mapa se centra en el espacio libre entre las capas (izquierda) y el panel (derecha)
  map.invalidateSize(false);
  const m = margenes();
  map.fitBounds(b, { paddingTopLeft: m.tl, paddingBottomRight: m.br, maxZoom: Math.max(map.getMinZoom(), Math.min(9, zMax)), animate: !!map._loaded });
}
function dibujarProvincias() {
  const todos = PROV.features.flatMap(anillos).map(r => r.map(q => [q[1], q[0]]));
  mascara = L.polygon([[[-89, -179], [-89, 179], [89, 179], [89, -179]], ...todos], { stroke: false, fillColor: '#06080b', fillOpacity: .6, interactive: false, className: 'i-pais' }).addTo(map);
  gProv = L.geoJSON(PROV, {
    style: () => ({ color: '#ffffff', weight: .7, opacity: .28, fillOpacity: 0 }),
    onEachFeature: (f, l) => {
      l.on('click', () => elegir({ tipo: 'prov', id: f.properties.id }));
      l.bindTooltip(esc(f.properties.nombre), { sticky: true, className: 'i-tt', direction: 'top', opacity: 1 });
    }
  }).addTo(map);
  gAl = L.layerGroup().addTo(map); gEtq = L.layerGroup().addTo(map); gEst = L.layerGroup().addTo(map); gYo = L.layerGroup().addTo(map);
}
function resaltar() {
  const ids = provsSel();
  gProv.eachLayer(l => {
    const on = S.sel.tipo !== 'pais' && ids.includes(l.feature.properties.id);
    l.setStyle(on ? { color: '#4cb4ff', weight: 1.2, opacity: .9, fillOpacity: 0 } : { color: '#ffffff', weight: .5, opacity: S.sel.tipo === 'pais' ? .22 : .12, fillOpacity: 0 });
    if (on) l.bringToFront();
  });
}
const provsSel = () => S.sel.tipo === 'pais' ? PROV.features.map(f => f.properties.id) : S.sel.tipo === 'region' ? PROV.features.filter(f => f.properties.region === S.sel.id).map(f => f.properties.id) : [S.sel.id];
const provPor = id => PROV.features.find(f => f.properties.id === id);

/* ---------- etiquetas de valores sobre el mapa ---------- */
function pintarEtiquetas() {
  if (!gEtq) return;
  gEtq.clearLayers();
  const cp = capaDe(S.capa); if (!cp || !cp.val) return;
  const z = map.getZoom(), ids = provsSel();
  CLIMA.puntos.forEach(p => {
    if (p.aero || (!p.cap && z < 6)) return;
    const dim = S.sel.tipo !== 'pais' && !ids.includes(p.prov) ? ' style="opacity:.45"' : '';
    const nom = p.cap && z >= 5 ? `<small>${esc(p.cap)}</small>` : '';
    let html = '';
    if (S.capa === 'granizo') { const g = granizo(p); if (!g) return; html = `<svg class="ic"><use href="#i-hail"/></svg><small>${g === 2 ? 'próx. 24 h' : '24 a 48 h'}</small>`; }
    else {
      const v = cp.val(p); if (v == null) return;
      const ts = cp.k === 'lluvia' ? tormenta(p) : 0;
      if (cp.k === 'lluvia' && v < 0.1 && !ts) return;
      const txt = cp.k === 'temp' ? `${n0(v)}°` : cp.k === 'lluvia' ? n1(v) : n0(v);
      const fl = cp.k === 'viento' ? `<i class="fl" style="transform:rotate(${((ahora() ? p.dir : hv(p, 5)) || 0) + 180}deg)"></i>` : '';
      html = ts ? `<b><svg class="ic ra" aria-label="Tormenta eléctrica"><use href="#i-bolt"/></svg>${v >= 0.1 ? txt : ''}</b>${nom}` : `<b>${fl}${txt}</b>${nom}`;
    }
    L.marker([p.lat, p.lng], { interactive: false, icon: L.divIcon({ className: 'v-pt', html: `<span${dim}>${html}</span>`, iconSize: [0, 0] }) }).addTo(gEtq);
  });
}

/* ---------- aeropuertos: lo que se observa ahora (METAR) ---------- */
const WX_OBS = { TS: 'Tormenta', GR: 'Granizo', GS: 'Granizo chico', SN: 'Nieve', RA: 'Lluvia', DZ: 'Llovizna', SH: 'Chaparrón', FG: 'Niebla', BR: 'Neblina', HZ: 'Bruma', DU: 'Polvo', FU: 'Humo' };
const fenom = w => { if (!w) return ''; const k = ['GR', 'TS', 'GS', 'SN', 'SH', 'RA', 'DZ', 'FG', 'BR', 'HZ', 'DU', 'FU'].find(c => w.includes(c)); let t = WX_OBS[k] || w; if (k === 'TS' && /RA/.test(w)) t = 'Tormenta con lluvia'; if (w.startsWith('+')) t += ' fuerte'; else if (w.startsWith('-')) t += ' débil'; return t; };
const llueve = w => /RA|DZ|TS|SH|GR|GS|SN/.test(w || '');
const hrel = ts => { if (!ts) return ''; const m = Math.max(0, Math.round((Date.now() / 1000 - ts) / 60)); return m < 60 ? `hace ${m} min` : `hace ${Math.floor(m / 60)} h ${m % 60} min`; };
const humRel = (t, td) => t == null || td == null ? null : Math.round(100 * Math.exp(17.625 * td / (243.04 + td)) / Math.exp(17.625 * t / (243.04 + t)));
const modeloDe = e => CLIMA.puntos.find(p => p.aero && p.id === e.id);
function pintarEstaciones() {
  if (!gEst) return;
  gEst.clearLayers();
  if (!S.est || !ahora() || esSat()) return;
  OBS.forEach(e => {
    let txt = '', cl = '';
    if (S.capa === 'temp' && e.t != null) txt = `${n0(e.t)}°`;
    else if (S.capa === 'viento' && e.v != null) txt = n0(e.r || e.v);
    else if (S.capa === 'hum') { const h = humRel(e.t, e.td); if (h != null) txt = `${h}%`; }
    else if (['lluvia', 'granizo'].includes(S.capa)) { if (!e.wx) return; txt = e.wx.replace(/^[+-]|VC/g, ''); cl = /TS|GR/.test(e.wx) ? 'ts' : llueve(e.wx) ? 'ra' : ''; }
    if (!txt) return;
    L.marker([e.lat, e.lng], { icon: L.divIcon({ className: 'v-est', html: `<span class="${cl}">${esc(txt)}</span>`, iconSize: [0, 0] }) })
      .bindTooltip(`<b>${esc(e.nom)}</b> <span class="mut">${esc(e.id)} · ${esc(hrel(e.hora))}</span><br>${e.t != null ? n0(e.t) + '°' : ''}${e.v != null ? ` · viento ${n0(e.v)}${e.r ? ' ráf. ' + n0(e.r) : ''} km/h` : ''}${e.wx ? ' · ' + esc(fenom(e.wx)) : ''}`, { className: 'i-tt', direction: 'top', offset: [0, -10], opacity: 1 })
      .addTo(gEst);
  });
}

/* ---------- alertas del SMN sobre el mapa ---------- */
const COL_AL = { amarillo: '#ffc94a', naranja: '#ff9a3d', rojo: '#ff5b5b', info: '#4cb4ff' };
/* las zonas de alerta no se dibujan sobre el mapa: las alertas se informan en el panel con sus provincias */
function dibujarAlertas() { gAl.clearLayers(); }
/* zonas de cada alerta, ajustadas a los límites de las provincias:
   los polígonos del SMN (por departamento) se unen y se recortan con cada provincia que cubren de verdad
   (más de 30 km²), así los bordes coinciden con el mapa y solo se nombran las provincias afectadas */
function provinciasDeAlertas() {
  const anillo = pg => { const r = pg.map(q => [q[1], q[0]]); const a = r[0], b = r[r.length - 1]; if (a[0] !== b[0] || a[1] !== b[1]) r.push(a); return r; };
  ALERTAS.forEach(a => {
    a.provs = new Set(); a.zonas = [];
    const polis = [];
    a.areas.forEach(ar => ar.polis.forEach(pg => { if (pg.length >= 3) { try { polis.push(turf.polygon([anillo(pg)])); } catch (e) { /* inválido */ } } }));
    if (!polis.length) return;
    let todo;
    try { todo = polis.length > 1 ? turf.union(turf.featureCollection(polis)) : polis[0]; } catch (e) { todo = null; }
    const piezas = todo ? [todo] : polis, caja = turf.bbox(turf.featureCollection(piezas));
    PROV.features.forEach(f => {
      const fb = f.bbox || (f.bbox = turf.bbox(f));
      if (fb[0] > caja[2] || fb[2] < caja[0] || fb[1] > caja[3] || fb[3] < caja[1]) return;
      let geo = null;
      for (const pz of piezas) {
        try { const x = turf.intersect(turf.featureCollection([pz, f])); if (x) geo = geo ? turf.union(turf.featureCollection([geo, x])) : x; } catch (e) { /* geometría inválida */ }
      }
      if (geo && turf.area(geo) > 30e6) { a.provs.add(f.properties.id); a.zonas.push({ prov: f.properties.id, nombre: f.properties.nombre, geo }); }
    });
    if (!a.zonas.length && todo) a.zonas.push({ prov: null, nombre: a.areas.map(ar => ar.desc).join(' · ').slice(0, 120), geo: todo });
  });
}
const alertaEnPunto = (a, lat, lng) => { const pt = turf.point([lng, lat]); return (a.zonas || []).some(z => { try { return turf.booleanPointInPolygon(pt, z.geo); } catch (e) { return false; } }); };

/* ---------- panel: clima de la selección ---------- */
const punto = () => S.sel.yo ? S.yo : S.sel.lugar ? S.lugar : null;
function puntosSel() { const ids = provsSel(); return CLIMA.puntos.filter(p => ids.includes(p.prov)); }

/* ---------- clima exacto del lugar ----------
   Para la ubicación, un lugar buscado o la capital de una provincia se pide el pronóstico a las coordenadas exactas
   (no el punto de la grilla más cercano, que puede estar a 100 km). Lo actual se valida con dos fuentes observadas:
   el satélite (si sobre el lugar no hay nubes, no puede estar lloviendo) y el aeropuerto más cercano (fenómeno medido). */
const EXACTO = new Map();
const claveP = q => `${q.lat.toFixed(2)},${q.lng.toFixed(2)}`;
function puntoBase() {
  const q = punto(); if (q) return { lat: q.lat, lng: q.lng, prov: S.sel.yo ? S.yoProv : provDePunto(q.lat, q.lng) };
  if (S.sel.tipo === 'prov') { const c = CLIMA.puntos.find(p => p.prov === S.sel.id && p.cap); return c ? { lat: c.lat, lng: c.lng, prov: c.prov, cap: c.cap } : null; }
  // en una región o el país, si se conoce la ubicación del equipo y está adentro, el dato es el de esa ubicación
  if (S.yo && S.yoProv && provsSel().includes(S.yoProv)) return { lat: S.yo.lat, lng: S.yo.lng, prov: S.yoProv, yo: 1 };
  return null;
}
async function climaExacto(b) {
  const k = claveP(b), c = EXACTO.get(k);
  if (c && (c.cargando || Date.now() - c.ts < 10 * 60e3)) return c.p || null;
  EXACTO.set(k, { cargando: 1, ts: Date.now() });
  try {
    const q = new URLSearchParams({ latitude: b.lat.toFixed(4), longitude: b.lng.toFixed(4), timezone: 'America/Argentina/Buenos_Aires', wind_speed_unit: 'kmh', forecast_days: 7,
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,is_day',
      hourly: 'temperature_2m,precipitation,precipitation_probability,weather_code,wind_gusts_10m,wind_direction_10m,wind_speed_10m',
      daily: 'weather_code,precipitation_sum,precipitation_probability_max,temperature_2m_max,temperature_2m_min,wind_gusts_10m_max' });
    const j = await (await fetch('https://api.open-meteo.com/v1/forecast?' + q)).json(), cu = j.current || {}, h = j.hourly || {}, d = j.daily || {};
    const idx = new Map((h.time || []).map((t, i) => [t, i]));
    const col = a => (CLIMA.horas || []).map(t => { const i = idx.get(t); return i == null || !a ? null : a[i]; });
    const p = { lat: b.lat, lng: b.lng, prov: b.prov, cap: b.cap || null, exacto: 1, t: cu.temperature_2m, st: cu.apparent_temperature, h: cu.relative_humidity_2m, pp: cu.precipitation || 0,
      wc: cu.weather_code || 0, v: cu.wind_speed_10m || 0, r: cu.wind_gusts_10m || 0, dir: cu.wind_direction_10m || 0, nub: cu.cloud_cover, cape: 0, dia: cu.is_day ?? 1,
      d: (d.time || []).map((_, i) => ['weather_code', 'precipitation_sum', 'precipitation_probability_max', 'temperature_2m_max', 'temperature_2m_min', 'wind_gusts_10m_max'].map(c => (d[c] || [])[i] ?? 0)),
      hs: [col(h.temperature_2m), col(h.precipitation), col(h.precipitation_probability), col(h.weather_code), col(h.wind_gusts_10m), col(h.wind_direction_10m), col(h.wind_speed_10m)] };
    if (!p.d.length || p.t == null) throw 0;
    validarObservado(p);
    EXACTO.set(k, { p, ts: Date.now() });
    await validarSatelite(p);
    return p;
  } catch (e) { EXACTO.set(k, { ts: Date.now() - 9 * 60e3 }); return null; }
}
/* aeropuerto a menos de 40 km: lo medido manda sobre lo pronosticado para «ahora» */
function validarObservado(p) {
  const km = e => Math.hypot((e.lat - p.lat) * 111, (e.lng - p.lng) * 111 * Math.cos(p.lat * Math.PI / 180));
  const e = OBS.filter(o => o.hora && Date.now() / 1000 - o.hora < 5400).map(o => ({ o, d: km(o) })).filter(x => x.d < 40).sort((a, b) => a.d - b.d)[0];
  if (!e) return;
  const o = e.o, w = o.wx || '';
  if (o.t != null) { const dt = o.t - p.t; p.t = Math.round((p.t + dt * .7) * 10) / 10; if (p.st != null) p.st = Math.round((p.st + dt * .7) * 10) / 10; }
  if (o.v != null) p.v = Math.round(p.v * .3 + o.v * .7);
  if (/TS/.test(w)) p.wc = Math.max(p.wc, 95);
  else if (/RA|DZ|SH/.test(w)) { if (p.wc < 51 || p.wc >= 95) p.wc = /\+/.test(w) ? 65 : /-/.test(w) ? 61 : 63; }
  else if (p.wc >= 51) p.wc = 3;   // el aeropuerto no informa precipitación: no está lloviendo
  p.validado = (p.validado ? p.validado + ' y ' : '') + 'aeropuerto ' + o.nom.replace(/\s*(Arpt|Aero).*$/i, '');
}
/* satélite: valor de frío sobre el lugar en la última imagen observada */
async function validarSatelite(p) {
  const c = satCuadros.filter(q => !q.pred).slice(-1)[0];
  if (!c || !SAT || !window.PluviaSat) return;
  try {
    const mx = g => g * Math.PI / 180, my = l => Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360));
    const bm = await createImageBitmap(c.blob), W = bm.width, H = bm.height;
    const px = Math.round((mx(p.lng) - mx(SAT.lng[0])) / (mx(SAT.lng[1]) - mx(SAT.lng[0])) * W), py = Math.round((my(SAT.lat[1]) - my(p.lat)) / (my(SAT.lat[1]) - my(SAT.lat[0])) * H);
    if (px < 3 || py < 3 || px > W - 4 || py > H - 4) { bm.close(); return; }
    const cv = document.createElement('canvas'); cv.width = 7; cv.height = 7;
    const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(bm, px - 3, py - 3, 7, 7, 0, 0, 7, 7); bm.close();
    const d = x.getImageData(0, 0, 7, 7).data, F = window.PluviaSat.FRIO; let s = 0, n = 0, mx2 = 0;
    for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; const v = F[((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)] / 255; s += v; n++; mx2 = Math.max(mx2, v); }
    if (!n) return;
    p.frio = s / n;
    // sin nubes sobre el lugar no hay lluvia ni tormenta; con nubes bajas, como mucho llovizna o nublado
    if (mx2 < .2 && p.wc >= 3) p.wc = p.nub != null && p.nub > 60 ? 2 : 1;
    else if (mx2 < .38 && p.wc >= 61) p.wc = 3;
    else if (mx2 < .5 && p.wc >= 95) p.wc = 63;
    p.validado = (p.validado ? p.validado + ' y ' : '') + 'satélite';
  } catch (e) { /* sin imagen */ }
}
function puntoRef() {
  const b = puntoBase();
  if (b) {
    const c = EXACTO.get(claveP(b));
    if (c && c.p) return c.p;
    climaExacto(b).then(p => { if (p) { pintarAhora(); pintarAlertas(); } });
    let mejor = null, dm = 1e9; CLIMA.puntos.forEach(p => { const d = Math.hypot(p.lat - b.lat, (p.lng - b.lng) * .82); if (d < dm) { dm = d; mejor = p; } }); return mejor;
  }
  const ps = puntosSel(); if (!ps.length) return null;
  if (S.sel.tipo === 'prov') return ps.find(p => p.cap) || ps[0];
  // región o país sin ubicación: un punto representativo (el más común), no el más extremo
  const cats = {}; ps.forEach(p => { const k = wx(p.wc)[1]; cats[k] = (cats[k] || 0) + 1; });
  const moda = Object.entries(cats).sort((a, b) => b[1] - a[1])[0][0], tm = ps.map(p => p.t).sort((a, b) => a - b)[ps.length >> 1];
  return ps.filter(p => wx(p.wc)[1] === moda).sort((a, b) => Math.abs(a.t - tm) - Math.abs(b.t - tm))[0];
}
function nombreSel() {
  if (S.sel.yo) return 'Tu ubicación';
  if (S.sel.lugar && S.lugar) return S.lugar.nombre;
  if (S.sel.tipo === 'prov') { const f = provPor(S.sel.id); return f ? f.properties.nombre : ''; }
  return REG[S.sel.id];
}
function pintarAhora() {
  const p = puntoRef(), el = $('#ahora');
  if (!p) { el.innerHTML = `<div class="i-lugar"><svg><use href="#i-pin"/></svg>${esc(nombreSel())}</div><h2>Cargando el clima…</h2>`; return; }
  const enZona = !p.exacto && S.sel.tipo !== 'prov' && !punto(), ps = enZona ? puntosSel() : [p];
  const max = f => Math.max(...ps.map(f)), prom = f => ps.reduce((s, x) => s + (f(x) || 0), 0) / ps.length;
  const k = wx(p.wc)[1], dia = !!p.dia, foto = (!dia && FOTO[k + '-noche']) || FOTO[k] || FOTO.nube;
  const viento = prom(x => x.v), raf = prom(x => x.r), hum = prom(x => x.h), unoP = ps.length === 1;
  const sub = S.sel.yo || (p.exacto && puntoBase()?.yo) ? (S.yoProv ? provPor(S.yoProv)?.properties.nombre : '') : S.sel.lugar && S.lugar ? S.lugar.sub : S.sel.tipo === 'prov' ? (p.cap || '') : REG_DESC[S.sel.id] || 'todo el país';
  const titulo = p.exacto && puntoBase()?.yo && !S.sel.yo ? 'Tu ubicación' : nombreSel();
  // en una región sin ubicación: rango de temperaturas y dónde hay tormentas, en vez del dato de un solo punto
  const tormProv = enZona ? listaProv(ps.filter(x => x.wc >= 95).map(x => x.prov)) : '';
  const llano = ps.filter(x => !(x.el > 2500)), pr = llano.length ? llano : ps;   // la alta montaña no define el rango de la zona
  const tMin = enZona ? Math.min(...pr.map(x => x.t)) : null, tMax = enZona ? Math.max(...pr.map(x => x.t)) : null;
  let fx = `<div class="foto" style="background-image:url('https://images.unsplash.com/photo-${foto}?auto=format&fit=crop&w=760&h=520&q=62')"></div>`;
  if (['lluvia', 'llovizna', 'tormenta'].includes(k)) { const n = k === 'llovizna' ? 18 : 34; for (let i = 0; i < n; i++) fx += `<i class="gota" style="--x:${(Math.random() * 110 - 5).toFixed(1)}%;--l:${(10 + Math.random() * 14).toFixed(0)}px;--t:${(.6 + Math.random() * .6).toFixed(2)}s;--r:-${(Math.random() * 2).toFixed(2)}s;--o:${(.3 + Math.random() * .5).toFixed(2)};--dx:-${(p.v / 3).toFixed(0)}px"></i>`; }
  if (k === 'tormenta') fx += '<i class="rayo"></i>';
  if (k === 'sol' && dia) fx += '<i class="sol"></i>';
  el.innerHTML = `<div class="fx">${fx}<i class="velo"></i></div>
    <div class="i-lugar"><svg><use href="#${S.sel.yo || titulo === 'Tu ubicación' ? 'i-loc' : 'i-pin'}"/></svg>${esc(titulo)}${sub ? ' · ' + esc(sub) : ''}</div>
    ${enZona ? `<div class="i-temp"><b class="num rango">${n0(tMin)}°<i>a</i>${n0(tMax)}°</b><span><strong>${esc(wx(p.wc)[0])}</strong><small>${tormProv ? 'Tormentas en ' + esc(tormProv) : 'Lo más común en la zona'}</small></span></div>`
      : `<div class="i-temp"><b class="num">${n0(p.t)}°</b><span><strong>${esc(wx(p.wc)[0])}</strong><small>Sensación ${n0(p.st)}° · Máx ${n0(p.d[0]?.[3])}° Mín ${n0(p.d[0]?.[4])}°</small></span></div>`}
    <div class="i-datos">
      <div><svg><use href="#i-wind"/></svg><b class="num">${n0(viento)}</b><small>km/h viento${unoP ? '' : ' prom.'}</small></div>
      <div><svg><use href="#i-wind"/></svg><b class="num">${n0(raf)}</b><small>km/h ráfagas${unoP ? '' : ' prom.'}</small></div>
      <div><svg><use href="#i-hum"/></svg><b class="num">${n0(hum)}%</b><small>humedad</small></div>
    </div>
`;
  pintarProx(p); pintarSemana(p);
}

/* ---------- pronóstico extendido: 7 días ---------- */
function pintarSemana(p) {
  const el = $('#semana'); if (!el) return;
  const d = (p && p.d || []).slice(0, 7); if (!d.length) { el.innerHTML = ''; return; }
  const lo = Math.min(...d.map(x => x[4])), hi = Math.max(...d.map(x => x[3])), rango = Math.max(1, hi - lo);
  const esc0 = capaDe('temp').esc, col = v => `rgb(${colorEn(esc0, v).slice(0, 3).map(Math.round).join(',')})`;
  const base = new Date(((CLIMA.horas && CLIMA.horas[H0]) || new Date().toISOString().slice(0, 13)) .slice(0, 10) + 'T12:00:00');
  el.innerHTML = `<div class="cab"><b>Próximos 7 días</b></div>` + d.map((x, i) => {
    const f = new Date(base.getTime() + i * 864e5), a = (x[4] - lo) / rango * 100, b = (x[3] - lo) / rango * 100;
    return `<div class="dia${x[0] >= 95 ? ' ts' : ''}"><span class="nd">${i ? cap(DIAS[f.getDay()]) : 'Hoy'}</span>${icoWx(x[0])}<span class="pr num">${x[2] >= 20 ? x[2] + '%' : ''}</span>
      <span class="mn num">${n0(x[4])}°</span><span class="rg"><i style="left:${a.toFixed(1)}%;right:${(100 - b).toFixed(1)}%;background:linear-gradient(90deg,${col(x[4])},${col(x[3])})"></i></span><span class="mx num">${n0(x[3])}°</span>
      <span class="mm num">${x[1] >= 0.1 ? n1(x[1]) + ' mm' : ''}</span><span class="rf num" title="Ráfaga máxima">${x[5] >= 50 ? n0(x[5]) + ' km/h' : ''}</span></div>`;
  }).join('');
}

/* ---------- próximas 24 h ---------- */
const HORA = i => { const t = CLIMA.horas && CLIMA.horas[i]; return t ? +t.slice(11, 13) : null; };
function prox24(p) {
  if (!p || !p.hs) return null;
  const n = Math.min(24, (p.hs[1] || []).length - H0); if (n < 1) return null;
  const r = [...Array(n)].map((_, k) => ({ h: HORA(H0 + k), mm: p.hs[1][H0 + k] || 0, pr: p.hs[2][H0 + k] || 0, wc: p.hs[3][H0 + k] || 0, raf: p.hs[4][H0 + k] || 0, t: p.hs[0][H0 + k] }));
  const llu = r.filter(x => x.mm >= 0.1), tot = r.reduce((s, x) => s + x.mm, 0);
  const pico = r.reduce((a, x) => x.raf > a.raf ? x : a, r[0]);
  return { r, tot, ini: llu[0], fin: llu[llu.length - 1], pico, tmax: r.reduce((a, x) => x.t > a.t ? x : a, r[0]), torm: r.find(x => x.wc >= 95) };
}
const hh = h => `${String(h).padStart(2, '0')} h`;
/* horas del pronóstico de un día: 0 hoy (desde ahora hasta las 24) o 1 el día siguiente completo */
function horasDia(p, d) {
  const hs = CLIMA.horas || [], f0 = (hs[H0] || '').slice(0, 10);
  const fecha = d === 0 ? f0 : (() => { const t = new Date(f0 + 'T12:00:00'); t.setDate(t.getDate() + 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; })();
  const r = [];
  for (let i = H0; i < hs.length; i++) if (hs[i].slice(0, 10) === fecha) r.push({ h: HORA(i), mm: p.hs[1][i] || 0, pr: p.hs[2][i] || 0, wc: p.hs[3][i] || 0, t: p.hs[0][i], raf: p.hs[4][i] || 0, v: p.hs[6] ? p.hs[6][i] : null, dia: HORA(i) >= 7 && HORA(i) < 20 ? 1 : 0 });
  return { r, fecha };
}
function pintarProx(p) {
  const el = $('#prox'); if (!el) return;
  if (!p || !p.hs) { el.innerHTML = ''; return; }
  const d = S.dia || 0, { r, fecha } = horasDia(p, d), dd = p.d && p.d[d];
  const manNom = cap(DIAS_L[new Date(horasDia(p, 1).fecha + 'T12:00:00').getDay()]);
  // milímetros y probabilidad del día (pronóstico diario); en hoy, lo que falta del día
  // hoy: milímetros de todo el día y probabilidad de lo que falta; mañana: el día completo
  const mm = dd ? dd[1] : r.reduce((s, y) => s + y.mm, 0);
  const prob = d ? (dd ? dd[2] : Math.max(0, ...r.map(y => y.pr))) : Math.max(0, ...r.map(y => y.pr));
  const llu = r.filter(y => y.mm >= 0.1), ini = llu[0], fin = llu[llu.length - 1], torm = r.some(y => y.wc >= 95);
  const cuando = ini ? `${torm ? 'Tormenta' : 'Lluvia'} ${!d && ini === r[0] ? 'ahora' : 'desde las ' + hh(ini.h)}${fin !== ini ? ' hasta las ' + hh(fin.h) : ''}` : !d && mm >= 0.1 ? 'Sin más lluvia prevista hoy' : 'Sin lluvia prevista';
  const max = Math.max(2, ...r.map(y => y.mm));
  const barras = r.map(y => `<i style="--a:${Math.max(y.mm >= 0.1 ? 8 : 0, y.mm / max * 100).toFixed(0)}%;--o:${(0.35 + y.pr / 160).toFixed(2)}" class="${y.wc >= 95 ? 'ts' : ''}" title="${hh(y.h)} · ${n1(y.mm)} mm · ${y.pr}%"></i>`).join('');
  const marcas = r.map((y, k) => k % 6 === 0 ? `<span style="left:${(k / r.length * 100).toFixed(1)}%">${!d && !k ? 'Ahora' : hh(y.h)}</span>` : '').join('');
  el.innerHTML = `<div class="dias-sel" role="tablist"><button role="tab" data-d="0" class="${d ? '' : 'on'}" aria-selected="${!d}">Hoy</button><button role="tab" data-d="1" class="${d ? 'on' : ''}" aria-selected="${!!d}">${esc(manNom)}</button></div>
    <div class="cifras"><span><b class="num">${n1(mm)}</b> mm</span><span><b class="num">${n0(prob)}%</b> prob. de lluvia</span></div>
    <p class="res${ini ? ' si' : ''}">${cuando}</p>
    ${ini ? `<div class="barras">${barras}</div><div class="marcas">${marcas}</div>` : ''}
    ${S.verHoras ? `<div class="horas" role="table" aria-label="Pronóstico por hora">${r.map(y => {
      const malo = y.wc >= 95 || y.mm >= 2 || y.raf >= 50;
      return `<div class="hr${malo ? ' malo' : ''}" role="row"><span class="h num">${hh(y.h)}</span>${icoWx(y.wc, y.dia)}<span class="t num">${n0(y.t)}°</span><span class="ll num">${y.mm >= 0.1 ? n1(y.mm) + ' mm' : ''}</span><span class="pr num">${y.pr >= 10 ? y.pr + '%' : ''}</span><span class="rf num"><svg><use href="#i-wind"/></svg>${n0(y.raf)}</span></div>`;
    }).join('')}</div>` : ''}
    ${r.length ? `<button class="ver-mas" aria-expanded="${!!S.verHoras}">${S.verHoras ? 'Ver menos' : 'Ver por hora'}<svg class="${S.verHoras ? 'arr' : ''}"><use href="#i-chd"/></svg></button>` : ''}`;
  el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { S.dia = +b.dataset.d; pintarProx(puntoRef()); });
  const vm = el.querySelector('.ver-mas'); if (vm) vm.onclick = () => { S.verHoras = !S.verHoras; pintarProx(puntoRef()); };
}

/* ---------- panel: alertas de la selección ---------- */
const PESO = { rojo: 3, naranja: 2, amarillo: 1, info: 0 };
/* nombres de provincias afectadas, cortos: «Jujuy, Salta y Catamarca» o «Jujuy, Salta y 3 más» */
function listaProv(ids) {
  const n = [...new Set(ids)].filter(Boolean).map(id => provPor(id)?.properties.nombre).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  if (!n.length) return '';
  if (n.length <= 3) return n.length === 1 ? n[0] : n.slice(0, -1).join(', ') + ' y ' + n[n.length - 1];
  return `${n.slice(0, 2).join(', ')} y ${n.length - 2} más`;
}
/* avisos del pronóstico: se evalúa cada punto (sin la alta montaña, > 2500 m, casi deshabitada)
   y se informa en qué provincias se cumple, no toda la región */
function avisosPronostico(ps) {
  const out = [], pts = ps.filter(p => (p.el ?? 0) < 2500).map(p => ({ p, x: prox24(p) })).filter(o => o.x);
  if (!pts.length) return out;
  const zona = ps.length > 1 && !punto();
  const nivel = (v, us) => us.reduce((a, u, i) => v >= u ? i + 1 : a, 0);
  const aviso = (nom, f, us, txt) => {
    const hits = pts.map(o => ({ ...o, v: f(o) })).filter(o => o.v != null && nivel(o.v, us) > 0);
    if (!hits.length) return;
    const peor = hits.reduce((a, o) => o.v > a.v ? o : a, hits[0]), n = nivel(peor.v, us);
    out.push({ evento: nom, nivel: ['', 'amarillo', 'naranja', 'rojo'][n], txt: txt(peor), provs: zona ? listaProv(hits.map(o => o.p.prov)) : '', fuente: 'pronostico' });
  };
  aviso('Ráfagas', o => o.x.pico.raf, [65, 90, 120], o => `hasta ${n0(o.v)} km/h a las ${hh(o.x.pico.h)}`);
  aviso('Lluvias intensas', o => o.x.tot, [30, 60, 100], o => `hasta ${n0(o.v)} mm en 24 h`);
  aviso('Calor extremo', o => o.x.tmax.t, [38, 40, 42], o => `máxima de ${n0(o.v)}°`);
  aviso('Helada', o => -Math.min(...o.x.r.map(y => y.t)), [0, 3, 6], o => `mínima de ${n0(-o.v)}°`);
  const gr = pts.filter(o => o.x.r.some(y => y.wc === 96 || y.wc === 99)), ts = pts.filter(o => o.x.torm);
  if (ts.length) { const p0 = ts.reduce((a, o) => o.x.torm.h < a.x.torm.h ? o : a, ts[0]); out.push({ evento: gr.length ? 'Granizo' : 'Tormentas', nivel: gr.length ? 'naranja' : 'amarillo', txt: `${gr.length ? 'tormentas con granizo' : 'tormentas'} desde las ${hh(p0.x.torm.h)}`, provs: zona ? listaProv((gr.length ? gr : ts).map(o => o.p.prov)) : '', fuente: 'pronostico' }); }
  return out;
}
/* lo que ya se observa en los aeropuertos de la zona confirma o anticipa las alertas */
function observadoSel() {
  const ids = S.sel.tipo === 'pais' ? null : new Set(provsSel());
  const q = punto(), cerca = e => q ? Math.hypot(e.lat - q.lat, (e.lng - q.lng) * .82) < 1.2 : !ids || ids.has(e.prov);
  return OBS.filter(e => e.hora && Date.now() / 1000 - e.hora < 5400 && cerca(e) && (/TS|GR|GS/.test(e.wx || '') || /^\+/.test(e.wx || '') || (e.r || 0) >= 65));
}
/* provincias que toca una alerta del SMN, solo si se mira una zona de varias provincias */
const provsAlerta = a => S.sel.tipo === 'prov' || punto() ? '' : listaProv([...(a.provs || [])].filter(id => provsSel().includes(id)));
function alertasSel() {
  const q = punto(); if (q) return ALERTAS.filter(a => alertaEnPunto(a, q.lat, q.lng));
  const ids = new Set(provsSel());
  return ALERTAS.filter(a => [...(a.provs || [])].some(id => ids.has(id)));
}
const fH = t => { const d = new Date(t); if (isNaN(d)) return ''; const h = new Date(); const dd = d.toDateString() === h.toDateString() ? 'hoy' : d.toDateString() === new Date(h.getTime() + 864e5).toDateString() ? 'mañana' : `${d.getDate()} ${MES[d.getMonth()]}`; return `${dd} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/* alertas del panel: solo las del día, agrupadas por fenómeno y como mucho 3, de la más grave a la más leve */
const PARECIDO = { 'granizo': 'tormenta', 'tormenta': 'tormenta', 'ráfaga': 'viento', 'viento': 'viento', 'lluvia': 'lluvia', 'llovizna': 'lluvia', 'calor': 'calor', 'temperatura': 'calor', 'helada': 'frio', 'nieve': 'nieve', 'niebla': 'niebla' };
const grupo = ev => { const e = String(ev || '').toLowerCase(); return Object.entries(PARECIDO).find(([k]) => e.includes(k))?.[1] || e; };
function alertasDelDia() {
  const ahora = Date.now(), fin = new Date(); fin.setHours(24, 0, 0, 0);
  const vigente = a => (!a.desde || Date.parse(a.desde) < fin.getTime()) && (!a.hasta || Date.parse(a.hasta) > ahora);
  const items = [];
  // SMN: por fenómeno, nivel más alto, provincias juntas y el vencimiento más tardío
  const porEv = new Map();
  alertasSel().filter(vigente).forEach(a => {
    const k = (a.tipo === 'acp' ? 'acp:' : '') + grupo(a.evento), g = porEv.get(k);
    const pv = (a.provs ? [...a.provs].filter(id => S.sel.tipo === 'pais' || provsSel().includes(id)) : []);
    if (!g) porEv.set(k, { fuente: 'smn', tipo: a.tipo, evento: cap(String(a.evento || 'Alerta').toLowerCase()), nivel: a.nivel, provs: new Set(pv), hasta: a.hasta, g: grupo(a.evento) });
    else { if ((PESO[a.nivel] || 0) > (PESO[g.nivel] || 0)) { g.nivel = a.nivel; g.evento = cap(String(a.evento || 'Alerta').toLowerCase()); } pv.forEach(id => g.provs.add(id)); if (a.hasta && (!g.hasta || Date.parse(a.hasta) > Date.parse(g.hasta))) g.hasta = a.hasta; }
  });
  porEv.forEach(g => items.push({ ...g, txt: [S.sel.tipo === 'prov' || punto() ? '' : listaProv([...g.provs]), g.hasta ? 'hasta ' + fH(g.hasta) : ''].filter(Boolean).join(' · '), origen: g.tipo === 'acp' ? 'SMN · muy corto plazo' : 'SMN' }));
  // observado en aeropuertos: uno por fenómeno
  const obsG = new Map();
  observadoSel().forEach(e => { const ev = fenom(e.wx) || 'Ráfagas fuertes', k = grupo(ev), g = obsG.get(k), nv = /TS|GR/.test(e.wx || '') || (e.r || 0) >= 90 ? 'naranja' : 'amarillo';
    if (!g) obsG.set(k, { fuente: 'obs', evento: ev, nivel: nv, est: [e.nom.replace(/\s*(Arpt|Aero).*$/i, '')], g: k }); else { g.est.push(e.nom.replace(/\s*(Arpt|Aero).*$/i, '')); if ((PESO[nv] || 0) > (PESO[g.nivel] || 0)) g.nivel = nv; } });
  obsG.forEach(g => {
    const donde = g.est.length > 1 ? `${g.est[0]} y ${g.est.length - 1} más` : g.est[0];
    // si el SMN ya alerta del mismo fenómeno, lo observado lo confirma en la misma línea
    const smnIt = items.find(x => x.fuente === 'smn' && x.g === g.g && x.tipo !== 'acp') || items.find(x => x.fuente === 'smn' && x.g === g.g);
    if (smnIt) smnIt.txt = [smnIt.txt, 'observado en ' + donde].filter(Boolean).join(' · ');
    else items.push({ ...g, txt: donde, origen: 'Observado ahora' });
  });
  // pronóstico: solo si el SMN no avisa ya del mismo fenómeno
  const hay = new Set(items.map(x => x.g));
  avisosPronostico(punto() ? [puntoRef()].filter(Boolean) : puntosSel()).forEach(a => { const k = grupo(a.evento); if (!hay.has(k)) { hay.add(k); items.push({ ...a, g: k, det: a.txt, txt: [a.provs, a.txt].filter(Boolean).join(' · '), origen: 'Pronóstico' }); } });
  const orden = { smn: 0, obs: 1, pronostico: 2 };
  items.sort((a, b) => (PESO[b.nivel] || 0) - (PESO[a.nivel] || 0) || orden[a.fuente] - orden[b.fuente]);
  return items;
}
function pintarAlertas() {
  const todas = alertasDelDia(), lista = todas.slice(0, 3), resto = todas.length - lista.length;
  const NIV = { amarillo: 'amarilla', naranja: 'naranja', rojo: 'roja', info: 'informativa' };
  const it = a => `<div class="al-it n-${a.nivel}"><i></i><div><b>${esc(a.evento)} <em>${esc(NIV[a.nivel] || a.nivel)}</em></b><small>${esc(a.origen)}${a.txt ? ' · ' + esc(a.txt) : ''}</small></div></div>`;
  $('#alertas').innerHTML = `<div class="cab"><b>Alertas de hoy</b><small>${esc(nombreSel())}</small></div>${lista.map(it).join('') || '<p class="al-vacia">Sin alertas para hoy en esta zona.</p>'}
    <div class="acc"><button id="bCompartir2"><svg><use href="#i-share"/></svg>Compartir</button><a href="https://www.smn.gob.ar/alertas" target="_blank" rel="noopener">${resto > 0 ? `${resto} más en el SMN` : 'Ver en el SMN'}</a></div>`;
  $('#bCompartir2').onclick = compartir;
}

/* ---------- capas: selector y leyenda ---------- */
function pintarCapas() {
  $('#capas').innerHTML = CAPAS.map(c => `<button data-capa="${c.k}" class="${S.capa === c.k ? 'on' : ''}" style="--c:${c.col}" aria-pressed="${S.capa === c.k}"><svg><use href="#${c.ico}"/></svg>${c.nom}</button>`).join('')
    + `<span class="sep"></span><button data-est class="est${S.est ? ' on' : ''}" aria-pressed="${S.est}" title="Lo que miden ahora los aeropuertos (METAR)"><svg><use href="#i-plane"/></svg>Aeropuertos</button>`;
  $('#capas').querySelectorAll('[data-capa]').forEach(b => b.onclick = () => { S.capa = b.dataset.capa; aplicarCapa(); guardarUrl(); });
  $('#capas [data-est]').onclick = () => { S.est = !S.est; pintarCapas(); pintarEstaciones(); };
}
function pintarLeyenda() {
  const c = capaDe(S.capa), l = $('#leyenda');
  if (c.cat) l.innerHTML = `<b>${esc(c.tit)}</b>${c.esc.slice(2).map(([v, col], k) => `<span class="al"><i style="background:${col}"></i>${c.marcas[k + 1]}</span>`).join('')}`;
  else if (c.esc) {
    // cada tramo de la escala ocupa el mismo ancho, así los valores chicos (lluvia débil) se leen bien
    const e = c.esc, n = e.length - 1, pos = v => { let i = 1; while (i < n && v > e[i][0]) i++; const a = e[i - 1][0], b = e[i][0]; return ((i - 1 + Math.max(0, Math.min(1, (v - a) / ((b - a) || 1)))) / n * 100).toFixed(1); };
    const grad = e.map(([v, col], k) => `${col} ${(k / n * 100).toFixed(1)}%`).join(',');
    l.innerHTML = `<b>${esc(c.tit)} <small>${esc(c.u)}</small></b><div class="esc"><div class="barra" style="background:linear-gradient(90deg,${grad})"></div><div class="marcas num">${c.marcas.map(m => `<span style="left:${pos(m)}%">${String(m).replace('.', ',')}</span>`).join('')}</div></div>${c.k === 'lluvia' ? '<span class="al"><svg class="rayo"><use href="#i-bolt"/></svg>Tormenta eléctrica</span>' : ''}`;
  } else if (esSat(c.k)) {
    const m = c.k === 'sat' ? '<span style="left:8%">Nubes</span><span style="left:46%">Tormenta</span><span style="left:92%">Severa</span>' : '<span style="left:8%">Bajas</span><span style="left:92%">Altas</span>';
    l.innerHTML = `<b>${esc(c.tit)}</b><div class="esc"><div class="barra" style="background:${ESC_LEY[c.k]}"></div><div class="marcas">${m}</div></div>
      <button class="ia-sw${IA.on ? ' on' : ''}" role="switch" aria-checked="${IA.on}" title="Proyecta el movimiento de las nubes hacia adelante"><span>Predicción IA</span><i></i></button>`;
    l.querySelector('.ia-sw').onclick = () => cambiarIA(!IA.on);
  } else l.innerHTML = `<b>${esc(c.tit)}</b>`;
}
function aplicarCapa() {
  const c = capaDe(S.capa);
  if (c.fija && S.t) { S.t = 0; pararPlay(); }
  pintarCapas(); pintarLeyenda(); pintarTiempo();
  // el satélite solo se vuelve a cargar si cambia el modo (satélite o nubes) o si sus imágenes ya son viejas
  if (esSat() && satModo && satModo !== S.capa && satCuadros.length && Date.now() - satT0 <= 10 * 60e3) {
    // de Satélite a Nubes (o al revés): las mismas imágenes con otra paleta, se repinta al instante
    satModo = S.capa; verSat(satI); if (satDet) detalleSat();
  } else if (!esSat() || satModo !== S.capa || !satCuadros.length || Date.now() - satT0 > 10 * 60e3) satelite(esSat());
  else if (mascara) mascara.setStyle({ fillOpacity: .18 });
  if (capaCalor) capaCalor.dibujar();
  if (capaAnim) capaAnim.campo();
  pintarEtiquetas(); pintarEstaciones();
}

/* ---------- satélite: infrarrojo GOES-East realzado como el del SMN ----------
   El servidor entrega la última imagen publicada de la región y una cada 20 min, 2 h hacia atrás.
   Las nubes frías (topes de tormenta) se pintan con la escala realzada: celeste, verde, amarillo, rojo y negro. */
// temperatura de brillo (°C) → color; arriba de -30 °C queda en grises
const { LUT_SAL, ESC_LEY, realceLienzo } = window.PluviaSat;   // paleta del satélite (sat-paleta.js), compartida con el panel
/* capa con un lienzo ya pintado, ubicada como una imagen sobre el mapa */
const LienzoOverlay = L.ImageOverlay.extend({
  _initImage() {
    const el = this._image = this._url;
    L.DomUtil.addClass(el, 'leaflet-image-layer');
    if (this._zoomAnimated) L.DomUtil.addClass(el, 'leaflet-zoom-animated');
    if (this.options.className) L.DomUtil.addClass(el, this.options.className);
    el.onselectstart = L.Util.falseFn; el.onmousemove = L.Util.falseFn;
  }
});
/* detalle: al acercarse (zoom 6 o más) se piden teselas nítidas solo de la imagen que se está viendo */
const SatDetalle = L.GridLayer.extend({
  createTile(co, hecho) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const img = new Image();
    img.onload = () => { const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 256, 256); realceLienzo(x, 256, 256, this.options.modo); hecho(null, c); };
    img.onerror = () => hecho(null, c);
    img.src = `api.php?accion=satTesela&t=${this.options.t}&z=${co.z}&x=${co.x}&y=${co.y}`;
    return c;
  }
});
let satCuadros = [], satTimer = null, satI = 0, satPedido = 0, SAT = null, satDet = null, satModo = null, satT0 = 0;
const SAT_LISTO = new Map();   // imágenes originales (JPG del servidor) por hora: se colorean al mostrarlas, según el modo
const modoSat = () => esSat() && satCuadros.length > 0;
/* dos pares de lienzos (imagen principal + contexto) se alternan: en uno se dibuja la siguiente mientras se ve el otro */
let SATV = null, satVis = 0, satDibujo = 0, SAT_HUECO = null;
function lienzosSat(lim, limC) {
  if (SATV) return SATV;
  const par = () => {
    const a = document.createElement('canvas'), b = document.createElement('canvas');
    return { a, b, capa: new LienzoOverlay(a, lim, { pane: 'sat', opacity: 0, className: 'sat-cuadro', interactive: false }).addTo(map), ctx: limC ? new LienzoOverlay(b, limC, { pane: 'satctx', opacity: 0, className: 'sat-ctx', interactive: false }).addTo(map) : null };
  };
  SATV = [par(), par()]; return SATV;
}
function quitarLienzosSat() { if (!SATV) return; SATV.forEach(p => { map.removeLayer(p.capa); if (p.ctx) map.removeLayer(p.ctx); p.a.width = p.b.width = 0; }); SATV = null; }
function detalleSat() {
  if (satDet) { map.removeLayer(satDet); satDet = null; }
  const c = satCuadros[satI]; if (!c || c.pred || satTimer || !esSat()) return;
  satDet = new SatDetalle({ modo: S.capa, t: c.t.getTime(), pane: 'sat', minZoom: 6, maxNativeZoom: 7, maxZoom: 12, bounds: c.lim, opacity: .92, updateWhenIdle: true, keepBuffer: 1 }).addTo(map);
}
const pintarBlob = async (blob, cv, hueco) => {
  if (!blob) return false;
  const bm = await createImageBitmap(blob);
  if (cv.width !== bm.width || cv.height !== bm.height) { cv.width = bm.width; cv.height = bm.height; }
  const x = cv.getContext('2d', { willReadFrequently: true }); x.clearRect(0, 0, cv.width, cv.height); x.drawImage(bm, 0, 0); bm.close();
  realceLienzo(x, cv.width, cv.height, S.capa === 'nubes' ? 'nubes' : 'sat'); if (hueco) hueco(x, cv.width, cv.height);
  return true;
};
/* muestra una imagen de la secuencia: la nueva se dibuja oculta y se cambia de golpe, sin transición */
async function verSat(i, suave = false) {
  if (!satCuadros.length || !SATV) return;
  i = (i + satCuadros.length) % satCuadros.length;
  const c = satCuadros[i], yo = ++satDibujo;
  const vis = SATV[satVis], sig = SATV[1 - satVis];
  // si los costados de esta hora todavía no llegaron, se usan los más cercanos que ya estén
  const bc = c.blobCtx || (satCuadros.slice().sort((a, b) => Math.abs(a.t - c.t) - Math.abs(b.t - c.t)).find(x => x.blobCtx) || {}).blobCtx;
  await pintarBlob(c.blob, sig.a); if (bc) await pintarBlob(bc, sig.b, SAT_HUECO);
  if (yo !== satDibujo || !SATV) return;
  const capas = p => [p.capa, bc ? p.ctx : null].filter(Boolean);
  capas(sig).forEach(l => { l.bringToFront(); const el = l.getElement(); if (el) { el.style.transition = 'none'; el.style.opacity = 0; void el.offsetWidth; el.style.transition = 'none'; } l.setOpacity(.9); });
  // la anterior se oculta siempre, salvo que haya vuelto a ser la visible: nunca quedan dos a la vez
  const ocultar = () => { if (!SATV || SATV[satVis] === vis) return; [vis.capa, bc ? vis.ctx : null].filter(Boolean).forEach(l => { const el = l.getElement(); if (el) el.style.transition = 'none'; l.setOpacity(0); }); };
  satVis = 1 - satVis; satI = i;
  ocultar();   // cambio directo, sin transición
  marcaSat(); pintarTiempo();
  if (!satTimer) detalleSat();
}
let satPausado = false;   // la secuencia se reproduce sola salvo que la persona la pause
function pararSat() { satPausado = true; clearInterval(satTimer); satTimer = null; detalleSat(); pintarTiempo(); }
function animarSat() {
  if (satTimer || satCuadros.length < 2) return;
  satPausado = false;
  if (satDet) { map.removeLayer(satDet); satDet = null; }
  let pausa = 0;
  satTimer = setInterval(() => {
    if (satI === satCuadros.length - 1 && pausa++ < 1) return;   // la última imagen (la más actual) queda el doble
    pausa = 0; verSat(satI + 1, true);
  }, 1000);
  pintarTiempo();
}
async function satelite(on) {
  const yo = ++satPedido;
  clearInterval(satTimer); satTimer = null;
  if (satDet) { map.removeLayer(satDet); satDet = null; }
  quitarLienzosSat(); satCuadros = []; satI = 0;
  if (mascara) mascara.setStyle({ fillOpacity: on ? .18 : .6 });
  satModo = on ? S.capa : null; satT0 = Date.now();
  if (!on) { pintarTiempo(); return; }
  const ley = t => { const el = $('#leyenda b'); if (el) el.textContent = t; };
  ley('Satélite · cargando la última imagen…');
  try { SAT = await (window.__satLista || fetch('api.php?accion=satLista')).then(r => r.clone ? r.clone().json() : r); window.__satLista = null; } catch (e) { SAT = null; }
  if (yo !== satPedido) return;
  if (!SAT || !SAT.cuadros || !SAT.cuadros.length) { ley('Satélite no disponible en este momento'); return; }
  for (const k of [...SAT_LISTO.keys()]) if (!SAT.cuadros.includes(+k.replace(/^\D+/, ''))) SAT_LISTO.delete(k);
  SAT_HUECO = null;
  const lim = L.latLngBounds([SAT.lat[0], SAT.lng[0]], [SAT.lat[1], SAT.lng[1]]);
  const limC = SAT.ctx ? L.latLngBounds([SAT.ctx.lat[0], SAT.ctx.lng[0]], [SAT.ctx.lat[1], SAT.ctx.lng[1]]) : null;
  lienzosSat(lim, limC);
  // el contexto deja vacío el rectángulo de la imagen principal: si no, las nubes se ven dos veces y aparece un borde
  const mx = g => g * Math.PI / 180, my = l => Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360));
  const hueco = (x, w, h) => {
    const X = g => (mx(g) - mx(SAT.ctx.lng[0])) / (mx(SAT.ctx.lng[1]) - mx(SAT.ctx.lng[0])) * w, Y = l => (my(SAT.ctx.lat[1]) - my(l)) / (my(SAT.ctx.lat[1]) - my(SAT.ctx.lat[0])) * h;
    const x0 = Math.ceil(X(SAT.lng[0])) + 1, x1 = Math.floor(X(SAT.lng[1])) - 1, y0 = Math.ceil(Y(SAT.lat[1])) + 1, y1 = Math.floor(Y(SAT.lat[0])) - 1;
    x.clearRect(x0, y0, x1 - x0, y1 - y0);
  };
  SAT_HUECO = hueco;
  // se guarda la imagen original tal como llega del servidor; colorearla es rápido y se hace al mostrarla
  const pedir = async (t, ctx) => {
    const clave = (ctx ? 'ctx' : 'img') + t; let r = SAT_LISTO.get(clave);
    if (!r) {
      try { const res = await fetch(`api.php?accion=satImagen${ctx ? '&r=ctx' : ''}&t=${t}`); const b = res.ok ? await res.blob() : null; r = b && /^image\//.test(b.type || 'image/') && b.size > 1000 ? { blob: b } : null; } catch (e) { r = null; }
      if (r) SAT_LISTO.set(clave, r);
    }
    return r;
  };
  // un cuadro: imagen principal y contexto, comprimidos; se ubica en orden por hora sin perder la imagen que se está viendo
  const cuadro = async t => {
    let r = await pedir(t, false);
    if (!r && yo === satPedido) { await new Promise(ok => setTimeout(ok, 1500)); r = await pedir(t, false); }   // un reintento si el servidor tardó
    if (yo !== satPedido || !r) return;
    const actual = satCuadros[satI];
    const c = { t: new Date(t), blob: r.blob, blobCtx: null, lim };
    satCuadros.push(c); satCuadros.sort((a, b) => a.t - b.t);
    if (actual) satI = satCuadros.indexOf(actual);
    if (satCuadros.length === 1) await verSat(0); else pintarTiempo();
    if (!satTimer && !satPausado && satCuadros.length >= 2) animarSat();   // el bucle arranca con 2 imágenes
  };
  // 1) la última imagen; 2) el resto de la secuencia, de a tres a la vez; 3) recién después, los costados (contexto)
  const orden = SAT.cuadros.slice().reverse();
  await cuadro(orden[0]);
  if (yo !== satPedido) return;
  if (!satCuadros.length) { ley('Satélite no disponible en este momento'); return; }
  const cola = orden.slice(1);
  const trabajador = async () => { while (cola.length && yo === satPedido) await cuadro(cola.shift()); };
  await Promise.all([trabajador(), trabajador(), trabajador()]);
  if (yo !== satPedido) return;
  if (!satTimer) verSat(satI);
  predecir();
  // el clima exacto ya calculado se vuelve a validar con la imagen del satélite
  for (const [, e] of EXACTO) if (e.p && e.p.frio == null) await validarSatelite(e.p);
  pintarAhora();
  if (!limC) return;
  const colaC = satCuadros.filter(c => !c.pred).reverse();
  const trabC = async () => { while (colaC.length && yo === satPedido) { const c = colaC.shift(); const rc = await pedir(c.t.getTime(), true); if (rc) c.blobCtx = rc.blob; } };
  await Promise.all([trabC(), trabC()]);
}
/* imagen principal coloreada de la hora que se ve (para la imagen para compartir) */
async function lienzoSatActual() {
  const c = satCuadros[satI]; if (!c) return null;
  const cv = document.createElement('canvas'); await pintarBlob(c.blob, cv); return cv;
}
/* ---------- predicción por IA del satélite (pronóstico inmediato por movimiento de nubes) ----------
   1) Se pasan las imágenes observadas a un valor de frío (0 despejado … 1 tope de tormenta).
   2) Se mide cuánto y hacia dónde se movieron las nubes en los últimos 30 min, por bloques (búsqueda del mejor encaje).
   3) Se proyecta la última imagen hacia adelante con ese movimiento, de a 10 minutos.
   4) Antes de mostrarla, se prueba el método con el pasado: se predice la última imagen observada desde las anteriores
      y se compara con lo que realmente pasó. Ese acierto decide el horizonte: 1 h, o 2 h solo si el acierto es muy alto. */
const IA = { on: (() => { try { return localStorage.getItem('pluvia.ia') !== '0'; } catch (e) { return true; } })(), acierto: null, horas: 0, calc: 0 };
const esperar = () => new Promise(r => setTimeout(r, 0));
async function frioDe(blob, esc) {
  const bm = await createImageBitmap(blob), w = Math.round(bm.width / esc), h = Math.round(bm.height / esc);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bm, 0, 0, w, h); bm.close();
  const p = x.getImageData(0, 0, w, h).data, F = window.PluviaSat.FRIO, o = new Float32Array(w * h);
  for (let i = 0, k = 0; i < p.length; i += 4, k++) o[k] = p[i + 3] ? F[((p[i] >> 3) << 10) | ((p[i + 1] >> 3) << 5) | (p[i + 2] >> 3)] / 255 : 0;
  return { w, h, d: o };
}
/* movimiento por bloques entre dos imágenes separadas «pasos» × 10 min; devuelve px por paso de 10 min en la grilla reducida */
async function movimiento(A, B, pasos) {
  const { w, h } = A, BL = 12, R = 7, gw = Math.ceil(w / BL), gh = Math.ceil(h / BL), U = new Float32Array(gw * gh), V = new Float32Array(gw * gh), ok = new Uint8Array(gw * gh);
  for (let by = 0; by < gh; by++) {
    for (let bx = 0; bx < gw; bx++) {
      const x0 = bx * BL, y0 = by * BL;
      let s = 0, s2 = 0, n = 0;
      for (let y = y0; y < Math.min(h, y0 + BL); y++) for (let x = x0; x < Math.min(w, x0 + BL); x++) { const v = A.d[y * w + x]; s += v; s2 += v * v; n++; }
      if (!n || s / n < .2 || s2 / n - (s / n) ** 2 < .002) continue;   // sin nubes o sin textura: no se puede medir
      let mejor = 1e9, du = 0, dv = 0;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        let e = 0;
        for (let y = y0; y < y0 + BL && e < mejor; y += 2) { const yy = y + dy; if (yy < 0 || yy >= h || y >= h) { e += 1; continue; } for (let x = x0; x < x0 + BL; x += 2) { const xx = x + dx; if (xx < 0 || xx >= w || x >= w) { e += 1; continue; } e += Math.abs(A.d[y * w + x] - B.d[yy * w + xx]); } }
        if (e < mejor) { mejor = e; du = dx; dv = dy; }
      }
      const k = by * gw + bx; U[k] = du / pasos; V[k] = dv / pasos; ok[k] = 1;
    }
    if (by % 6 === 0) await esperar();
  }
  // donde no se pudo medir, se completa con el promedio de los vecinos; después se suaviza
  for (let it = 0; it < 6; it++) for (let k = 0; k < gw * gh; k++) { if (ok[k]) continue; const x = k % gw, y = (k / gw) | 0; let su = 0, sv = 0, m = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + a, yy = y + b; if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue; const j = yy * gw + xx; if (ok[j]) { su += U[j]; sv += V[j]; m++; } } if (m) { U[k] = su / m; V[k] = sv / m; ok[k] = 2; } }
  for (let it = 0; it < 2; it++) { const u2 = U.slice(), v2 = V.slice(); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let su = 0, sv = 0, m = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const xx = x + a, yy = y + b; if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue; su += u2[yy * gw + xx]; sv += v2[yy * gw + xx]; m++; } U[y * gw + x] = su / m; V[y * gw + x] = sv / m; } }
  return { gw, gh, BL, U, V };
}
/* proyecta una imagen «pasos» × 10 min hacia adelante (cada píxel toma el valor de donde venía la nube) */
function avanzar(A, M, pasos) {
  const { w, h, d } = A, o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = Math.min(M.gw - 1, (x / M.BL) | 0), gy = Math.min(M.gh - 1, (y / M.BL) | 0), k = gy * M.gw + gx;
    const sx = Math.round(x - M.U[k] * pasos), sy = Math.round(y - M.V[k] * pasos);
    o[y * w + x] = sx >= 0 && sy >= 0 && sx < w && sy < h ? d[sy * w + sx] : 0;
  }
  return { w, h, d: o };
}
/* acierto: coincidencia de nubes altas y topes (frío > 0,45) entre lo predicho y lo observado */
function aciertoDe(P, O) {
  let a = 0, f = 0, e = 0;
  for (let i = 0; i < P.d.length; i++) { const p = P.d[i] > .45, o = O.d[i] > .45; if (p && o) a++; else if (p) f++; else if (o) e++; }
  return a + f + e ? a / (a + f + e) : 0;
}
async function predecir() {
  const yo = ++IA.calc, sp = satPedido;
  satCuadros = satCuadros.filter(c => !c.pred); satI = Math.min(satI, satCuadros.length - 1);
  if (!IA.on || satCuadros.length < 5) { pintarTiempo(); marcaSat(); return; }
  const obs = satCuadros.slice(-5), ESC = 2;
  const F = [];
  for (const c of obs) { F.push(await frioDe(c.blob, ESC)); if (yo !== IA.calc) return; }
  // prueba con el pasado: la última observada, predicha desde las anteriores
  const Mp = await movimiento(F[0], F[3], 3); if (yo !== IA.calc) return;
  IA.acierto = aciertoDe(avanzar(F[3], Mp, 1), F[4]);
  IA.horas = IA.acierto >= .85 ? 2 : 1;
  const M = await movimiento(F[1], F[4], 3); if (yo !== IA.calc) return;
  const ult = obs[obs.length - 1], cv = document.createElement('canvas');
  const bmU = await createImageBitmap(ult.blob); cv.width = bmU.width; cv.height = bmU.height; bmU.close();
  const x = cv.getContext('2d');
  for (let k = 1; k <= IA.horas * 6; k++) {
    const P = avanzar(F[4], M, k), img = x.createImageData(cv.width, cv.height), q = img.data;
    // de la grilla reducida al tamaño real; el valor de frío se guarda como gris (la paleta lo colorea al mostrarlo)
    for (let y = 0; y < cv.height; y++) for (let xx = 0; xx < cv.width; xx++) { const v = P.d[Math.min(P.h - 1, (y / ESC) | 0) * P.w + Math.min(P.w - 1, (xx / ESC) | 0)], i = (y * cv.width + xx) * 4, g = Math.round(v * 255); q[i] = q[i + 1] = q[i + 2] = g; q[i + 3] = g ? 255 : 0; }
    x.putImageData(img, 0, 0);
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    if (yo !== IA.calc || !IA.on || sp !== satPedido) return;
    satCuadros.push({ t: new Date(ult.t.getTime() + k * 600e3), blob, blobCtx: null, lim: ult.lim, pred: k });
    await esperar();
  }
  pintarTiempo(); marcaSat();
}
function cambiarIA(on) {
  IA.on = on; try { localStorage.setItem('pluvia.ia', on ? '1' : '0'); } catch (e) { /* sin almacenamiento */ }
  if (!on) { const actual = satCuadros[satI]; satCuadros = satCuadros.filter(c => !c.pred); if (actual && actual.pred) verSat(satCuadros.length - 1); else satI = Math.max(0, satCuadros.indexOf(actual)); }
  pintarLeyenda(); marcaSat(); pintarTiempo();
  if (on) predecir();
}
const horaSat = c => c.t.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' });
function marcaSat() {
  const c = satCuadros[satI]; if (!c) return;
  const ultObs = satCuadros.filter(q => !q.pred).length - 1;
  const el = $('#leyenda b'); if (el) el.innerHTML = c.pred ? `Predicción IA <small class="num">${horaSat(c)} · +${c.pred * 10} min</small>` : `${S.capa === 'nubes' ? 'Nubes' : 'Satélite infrarrojo'} <small class="num">${horaSat(c)}${satI === ultObs ? ' · última' : ''}</small>`;
  $('#leyenda').classList.toggle('pred', !!c.pred);
}

/* ---------- línea de tiempo: ahora y las próximas horas ---------- */
let tPlay = null;
const nHoras = () => Math.max(1, (CLIMA.horas || []).length - H0);
function etiquetaHora(t) {
  const iso = CLIMA.horas && CLIMA.horas[H0 + t]; if (!iso || !t) return { a: 'Ahora', b: '' };
  const d = new Date(iso + ':00'), hoy = new Date(CLIMA.horas[H0] + ':00');
  const dia = d.toDateString() === hoy.toDateString() ? 'Hoy' : new Date(hoy.getTime() + 864e5).toDateString() === d.toDateString() ? 'Mañana' : cap(DIAS[d.getDay()]);
  return { a: `${dia} ${hh(d.getHours())}`, b: `+${t} h` };
}
function pintarTiempo() {
  const pi = $('#tPista');
  if (esSat()) {
    // con satélite, la línea recorre las imágenes de las últimas 2 h: se puede pausar y elegir una
    const n = Math.max(1, satCuadros.length), c = satCuadros[satI];
    $('#tiempo').classList.remove('fija'); $('#tiempo').classList.add('sat');
    const ultO = satCuadros.filter(q => !q.pred).length - 1, tU = satCuadros[ultO] ? satCuadros[ultO].t : null;
    $('#tHora').innerHTML = c ? `<b>${horaSat(c)}</b><small>${c.pred ? 'predicción +' + c.pred * 10 + ' min' : satI === ultO ? 'última' : '-' + Math.round((tU - c.t) / 60e3) + ' min'}</small>` : '<b>Satélite</b>';
    $('#tiempo').classList.toggle('en-pred', !!(c && c.pred));
    const pct = n > 1 ? satI / (n - 1) * 100 : 100;
    $('#tMan').style.left = pct + '%'; $('#tRel').style.width = pct + '%';
    pi.setAttribute('aria-valuemax', String(n - 1)); pi.setAttribute('aria-valuenow', String(satI)); pi.setAttribute('aria-valuetext', c ? horaSat(c) : '');
    pi.querySelectorAll('span,.t-pred').forEach(x => x.remove()); delete pi.dataset.marcas;
    if (ultO < n - 1 && n > 1) pi.insertAdjacentHTML('beforeend', `<em class="t-pred" style="left:${(ultO / (n - 1) * 100).toFixed(2)}%;right:0" title="Predicción IA · acierto medido ${Math.round((IA.acierto || 0) * 100)}%"></em>`);
    pi.insertAdjacentHTML('beforeend', satCuadros.map((q, k) => true ? `<span style="left:${(n > 1 ? k / (n - 1) * 100 : 100).toFixed(2)}%">${horaSat(q)}</span>` : '').join(''));
    $('#tPlay use').setAttribute('href', satTimer ? '#i-pause' : '#i-play');
    $('#tPlay').setAttribute('aria-label', satTimer ? 'Pausar el satélite' : 'Reproducir las últimas 2 h del satélite');
    return;
  }
  if ($('#tiempo').classList.contains('sat')) { $('#tiempo').classList.remove('sat', 'en-pred'); pi.querySelectorAll('span,.t-pred').forEach(x => x.remove()); delete pi.dataset.marcas; }
  const n = nHoras(), fija = capaDe(S.capa).fija, e = etiquetaHora(S.t);
  $('#tiempo').classList.toggle('fija', !!fija);
  $('#tHora').innerHTML = fija ? `<b>Ahora</b>` : `<b>${e.a}</b>${e.b ? `<small>${e.b}</small>` : ''}`;
  const pct = n > 1 ? S.t / (n - 1) * 100 : 0;
  $('#tMan').style.left = pct + '%'; $('#tRel').style.width = pct + '%';
  pi.setAttribute('aria-valuemax', String(n - 1)); pi.setAttribute('aria-valuenow', String(S.t)); pi.setAttribute('aria-valuetext', e.a);
  if (!pi.dataset.marcas && CLIMA.horas && CLIMA.horas.length) {
    pi.dataset.marcas = '1';
    pi.insertAdjacentHTML('beforeend', [...Array(n)].map((_, k) => { const h = HORA(H0 + k); return k === 0 ? '' : h === 0 ? `<span class="dia" style="left:${(k / (n - 1) * 100).toFixed(2)}%">${etiquetaHora(k).a.replace(/ \d+ h$/, '')}</span>` : h % 6 === 0 ? `<span style="left:${(k / (n - 1) * 100).toFixed(2)}%">${h}</span>` : ''; }).join(''));
  }
  $('#tPlay use').setAttribute('href', tPlay ? '#i-pause' : '#i-play');
  $('#tPlay').setAttribute('aria-label', 'Reproducir las próximas horas');
}
function irHora(t) {
  const n = nHoras(); t = Math.max(0, Math.min(n - 1, Math.round(t)));
  if (capaDe(S.capa).fija && t) { S.capa = 'lluvia'; S.t = t; aplicarCapa(); guardarUrl(); return; }
  if (t === S.t && capaCalor) return;
  S.t = t; pintarCapas(); pintarLeyenda(); pintarTiempo();
  if (capaCalor) capaCalor.dibujar();
  if (capaAnim) capaAnim.campo();
  pintarEtiquetas(); pintarEstaciones();
}
function pararPlay() { if (tPlay) { clearInterval(tPlay); tPlay = null; } if ($('#tPlay use')) $('#tPlay use').setAttribute('href', '#i-play'); }
function iniciarTiempo() {
  const pi = $('#tPista');
  const total = () => modoSat() ? satCuadros.length - 1 : nHoras() - 1;
  const ir = v => { if (modoSat()) { const i = Math.max(0, Math.min(satCuadros.length - 1, Math.round(v))); satPausado = true; if (satTimer) { clearInterval(satTimer); satTimer = null; } if (i !== satI || !satDet) verSat(i); } else irHora(v); };
  const desde = ev => { const r = pi.getBoundingClientRect(); return (ev.clientX - r.left) / r.width * total(); };
  pi.addEventListener('pointerdown', ev => { pararPlay(); pi.setPointerCapture(ev.pointerId); ir(desde(ev)); const mv = e => ir(desde(e)); pi.addEventListener('pointermove', mv); pi.addEventListener('pointerup', () => pi.removeEventListener('pointermove', mv), { once: true }); });
  pi.addEventListener('keydown', ev => { const d = { ArrowRight: 1, ArrowLeft: -1, PageUp: 6, PageDown: -6 }[ev.key]; const pos = modoSat() ? satI : S.t; if (ev.key === 'Home') ir(0); else if (d) { ev.preventDefault(); pararPlay(); ir(pos + d); } });
  $('#tPlay').onclick = () => {
    if (esSat()) { if (satTimer) pararSat(); else animarSat(); return; }
    if (tPlay) { pararPlay(); return; }
    if (capaDe(S.capa).fija) S.capa = 'lluvia';
    tPlay = setInterval(() => irHora(S.t + 1 >= nHoras() ? 0 : S.t + 1), 650);
    pintarTiempo();
  };
}

/* ---------- filtros ---------- */
function elegir(sel, encuadre = true) {
  S.sel = sel;
  if (!sel.lugar) { if (gLug) gLug.clearLayers(); if ($('#buscaIn')) $('#buscaIn').value = ''; }
  $('#fReg').querySelectorAll('button').forEach(b => b.classList.toggle('on', sel.tipo === 'pais' ? b.dataset.reg === 'pais' : sel.tipo === 'region' && b.dataset.reg === sel.id));
  $('#fProv span').textContent = sel.tipo === 'prov' ? provPor(sel.id)?.properties.nombre || 'Provincia' : 'Provincia';
  $('#fYo').classList.toggle('vivo', !!sel.yo);
  $('#provLista').hidden = true; $('#fProv').setAttribute('aria-expanded', 'false');
  resaltar(); pintarEtiquetas(); pintarAhora(); pintarAlertas();
  if (encuadre) encuadrarSel();
  guardarUrl();
}
function pintarListaProv() {
  const grupo = r => PROV.features.filter(f => f.properties.region === r).sort((a, b) => a.properties.nombre.localeCompare(b.properties.nombre, 'es'));
  $('#provLista').innerHTML = ['norte', 'centro', 'sur'].map(r => `<span class="grp">${REG[r]}</span>${grupo(r).map(f => { const p = CLIMA.puntos.find(x => x.prov === f.properties.id && x.cap); return `<button role="option" data-prov="${f.properties.id}" class="${S.sel.tipo === 'prov' && S.sel.id === f.properties.id ? 'on' : ''}">${esc(f.properties.nombre)}${p ? `<small class="num">${n0(p.t)}°</small>` : ''}</button>`; }).join('')}`).join('');
  $('#provLista').querySelectorAll('[data-prov]').forEach(b => b.onclick = () => elegir({ tipo: 'prov', id: b.dataset.prov }));
}
function iniciarFiltros() {
  // los controles que flotan sobre el mapa no le pasan gestos: deslizar las capas no mueve el mapa
  ['#capas', '.i-filtros', '#tiempo', '#leyenda', '.i-ctl', '#provLista', '#buscaLista'].forEach(sel => {
    const el = $(sel); if (!el) return;
    ['touchstart', 'touchmove', 'pointerdown', 'pointermove'].forEach(t => el.addEventListener(t, e => e.stopPropagation(), { passive: true }));
  });
  $('#fReg').querySelectorAll('button').forEach(b => b.onclick = () => elegir(b.dataset.reg === 'pais' ? { tipo: 'pais', id: 'pais' } : { tipo: 'region', id: b.dataset.reg }));
  $('#fProv').onclick = e => { e.stopPropagation(); const l = $('#provLista'); pintarListaProv(); l.hidden = !l.hidden; l.style.left = innerWidth > 900 ? ($('#fProv').getBoundingClientRect().left) + 'px' : ''; $('#fProv').setAttribute('aria-expanded', String(!l.hidden)); };
  document.addEventListener('click', e => { if (!e.target.closest('#provLista') && !e.target.closest('#fProv')) $('#provLista').hidden = true; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#provLista').hidden = true; });
  $('#fYo').onclick = () => ubicar(true);
  $('#bCompartir').onclick = compartir;
}

/* ---------- ubicación del visitante ---------- */
function provDePunto(lat, lng) { const pt = turf.point([lng, lat]); const f = PROV.features.find(f => turf.booleanPointInPolygon(pt, f)); return f ? f.properties.id : null; }
function ubicar(pedido) {
  if (!navigator.geolocation) { if (pedido) toast('Este navegador no permite ubicar el equipo'); return; }
  navigator.geolocation.getCurrentPosition(pos => {
    S.yo = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    S.yoProv = provDePunto(S.yo.lat, S.yo.lng);
    gYo.clearLayers(); L.marker([S.yo.lat, S.yo.lng], { interactive: false, icon: L.divIcon({ className: 'v-yo', html: '<i></i>', iconSize: [0, 0] }) }).addTo(gYo);
    if (!S.yoProv) { if (pedido) toast('Tu ubicación está fuera de Argentina: se muestra todo el país'); return; }
    const q = new URLSearchParams(location.search);
    if (pedido) elegir({ tipo: 'prov', id: S.yoProv, yo: true });
  }, () => { if (pedido) toast('No se pudo obtener tu ubicación. Revisá el permiso del navegador.'); }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 });
}

/* ---------- enlace con la selección (para compartir) ---------- */
function guardarUrl() {
  const q = new URLSearchParams();
  if (S.sel.lugar && S.lugar) { q.set('lugar', S.lugar.nombre); q.set('lat', S.lugar.lat.toFixed(3)); q.set('lng', S.lugar.lng.toFixed(3)); }
  else if (S.sel.tipo === 'prov' && !S.sel.yo) q.set('prov', S.sel.id); else if (S.sel.tipo === 'region' && S.sel.id !== 'norte') q.set('region', S.sel.id); else if (S.sel.tipo === 'pais') q.set('region', 'pais');
  if (S.capa !== 'sat') q.set('capa', S.capa);
  const u = location.pathname + (q.toString() ? '?' + q : '') + location.hash;
  try { history.replaceState(null, '', u); } catch (e) { /* sin historial */ }
}
function leerUrl() {
  const q = new URLSearchParams(location.search);
  if (q.get('capa') === 'torm') S.capa = 'lluvia'; else if (CAPAS.some(c => c.k === q.get('capa'))) S.capa = q.get('capa');
  if (q.get('prov') && provPor(q.get('prov'))) S.sel = { tipo: 'prov', id: q.get('prov') };
  else if (['norte', 'centro', 'sur'].includes(q.get('region'))) S.sel = { tipo: 'region', id: q.get('region') };
  else if (q.get('region') === 'pais') S.sel = { tipo: 'pais', id: 'pais' };
  const la = +q.get('lat'), lo = +q.get('lng');
  if (q.get('lugar') && la && lo && la > -60 && la < -15 && lo > -80 && lo < -50) S.lugarUrl = { lat: la, lng: lo, nombre: q.get('lugar').slice(0, 60), sub: '' };
}

/* ---------- buscador de ciudades y lugares (Open-Meteo Geocoding, Argentina) ---------- */
let tBusca = null, BUS = [], busI = -1, gLug = null;
function elegirLugar(l) {
  S.lugar = l;
  const prov = provDePunto(l.lat, l.lng);
  if (!gLug) gLug = L.layerGroup().addTo(map);
  gLug.clearLayers(); L.marker([l.lat, l.lng], { interactive: false, icon: L.divIcon({ className: 'v-lug', html: '<i><svg><use href="#i-pin"/></svg></i>', iconSize: [0, 0] }) }).addTo(gLug);
  elegir({ tipo: 'prov', id: prov || 'buenos-aires', lugar: true }, false);
  encuadrarSel();
  $('#buscaIn').value = l.nombre; $('#buscaLista').hidden = true; $('#busca').setAttribute('aria-expanded', 'false');
}
function pintarBusca() {
  const el = $('#buscaLista');
  if (!BUS.length) { el.innerHTML = `<p class="vacio">Sin resultados en Argentina</p>`; el.style.left = innerWidth > 900 ? $('#busca').getBoundingClientRect().left + 'px' : ''; el.hidden = false; return; }
  el.innerHTML = BUS.map((r, i) => `<button role="option" data-i="${i}" class="${i === busI ? 'on' : ''}" aria-selected="${i === busI}"><span>${esc(r.nombre)}</span><small>${esc(r.sub)}</small></button>`).join('');
  el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => elegirLugar(BUS[+b.dataset.i]));
  el.style.left = innerWidth > 900 ? $('#busca').getBoundingClientRect().left + 'px' : ''; el.hidden = false; $('#busca').setAttribute('aria-expanded', 'true');
}
async function buscar(t) {
  try {
    const q = new URLSearchParams({ name: t, count: 8, language: 'es', format: 'json', countryCode: 'AR' });
    const j = await (await fetch('https://geocoding-api.open-meteo.com/v1/search?' + q)).json();
    if ($('#buscaIn').value.trim() !== t) return;
    // primero ciudades y pueblos (por población), después el resto; nombres y zonas en forma corta
    const corto = t => String(t || '').replace(/^(Departamento|Partido|Municipio) (de|del) /i, '').replace(/^Provincia (de|del) /i, '');
    const titulo = t => t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s/(-])\p{L}/gu, m => m.toUpperCase()) : t;
    const peso = r => (/^PPL/.test(r.feature_code || '') ? 0 : /^AIR/.test(r.feature_code || '') || /aero/i.test(r.name) ? 2 : 1);
    const vistos = new Set();
    BUS = (j.results || []).slice().sort((a, b) => peso(a) - peso(b) || (b.population || 0) - (a.population || 0))
      .map(r => ({ lat: r.latitude, lng: r.longitude, nombre: titulo(r.name), sub: [corto(r.admin2), corto(r.admin1)].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ') }))
      .filter(r => { const k = r.nombre + '|' + r.sub; if (vistos.has(k)) return false; vistos.add(k); return true; }).slice(0, 6);
    busI = BUS.length ? 0 : -1; pintarBusca();
  } catch (e) { BUS = []; pintarBusca(); }
}
function iniciarBusca() {
  const inp = $('#buscaIn');
  inp.addEventListener('input', () => { clearTimeout(tBusca); const t = inp.value.trim(); if (t.length < 2) { $('#buscaLista').hidden = true; return; } tBusca = setTimeout(() => buscar(t), 260); });
  inp.addEventListener('keydown', e => {
    const l = $('#buscaLista');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!BUS.length) return; e.preventDefault(); busI = (busI + (e.key === 'ArrowDown' ? 1 : -1) + BUS.length) % BUS.length; pintarBusca(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (BUS[busI] && !l.hidden) elegirLugar(BUS[busI]); }
    else if (e.key === 'Escape') { l.hidden = true; inp.blur(); }
  });
  inp.addEventListener('focus', () => { inp.select(); if (BUS.length && inp.value.trim().length >= 2) pintarBusca(); });
  document.addEventListener('click', e => { if (!e.target.closest('#busca') && !e.target.closest('#buscaLista')) $('#buscaLista').hidden = true; });
}

/* ---------- compartir: imagen para redes con la alerta, el mapa y los datos de la zona ---------- */
const LOGO_D = 'M95 365V278.75A35 35 0 0 1 151 250.75L230 310A100 100 0 1 0 290 130H95';
function logo(ctx, x, y, s, col) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s / 395, s / 395); ctx.translate(-45, -33);
  ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 70; ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(LOGO_D)); ctx.beginPath(); ctx.arc(95, 130, 35, 0, Math.PI * 2); ctx.fill(); ctx.fill(new Path2D('M366 366H424V304Z'));
  ctx.restore();
}
const RUMBOS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
const rumbo = g => RUMBOS[Math.round(((g || 0) % 360) / 22.5) % 16];
/* dibuja un ícono del sprite (viewBox 24) en el lienzo */
function icono(ctx, id, x, y, s, col) {
  const sym = document.getElementById(id); if (!sym) return;
  ctx.save(); ctx.translate(x, y); ctx.scale(s / 24, s / 24); ctx.fillStyle = col;
  sym.querySelectorAll('path').forEach(p => ctx.fill(new Path2D(p.getAttribute('d'))));
  sym.querySelectorAll('rect').forEach(r => { ctx.beginPath(); ctx.roundRect(+r.getAttribute('x'), +r.getAttribute('y'), +r.getAttribute('width'), +r.getAttribute('height'), +(r.getAttribute('rx') || 0)); ctx.fill(); });
  sym.querySelectorAll('circle').forEach(c => { ctx.beginPath(); ctx.arc(+c.getAttribute('cx'), +c.getAttribute('cy'), +c.getAttribute('r'), 0, 7); ctx.fill(); });
  ctx.restore();
}
/* datos de la imagen: coherentes con la capa elegida y con la zona */
function datosImagen() {
  const ps = (punto() || S.sel.tipo === 'prov' && !puntosSel().length ? [puntoRef()] : puntosSel()).filter(Boolean);
  const xs = ps.map(prox24).filter(Boolean), max = (a, d = 0) => a.length ? Math.max(...a) : d, prom = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
  const tot = max(xs.map(x => x.tot)), prob = max(xs.flatMap(x => x.r.map(y => y.pr))), raf = max(xs.map(x => x.pico.raf));
  const ini = r => xs.map(x => x.r.find(r)).filter(Boolean).sort((a, b) => a.h - b.h)[0];
  const p = puntoRef() || {};
  const uno = ps.length === 1, pr = uno ? '' : ' prom.';
  const D = {
    lluvia: ['Lluvia 24 h', n1(tot), 'mm'], prob: ['Prob. de lluvia', n0(prob), '%'],
    vel: ['Viento' + pr, n0(prom(ps.map(q => q.v))), 'km/h'], rafp: ['Ráfagas' + pr, n0(prom(ps.map(q => q.r))), 'km/h'], dir: ['Dirección', rumbo(p.dir), ''],
    tmax: ['Máxima', n0(max(xs.map(x => x.tmax.t), p.t)), '°'], tmin: ['Mínima', n0(Math.min(...xs.flatMap(x => x.r.map(y => y.t)), p.t ?? 99)), '°'],
    hum: ['Humedad', n0(prom(ps.map(q => q.h))), '%'], temp: ['Temperatura', n0(p.t), '°']
  };
  const orden = { viento: ['vel', 'rafp', 'dir', 'hum'], temp: ['tmax', 'tmin', 'prob', 'hum'], hum: ['hum', 'temp', 'prob', 'lluvia'] }[S.capa] || ['lluvia', 'prob', 'vel', 'hum'];
  return orden.map(k => D[k]);
}
async function compartir() {
  if (!PROV) return;
  const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  await document.fonts.ready;
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#111a24'); g.addColorStop(1, '#07090c'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  const cp = capaDe(S.capa), aviso = alertasDelDia()[0];
  // ---- mapa: ocupa casi todo el alto disponible
  const fs = (S.sel.tipo === 'pais' ? PROV.features : provsSel().map(provPor)).filter(Boolean);
  const bb = turf.bbox({ type: 'FeatureCollection', features: fs });
  const box = { x: 40, y: 196, w: 1000, h: 860 };
  const my = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const sx = box.w / ((bb[2] - bb[0]) * Math.PI / 180), sy = box.h / (my(bb[3]) - my(bb[1])), esc0 = Math.min(sx, sy) * .95;
  const cx = (bb[0] + bb[2]) / 2, cy = (my(bb[1]) + my(bb[3])) / 2;
  const P = (lng, lat) => [box.x + box.w / 2 + (lng - cx) * Math.PI / 180 * esc0, box.y + box.h / 2 - (my(lat) - cy) * esc0];
  const inv = (px, py) => [cx + (px - box.x - box.w / 2) / esc0 * 180 / Math.PI, (Math.atan(Math.exp(cy - (py - box.y - box.h / 2) / esc0)) - Math.PI / 4) * 360 / Math.PI];
  const camino = feats => { x.beginPath(); feats.forEach(f => anillos(f).forEach(r => r.forEach((q, i) => { const [a, b] = P(q[0], q[1]); i ? x.lineTo(a, b) : x.moveTo(a, b); }))); };
  x.save(); x.beginPath(); x.roundRect(box.x, box.y, box.w, box.h, 14); x.clip();
  const sat = esSat() && satCuadros.length ? { canvas: await lienzoSatActual() } : null;
  if (sat) {
    x.fillStyle = '#0d1117'; x.fillRect(box.x, box.y, box.w, box.h); camino(PROV.features); x.fillStyle = '#18222d'; x.fill();
    const [x0, y0] = P(SAT.lng[0], SAT.lat[1]), [x1, y1] = P(SAT.lng[1], SAT.lat[0]);
    x.drawImage(sat.canvas, x0, y0, x1 - x0, y1 - y0);
  } else { camino(PROV.features); x.fillStyle = '#18222d'; x.fill(); }
  if (cp.esc) {
    const paso = 8, w = Math.ceil(box.w / paso), h = Math.ceil(box.h / paso), off = document.createElement('canvas'); off.width = w; off.height = h;
    const oc = off.getContext('2d'), img = oc.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const [lng, lat] = inv(box.x + i * paso + paso / 2, box.y + j * paso + paso / 2); const col = colorEn(cp.esc, idw(lat, lng, CLIMA.puntos, cp.val)), k = (j * w + i) * 4; img.data[k] = col[0]; img.data[k + 1] = col[1]; img.data[k + 2] = col[2]; img.data[k + 3] = Math.round((col[3] ?? 1) * 230); }
    oc.putImageData(img, 0, 0);
    x.save(); camino(PROV.features); x.clip(); x.imageSmoothingEnabled = true; x.drawImage(off, box.x, box.y, w * paso, h * paso); x.restore();
  }

  camino(PROV.features); x.lineWidth = .9; x.strokeStyle = sat ? 'rgba(255,255,255,.38)' : 'rgba(255,255,255,.24)'; x.stroke();
  if (S.sel.tipo !== 'pais') { camino(fs); x.lineWidth = 1.8; x.strokeStyle = '#4cb4ff'; x.stroke(); }
  if (punto()) { const [a2, b2] = P(punto().lng, punto().lat); x.beginPath(); x.arc(a2, b2, 11, 0, 7); x.fillStyle = '#4cb4ff'; x.fill(); x.lineWidth = 4; x.strokeStyle = '#fff'; x.stroke(); }
  x.restore();
  // ---- encabezado: la alerta, con su ícono según el nivel
  x.textBaseline = 'alphabetic'; x.textAlign = 'left';
  const ahora = new Date(), hora = S.t ? ' · ' + etiquetaHora(S.t).a : '';
  let titulo, sub, colT;
  if (aviso) {
    colT = COL_AL[aviso.nivel] || '#eef2f6';
    x.fillStyle = colT;
    x.save(); x.translate(58, 56); x.beginPath(); x.moveTo(38, 4); x.lineTo(76, 70); x.lineTo(0, 70); x.closePath(); x.lineJoin = 'round'; x.lineWidth = 8; x.strokeStyle = colT; x.stroke(); x.fill(); x.restore();
    x.fillStyle = '#10151c'; x.font = '700 44px Outfit, sans-serif'; x.textAlign = 'center'; x.fillText('!', 96, 118); x.textAlign = 'left';
    const ev = cap(String(aviso.evento || 'clima').toLowerCase());
    const fem = { amarillo: 'amarilla', naranja: 'naranja', rojo: 'roja' }, masc = { amarillo: 'amarillo', naranja: 'naranja', rojo: 'rojo' };
    titulo = aviso.fuente === 'pronostico' ? `Aviso ${masc[aviso.nivel] || ''} · ${ev}` : aviso.fuente === 'obs' ? `Observado · ${ev}` : `Alerta ${fem[aviso.nivel] || ''} · ${ev}`;
    titulo = titulo.replace(/\s+·/, ' ·');
    const donde = (aviso.fuente === 'pronostico' ? aviso.provs : aviso.fuente === 'obs' ? aviso.txt : provsAlerta(aviso)) || nombreSel();
    sub = `${donde}${aviso.fuente === 'pronostico' ? ' · ' + (aviso.det || aviso.txt) : aviso.hasta ? ' · hasta ' + fH(aviso.hasta) : ''}${aviso.fuente === 'pronostico' || aviso.fuente === 'obs' ? '' : ' · SMN'}`;
  } else {
    colT = '#eef2f6'; icono(x, cp.ico, 60, 62, 64, '#4cb4ff');
    titulo = `${cp.nom} · ${nombreSel()}`; sub = `${cp.tit}${hora} · sin alertas vigentes`;
  }
  const ajustar = (t, max, f) => { x.font = f; while (x.measureText(t).width > max && t.length > 4) t = t.slice(0, -2).trimEnd() + '…'; return t; };
  x.fillStyle = colT; x.fillText(ajustar(titulo, W - 212, '600 50px Outfit, sans-serif'), 152, 104);
  x.fillStyle = '#94a0ad'; x.fillText(ajustar(`${sub}${aviso ? hora : ''}`, W - 212, '400 27px Outfit, sans-serif'), 152, 148);
  // ---- datos: cuatro columnas iguales, coherentes con la capa
  const cols = datosImagen(), cw = (W - 120) / cols.length, y0 = 1094;
  cols.forEach(([et, v, u], i) => {
    const xx = 60 + i * cw + (i ? 32 : 0);
    if (i) { x.fillStyle = 'rgba(255,255,255,.1)'; x.fillRect(60 + i * cw, y0 + 4, 1.5, 104); }
    x.fillStyle = '#7d8996'; x.font = '500 21px Outfit, sans-serif'; x.fillText(et.toUpperCase(), xx, y0 + 26);
    x.fillStyle = '#eef2f6'; x.font = '300 60px Outfit, sans-serif'; x.fillText(v, xx, y0 + 94);
    if (u) { const w = x.measureText(v).width; x.fillStyle = '#94a0ad'; x.font = '400 28px Outfit, sans-serif'; x.fillText(u, xx + w + 8, y0 + 94); }
  });
  // ---- pie: marca y fecha en gris, sin quitar protagonismo
  x.fillStyle = 'rgba(255,255,255,.08)'; x.fillRect(60, 1244, W - 120, 1.5);
  logo(x, 60, 1272, 34, '#66717e');
  x.fillStyle = '#7d8996'; x.font = '500 26px Outfit, sans-serif'; x.textBaseline = 'middle'; x.fillText('Pluvia', 104, 1290);
  x.textAlign = 'right'; x.font = '400 23px Outfit, sans-serif';
  x.fillText(`${ahora.getDate()} ${MES[ahora.getMonth()]} ${ahora.getFullYear()} · ${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`, W - 60, 1290);
  x.textAlign = 'left'; x.textBaseline = 'alphabetic';
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const nom = `pluvia-${(S.sel.tipo === 'prov' ? S.sel.id : S.sel.id || 'argentina')}-${ahora.toISOString().slice(0, 10)}.png`;
  const file = new File([blob], nom, { type: 'image/png' });
  const url = `https://pluvia.acopia.app/${location.search}`;
  // celular: menú del sistema para compartir (WhatsApp, redes, guardar la imagen); escritorio: descarga directa
  const movil = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0);
  window.__ultimaImagen = { w: W, h: H, tam: blob.size, titulo, movil, datos: datosImagen(), sat: !!(esSat() && satCuadros.length) };
  if (movil && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: titulo, text: `${titulo} · ${nombreSel()} · Mirá el mapa en vivo: ${url}` }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nom; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Imagen descargada: compartila donde quieras');
}

/* ---------- avisos breves ---------- */
let tToast;
function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(tToast); tToast = setTimeout(() => { el.hidden = true; }, 3800); }

/* ---------- datos ---------- */
async function cargarClima() {
  try { const r = await fetch('api.php?accion=climaPais', { cache: 'no-store' }); const j = await r.json(); if (j.puntos && j.puntos.length) CLIMA = j; } catch (e) { /* se reintenta */ }
}
async function cargarAlertas() {
  try { const r = await fetch('api.php?accion=alertasPublicas', { cache: 'no-store' }); const j = await r.json(); ALERTAS = (j.alertas || []).filter(a => a.areas && a.areas.length); provinciasDeAlertas(); } catch (e) { ALERTAS = []; }
}
async function cargarObs() {
  try {
    const r = await fetch('api.php?accion=observaciones', { cache: 'no-store' }); const j = await r.json();
    OBS = (j.estaciones || []).filter(e => e.lat && e.lng).map(e => ({ ...e, prov: PROV ? provDePunto(e.lat, e.lng) : null }));
  } catch (e) { OBS = []; }
}

/* lo medido en aeropuertos ajusta el dato actual del modelo cerca de cada estación:
   una fuente convalida a la otra (el peso baja con la distancia y desaparece a 150 km) */
function fusionarObs() {
  const est = OBS.filter(e => e.hora && Date.now() / 1000 - e.hora < 5400).map(e => ({ e, m: modeloDe(e) })).filter(x => x.m);
  if (!est.length) return;
  const km = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lng - b.lng) * 111 * Math.cos(a.lat * Math.PI / 180));
  CLIMA.puntos.forEach(p => {
    if (p.aero || p.t0 != null) return;
    let wt = 0, dt = 0, wv = 0, dv = 0;
    est.forEach(({ e, m }) => {
      const d = km(p, e); if (d > 150) return;
      const w = Math.exp(-d / 60);
      if (e.t != null && m.t != null) { wt += w; dt += w * (e.t - m.t); }
      if (e.v != null && m.v != null) { wv += w; dv += w * (e.v - m.v); }
    });
    p.t0 = p.t;
    if (wt) { const c = dt / wt * wt / (wt + .3); p.t = Math.round((p.t + c) * 10) / 10; if (p.st != null) p.st = Math.round((p.st + c) * 10) / 10; }
    if (wv) { const c = dv / wv * wv / (wv + .3); p.v = Math.max(0, Math.round(p.v + c)); }
  });
}
/* índice de la hora actual dentro del pronóstico por hora (hora de Argentina) */
function horaActual() {
  const ya = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 13) + ':00';
  const hs = CLIMA.horas || []; let i = 0; hs.forEach((h, k) => { if (h <= ya) i = k; }); H0 = i;
  if (S.t >= nHoras()) S.t = 0;
}
async function refrescar() {
  await Promise.all([cargarClima(), cargarAlertas(), cargarObs()]);
  fusionarObs(); horaActual(); delete $('#tPista').dataset.marcas; $('#tPista').querySelectorAll('span').forEach(x => x.remove());
  dibujarAlertas(); aplicarCapa(); pintarAhora(); pintarAlertas();
}

/* la app instalada abre el panel; con sesión iniciada, los botones llevan al panel */
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) { location.replace('/dashboard'); return; }
async function sesionAbierta() {
  try {
    const r = await fetch('api.php?accion=sesion', { cache: 'no-store', credentials: 'same-origin' }); const j = await r.json();
    if (j && j.logueado) $('.i-acc').innerHTML = `<a class="i-btn-p" href="/dashboard"><svg><use href="#i-user"/></svg>Mi panel</a>`;
  } catch (e) { /* sin servidor */ }
}

async function iniciar() {
  sesionAbierta();
  iniciarMapa(); iniciarFiltros(); iniciarTiempo(); iniciarBusca(); pintarCapas(); pintarLeyenda();
  try { PROV = await (await fetch('geo/provincias.geojson')).json(); } catch (e) { toast('No se pudo cargar el mapa de provincias'); return; }
  leerUrl();
  dibujarProvincias();
  capaCalor = new CapaCalor(); capaCalor.addTo(map);
  capaAnim = new CapaAnim(); capaAnim.addTo(map);
  elegir(S.sel, S.sel.tipo !== 'pais');
  if (esSat()) satelite(true);   // el satélite no espera al pronóstico: es lo primero que se ve
  await refrescar();
  if (S.lugarUrl) elegirLugar(S.lugarUrl); else encuadrarSel();
  ubicar(false);
  setInterval(refrescar, 15 * 60e3);
  window.__inicio = { REF: () => { const p = puntoRef(); return p && { exacto: !!p.exacto, t: p.t, wc: p.wc, val: p.validado || "" }; }, IA: () => IA, anim: () => capaAnim, sat: () => satCuadros.filter(c => !c.pred).map(c => c.t.toISOString()), satTodos: () => satCuadros.length, satLienzo: () => SATV ? SATV[satVis].a : null, S, elegir, irHora, OBS: () => OBS, prox: () => prox24(puntoRef()), compartir, provsSel, alertasSel, CLIMA: () => CLIMA, ALERTAS: () => ALERTAS, map: () => map };
}
iniciar();
})();
