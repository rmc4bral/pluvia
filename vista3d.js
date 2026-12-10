/* Pluvia · vista 3D del relieve
   Bloque de terreno con Three.js: alturas de AWS Terrain Tiles (formato terrarium, ~30 m en Argentina),
   textura de Esri World Imagery con la lluvia, los lotes y sus números, y los pluviómetros como marcas. */
(() => {
'use strict';
const T = 256;
const lx = (lon, z) => (lon + 180) / 360 * T * 2 ** z;
const ly = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * T * 2 ** z; };
const DEM = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const SAT = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
const W = 100;
let E = null;

const imagen = url => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error(url)); i.src = url; });
function zoomPara(bb, lado, zmax) {
  for (let z = zmax; z >= 1; z--) if (Math.max(lx(bb[2], z) - lx(bb[0], z), ly(bb[1], z) - ly(bb[3], z)) <= lado) return z;
  return 1;
}
async function mosaico(bb, z, url, avance) {
  const x0 = lx(bb[0], z), x1 = lx(bb[2], z), y0 = ly(bb[3], z), y1 = ly(bb[1], z);
  const c = document.createElement('canvas'); c.width = Math.max(2, Math.ceil(x1 - x0)); c.height = Math.max(2, Math.ceil(y1 - y0));
  const ctx = c.getContext('2d'), tareas = [];
  let hechas = 0, fallas = 0;
  const total = (Math.floor(x1 / T) - Math.floor(x0 / T) + 1) * (Math.floor(y1 / T) - Math.floor(y0 / T) + 1);
  for (let tx = Math.floor(x0 / T); tx <= Math.floor(x1 / T); tx++) for (let ty = Math.floor(y0 / T); ty <= Math.floor(y1 / T); ty++) {
    tareas.push(imagen(url(z, tx, ty)).then(i => ctx.drawImage(i, tx * T - x0, ty * T - y0)).catch(() => { fallas++; }).finally(() => avance && avance(++hechas, total)));
  }
  await Promise.all(tareas);
  return { c, fallas, total };
}

/* ---------- textura ---------- */
function bases(st) {
  const s = st.sat, c = document.createElement('canvas');
  c.width = s.width; c.height = s.height;
  const x = c.getContext('2d'); x.drawImage(s, 0, 0);
  let color = c, mono = null;
  try {
    const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
    const m = document.createElement('canvas'); m.width = c.width; m.height = c.height;
    for (let i = 0; i < p.length; i += 4) {
      let g = (.299 * p[i] + .587 * p[i + 1] + .114 * p[i + 2]) * .82;
      g = Math.max(0, Math.min(255, (g - 128) * 1.05 + 128));
      p[i] = p[i + 1] = p[i + 2] = g;
    }
    m.getContext('2d').putImageData(d, 0, 0); mono = m;
  } catch (e) {
    // sin permiso para leer la imagen: textura neutra
    const n = document.createElement('canvas'); n.width = c.width; n.height = c.height;
    const nx = n.getContext('2d'); nx.fillStyle = '#6d737a'; nx.fillRect(0, 0, n.width, n.height);
    color = mono = n; st.sinFoto = true;
  }
  st.baseColor = color; st.baseMono = mono;
}
function pintar(st) {
  const d = st.datos, z = st.zt, bb = d.bbox, c = st.tex;
  const x = c.getContext('2d');
  x.clearRect(0, 0, c.width, c.height);
  x.drawImage(st.base === 'color' ? st.baseColor : st.baseMono, 0, 0);
  const ox = lx(bb[0], z), oy = ly(bb[3], z), P = (lat, lng) => [lx(lng, z) - ox, ly(lat, z) - oy];
  const mpp = 156543.03392 * Math.cos((bb[1] + bb[3]) / 2 * Math.PI / 180) / 2 ** z;
  if (st.lluvia && d.pluvios.length) {
    const K = 4, w = Math.ceil(c.width / K), h = Math.ceil(c.height / K);
    const pts = d.pluvios.map(p => { const [a, b] = P(p.lat, p.lng); return { x: a / K, y: b / K, r: p.radio / mpp / K, mm: p.mm }; });
    const off = document.createElement('canvas'); off.width = w; off.height = h;
    const oc = off.getContext('2d'), im = oc.createImageData(w, h), q = im.data;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let ws = 0, vs = 0, wm = 0;
      for (const p of pts) {
        const dx = i - p.x, dy = j - p.y; if (Math.abs(dx) > p.r || Math.abs(dy) > p.r) continue;
        const dd = Math.sqrt(dx * dx + dy * dy); if (dd >= p.r) continue;
        const t = 1 - dd / p.r, k = t * t * (3 - 2 * t); ws += k; vs += k * p.mm; if (k > wm) wm = k;
      }
      if (!ws) continue;
      const v = vs / ws; if (v < .1) continue;
      const col = d.rgb(v), n = (j * w + i) * 4;
      q[n] = col[0]; q[n + 1] = col[1]; q[n + 2] = col[2]; q[n + 3] = Math.round(Math.min(1, wm * 1.7) * (120 + 105 * d.t(v)));
    }
    oc.putImageData(im, 0, 0);
    x.save(); x.imageSmoothingEnabled = true;
    if ('filter' in x) x.filter = `blur(${Math.max(4, c.width / 220)}px)`;
    x.drawImage(off, 0, 0, c.width, c.height); x.restore();
  }
  x.save();
  x.strokeStyle = 'rgba(255,255,255,.5)'; x.lineWidth = Math.max(1, c.width / 1100); x.lineJoin = 'round';
  d.lotes.forEach(l => { x.beginPath(); l.ring.forEach(([lng, lat], i) => { const [a, b] = P(lat, lng); i ? x.lineTo(a, b) : x.moveTo(a, b); }); x.closePath(); x.stroke(); });
  x.fillStyle = 'rgba(255,255,255,.55)'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `400 ${Math.max(9, Math.round(c.width / 140))}px Outfit, system-ui, sans-serif`;
  d.lotes.forEach(l => { if (l.num && l.centro) { const [a, b] = P(l.centro[0], l.centro[1]); x.fillText(l.num, a, b); } });
  x.restore();
  if (st.textura) st.textura.needsUpdate = true;
}

/* ---------- relieve ---------- */
function altura(st, u, v) {
  const A = st.alt, fx = Math.max(0, Math.min(A.w - 1.001, u * (A.w - 1))), fy = Math.max(0, Math.min(A.h - 1.001, v * (A.h - 1)));
  const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, g = (ii, jj) => A.a[jj * A.w + ii];
  return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
}
const yMundo = (st, h) => (h - st.alt.hmin) * st.exag * W / st.anchoM;
function relieve(st) {
  const THREE = window.THREE, pos = st.geo.attributes.position, D = st.D;
  for (let k = 0; k < pos.count; k++) {
    const u = (pos.getX(k) + W / 2) / W, v = (pos.getZ(k) + D / 2) / D;
    pos.setY(k, yMundo(st, altura(st, u, v)));
  }
  pos.needsUpdate = true; st.geo.computeVertexNormals(); st.geo.computeBoundingSphere();
  // costados del bloque
  const sx = st.seg[0] + 1, sy = st.seg[1] + 1, base = -3, idx = (i, j) => j * sx + i;
  const bordes = [[], [], [], []];
  for (let i = 0; i < sx; i++) { bordes[0].push(idx(i, 0)); bordes[2].push(idx(sx - 1 - i, sy - 1)); }
  for (let j = 0; j < sy; j++) { bordes[1].push(idx(sx - 1, j)); bordes[3].push(idx(0, sy - 1 - j)); }
  const v = [];
  bordes.forEach(b => { for (let n = 0; n < b.length - 1; n++) {
    const p = [b[n], b[n + 1]].map(k => [pos.getX(k), pos.getY(k), pos.getZ(k)]);
    const [a, c] = p;
    v.push(...a, ...c, c[0], base, c[2], ...a, c[0], base, c[2], a[0], base, a[2]);
  } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
  if (st.lados.geometry) st.lados.geometry.dispose();
  st.lados.geometry = g;
  st.piso.position.y = base - .02;
  marcas(st);
}
function etiqueta(txt) {
  const THREE = window.THREE, c = document.createElement('canvas'); c.width = 256; c.height = 72;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(10,14,20,.82)';
  x.font = '500 34px Outfit, system-ui, sans-serif'; const tw = x.measureText(txt).width + 34;
  x.beginPath(); x.roundRect ? x.roundRect((256 - tw) / 2, 10, tw, 50, 25) : x.rect((256 - tw) / 2, 10, tw, 50); x.fill();
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 128, 36);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(7.2, 2.03, 1); s.renderOrder = 10; return s;
}
function marcas(st) {
  const THREE = window.THREE, d = st.datos, bb = d.bbox, z = st.zd;
  st.grupo.children.slice().forEach(o => { st.grupo.remove(o); o.traverse(n => { if (n.geometry) n.geometry.dispose(); if (n.material) { if (n.material.map) n.material.map.dispose(); n.material.dispose(); } }); });
  const ancho = lx(bb[2], z) - lx(bb[0], z), alto = ly(bb[1], z) - ly(bb[3], z);
  d.pluvios.forEach(p => {
    const u = (lx(p.lng, z) - lx(bb[0], z)) / ancho, v = (ly(p.lat, z) - ly(bb[3], z)) / alto;
    if (u < 0 || u > 1 || v < 0 || v > 1) return;
    const y = yMundo(st, altura(st, u, v)), x = u * W - W / 2, zz = v * st.D - st.D / 2;
    const g = new THREE.Group();
    const palo = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, 4, 8), new THREE.MeshBasicMaterial({ color: 0xe3f0fb }));
    palo.position.set(x, y + 2, zz);
    const bola = new THREE.Mesh(new THREE.SphereGeometry(.5, 20, 14), new THREE.MeshStandardMaterial({ color: 0x4cb4ff, emissive: 0x123a63, roughness: .4 }));
    bola.position.set(x, y + 4.2, zz); bola.castShadow = true;
    const e = etiqueta(`${p.mmTxt} mm`); e.position.set(x, y + 6.4, zz);
    g.add(palo, bola, e); st.grupo.add(g);
  });
}

/* ---------- escena ---------- */
function construir(st) {
  const THREE = window.THREE;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  r.outputEncoding = THREE.sRGBEncoding; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.domElement.className = 'v3d-canvas';
  st.cont.appendChild(r.domElement);
  const esc = new THREE.Scene(), D = st.D = W * st.alt.h / st.alt.w;
  const cam = new THREE.PerspectiveCamera(32, 1, .5, 3000);
  const ctl = new THREE.OrbitControls(cam, r.domElement);
  ctl.enableDamping = true; ctl.dampingFactor = .08; ctl.maxPolarAngle = 1.4; ctl.minDistance = 25; ctl.maxDistance = 420;
  esc.add(new THREE.HemisphereLight(0xe8f1fb, 0x20262e, .62));
  const sol = new THREE.DirectionalLight(0xffffff, 1.15);
  sol.position.set(-70, 55, -40); sol.castShadow = true;
  const sc = sol.shadow.camera; sc.left = sc.bottom = -110; sc.right = sc.top = 110; sc.near = 1; sc.far = 400;
  sol.shadow.mapSize.set(2048, 2048); sol.shadow.bias = -.0006; sol.shadow.radius = 4;
  esc.add(sol);
  // terreno
  const sx = Math.min(st.alt.w - 1, 280), sy = Math.max(2, Math.round(sx * D / W));
  st.seg = [sx, sy];
  st.geo = new THREE.PlaneGeometry(W, D, sx, sy); st.geo.rotateX(-Math.PI / 2);
  st.tex = document.createElement('canvas'); st.tex.width = st.baseMono.width; st.tex.height = st.baseMono.height;
  pintar(st);
  st.textura = new THREE.CanvasTexture(st.tex); st.textura.encoding = THREE.sRGBEncoding;
  st.textura.anisotropy = r.capabilities.getMaxAnisotropy();
  const suelo = new THREE.Mesh(st.geo, new THREE.MeshStandardMaterial({ map: st.textura, roughness: .94, metalness: 0 }));
  suelo.castShadow = suelo.receiveShadow = true; esc.add(suelo);
  st.lados = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: 0x2b333d, roughness: 1, side: THREE.DoubleSide }));
  st.lados.castShadow = true; esc.add(st.lados);
  st.piso = new THREE.Mesh(new THREE.PlaneGeometry(W * 4, D * 4 + W * 2), new THREE.ShadowMaterial({ opacity: .32 }));
  st.piso.rotation.x = -Math.PI / 2; st.piso.receiveShadow = true; esc.add(st.piso);
  st.grupo = new THREE.Group(); esc.add(st.grupo);
  relieve(st);
  Object.assign(st, { r, esc, cam, ctl, sol });
  vistaInicial();
  const medir = () => { const w = st.cont.clientWidth, h = st.cont.clientHeight; if (!w || !h) return; r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  st.ro = new ResizeObserver(medir); st.ro.observe(st.cont); medir();
  const bucle = () => { if (E !== st) return; st.raf = requestAnimationFrame(bucle); ctl.update(); r.render(esc, cam); };
  bucle();
}
function vistaInicial() {
  const st = E; if (!st || !st.cam) return;
  const d = Math.max(W, st.D);
  st.cam.position.set(d * .78, d * .62, d * .98);
  st.ctl.target.set(0, 0, 0); st.ctl.update();
}

/* ---------- API ---------- */
async function abrir(cont, datos, op = {}) {
  cerrar();
  const st = E = { cont, datos, exag: op.exag || 25, base: op.base || 'mono', lluvia: op.lluvia !== false, aviso: op.aviso || (() => {}) };
  const bb = datos.bbox;
  st.aviso('Descargando el relieve…');
  st.zd = zoomPara(bb, 640, 13);
  const dem = await mosaico(bb, st.zd, DEM, (a, b) => { if (E === st) st.aviso(`Descargando el relieve · ${a} de ${b}`); });
  if (E !== st) return null;
  const c = dem.c, w = c.width, h = c.height, alt = new Float32Array(w * h);
  let px = null; try { px = c.getContext('2d').getImageData(0, 0, w, h).data; } catch (e) { px = null; }
  let hmin = Infinity, hmax = -Infinity, n = 0;
  for (let i = 0; i < w * h; i++) {
    if (!px || px[i * 4 + 3] < 250) { alt[i] = NaN; continue; }
    const v = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
    if (v > -500 && v < 9000) { alt[i] = v; n++; if (v < hmin) hmin = v; if (v > hmax) hmax = v; } else alt[i] = NaN;
  }
  if (!n) { hmin = hmax = 0; }
  for (let i = 0; i < alt.length; i++) if (!(alt[i] > -500)) alt[i] = hmin;
  st.sinRelieve = !n;
  st.alt = { a: alt, w, h, hmin, hmax };
  st.anchoM = w * 156543.03392 * Math.cos((bb[1] + bb[3]) / 2 * Math.PI / 180) / 2 ** st.zd;
  st.aviso('Descargando la imagen satelital…');
  st.zt = zoomPara(bb, 2048, 17);
  const sat = await mosaico(bb, st.zt, SAT, (a, b) => { if (E === st) st.aviso(`Descargando la imagen satelital · ${a} de ${b}`); });
  if (E !== st) return null;
  st.sat = sat.c; bases(st);
  if (!window.THREE || !window.THREE.OrbitControls) throw new Error('No se pudo cargar el motor 3D');
  construir(st);
  st.aviso(null);
  return info();
}
function info() {
  const st = E; if (!st || !st.alt) return null;
  return { desnivel: st.alt.hmax - st.alt.hmin, hmin: st.alt.hmin, hmax: st.alt.hmax, sinRelieve: st.sinRelieve, sinFoto: !!st.sinFoto, exag: st.exag };
}
function cerrar() {
  const st = E; E = null; if (!st) return;
  cancelAnimationFrame(st.raf); if (st.ro) st.ro.disconnect();
  if (st.esc) st.esc.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  if (st.ctl) st.ctl.dispose();
  if (st.r) { st.r.dispose(); st.r.domElement.remove(); }
}
window.Vista3D = {
  abrir, cerrar, info, vistaInicial,
  exageracion(v) { if (E && E.geo) { E.exag = v; relieve(E); } return info(); },
  textura(base, lluvia) { if (E && E.tex) { E.base = base; E.lluvia = lluvia; pintar(E); } },
  actualizar(datos) { if (E && E.tex) { E.datos = { ...datos, bbox: E.datos.bbox }; pintar(E); marcas(E); } },
  abierta: () => !!E
};
})();
