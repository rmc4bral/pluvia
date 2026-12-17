/* Pluvia v1.23 · Registro de lluvias por pluviómetro
   Mapa satelital (Leaflet + Esri), áreas de influencia por polígonos de Thiessen recortados por lote (Turf),
   clima Open-Meteo cada 20 min, importación KML/KMZ, guardado en api.php con respaldo local. */
(() => {
'use strict';
const VERSION = '1.76';

/* ================= utilidades ================= */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const hoy = () => ymd(new Date());
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const M3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const D3 = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const nf1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const fmm = v => nf1.format(Math.round((v || 0) * 10) / 10);
const fha = v => nf0.format(v || 0);
const txDia = s => { const d = parse(s); return `${D3[d.getDay()]} ${d.getDate()} ${M3[d.getMonth()]}`; };
const txFecha = s => { const d = parse(s); return `${d.getDate()} ${M3[d.getMonth()]} ${d.getFullYear()}`; };
const diasEntre = (a, b) => Math.round((parse(b) - parse(a)) / 864e5) + 1;
const menosAnio = s => { const d = parse(s); const x = new Date(d.getFullYear() - 1, d.getMonth(), d.getDate()); if (x.getMonth() !== d.getMonth()) x.setDate(0); return ymd(x); };
const distM = (a, b) => { const R = 6371000, r = Math.PI / 180; const dl = (b[1] - a[1]) * r, dg = (b[0] - a[0]) * r; const h = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dg / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* nada */ } }
};
const seguro = f => { try { return f(); } catch (e) { return null; } };
const fc = (...a) => turf.featureCollection(a);
const esAdmin = () => !servidor || SES.rol === 'admin';
const movil = () => window.matchMedia('(max-width:760px)').matches;

/* ================= estado ================= */
const LS_DATOS = 'pluvia.datos.v1', LS_UI = 'pluvia.ui.v1', LS_PEND = 'pluvia.pendiente', LS_OFF = 'pluvia.offlineHasta', LS_USR = 'pluvia.usuario';
let DB = vacio();
const S = {
  campoId: null, sel: null, edit: false, tool: null, dibujo: [],
  periodo: { tipo: 'mes', ancla: hoy(), desde: null, hasta: null },
  serie: 'campo', cmp: 'prev', gFoco: null, capa: 'radio', base: 'mono', sat: 'none', ver: { lotes: true, nombres: true, kml: true }, climaFuente: 'gps', geo: null,
  fFecha: hoy(), fMM: '', fObs: ''
};
let geoVer = 0, regVer = 0;

function vacio() { return { version: 1, rev: 0, config: { radio: 3000 }, campos: [], pluvios: [], registros: [], borrados: [] }; }
const limpiarNombre = n => String(n || '').replace(/\.(kml|kmz)$/i, '').replace(/\s+/g, ' ').trim() || 'Campo';
const radioOk = v => (isFinite(v) && v >= 200 && v <= 30000) ? Math.round(+v) : null;
function norm(j) {
  const d = vacio();
  if (!j || typeof j !== 'object') return d;
  const arr = v => Array.isArray(v) ? v : [];
  const anillo = r => arr(r).map(p => [+p[0], +p[1]]).filter(p => isFinite(p[0]) && isFinite(p[1]));
  d.rev = +j.rev || 0;
  d.config = { radio: radioOk(+(j.config && j.config.radio)) || 3000 };
  d.campos = arr(j.campos).filter(c => c && c.id).map(c => ({
    id: String(c.id), nombre: limpiarNombre(c.nombre), demo: !!c.demo,
    perimetro: arr(c.perimetro).map(anillo).filter(r => r.length >= 4),
    lineas: arr(c.lineas).map(anillo).filter(r => r.length >= 2),
    lotes: arr(c.lotes).map(l => ({ id: String(l && l.id || uid()), nombre: String(l && l.nombre || ''), ring: anillo(l && l.ring) })).filter(l => l.ring.length >= 4)
  }));
  d.pluvios = arr(j.pluvios).filter(p => p && p.id && isFinite(p.lat) && isFinite(p.lng)).map(p => {
    const a = anillo(p.area);
    return { id: String(p.id), campoId: String(p.campoId), nombre: String(p.nombre || 'Pluviómetro'), lat: +p.lat, lng: +p.lng, area: a.length >= 4 ? a : null, radio: radioOk(+p.radio) };
  });
  d.registros = arr(j.registros).filter(r => r && r.id && r.pluvioId && /^\d{4}-\d{2}-\d{2}$/.test(r.fecha) && isFinite(r.mm))
    .map(r => ({ id: String(r.id), pluvioId: String(r.pluvioId), fecha: r.fecha, mm: +r.mm, obs: String(r.obs || ''), ts: +r.ts || 0 }));
  d.borrados = arr(j.borrados).map(String).slice(-6000);
  return d;
}

/* ================= guardado (servidor + copia local) ================= */
let servidor = false, tGuardar = null, guardando = false, pendiente = false;
const hdr = () => ({ 'Content-Type': 'application/json', 'X-Pluvia': '1' });
const api = (accion, cuerpo) => fetch('api.php?accion=' + accion, { method: cuerpo ? 'POST' : 'GET', headers: hdr(), body: cuerpo ? JSON.stringify(cuerpo) : undefined, cache: 'no-store', credentials: 'same-origin' });
let USUARIO = null, SES = {};
function setSync(clase, txt) { const s = $('#sync'); s.className = 'sync ' + clase; s.lastElementChild.textContent = txt; s.title = txt; }

async function sesion() {
  try {
    const r = await fetch('api.php?accion=sesion', { cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return null;
    return await r.json();
  } catch (e) { return 'offline'; }
}
async function cargar() {
  if (location.protocol.startsWith('http') && !enGithub()) {
    const se = await sesion();
    if (se === 'offline') {
      // sin conexión: solo con una sesión recordada en este equipo
      if (+ls.get(LS_OFF) > Date.now()) { servidor = true; USUARIO = ls.get(LS_USR); }
      else await pantallaLogin({ sinConexion: true });
    } else if (se) {
      servidor = true;
      if (!se.logueado) await pantallaLogin(se); else { USUARIO = se.usuario; SES = { rol: se.rol, recordar: se.recordar }; ruta('dashboard'); }
      try {
        const r = await api('leer');
        if (r.status === 401) { await pantallaLogin({ vencida: true }); const r2 = await api('leer'); if (r2.ok) { const j = await r2.json(); if (!j.vacio) DB = norm(j); } }
        else if (r.ok) { const j = await r.json(); if (!j.vacio) DB = norm(j); }
      } catch (e) { /* se usa la copia de este equipo */ }
    }
  }
  const local = seguro(() => norm(JSON.parse(ls.get(LS_DATOS) || 'null')));
  const sinSubir = ls.get(LS_PEND) === '1';
  if (!servidor) { if (local && local.campos.length) DB = local; }
  else if (!DB.rev && !DB.campos.length && local && local.campos.length && USUARIO && +ls.get(LS_OFF) > Date.now()) { DB = local; }
  else if (local && sinSubir && local.campos.length) {
    // cambios hechos en este equipo que no llegaron al servidor (cierre o sin señal en el campo)
    if (local.rev === DB.rev) DB = local; else { const rev = DB.rev; DB = fusionar(DB, local); DB.rev = rev; }
    guardar();
  }
  else if (!DB.campos.length && local && local.campos.some(c => !c.demo)) { DB = local; DB.rev = 0; guardar(); }
  if (!DB.campos.length) DB = demo();
  setSync(servidor ? 'ok' : 'loc', servidor ? 'Sincronizado' : 'Guardado en este equipo');
  document.body.classList.remove('bloq');
}

/* ================= rutas: / es la página de inicio, /login y /dashboard son la app =================
   Solo en pluvia.acopia.app (o un servidor de prueba en la raíz); en otras copias no se toca la dirección. */
const conRutas = () => location.protocol.startsWith('http') && /^\/(login|dashboard|index\.html)?$/.test(location.pathname);
function ruta(r) { if (conRutas() && location.pathname !== '/' + r) seguro(() => history.replaceState(null, '', '/' + r + location.search + location.hash)); }

/* ================= inicio de sesión · rodma.dev ================= */
function pantallaLogin(op = {}) {
  return new Promise(resolve => {
    ruta('login');
    document.body.classList.add('bloq');
    let el = $('#login'); if (!el) { el = document.createElement('div'); el.id = 'login'; el.className = 'login'; document.body.appendChild(el); }
    const inicial = !!op.sinUsuarios;
    const aviso = op.sinConexion ? 'No hay conexión con el servidor. Conectate a internet para ingresar.' : op.vencida ? 'Tu sesión venció. Ingresá de nuevo para seguir.' : '';
    el.innerHTML = `
    <div class="lg-fondo" aria-hidden="true"></div>
    <main class="lg-col">
      <div class="lg-marca"><svg><use href="#i-logo"/></svg><div><b>Pluvia</b><span>Registro de lluvias</span></div></div>
      <form class="lg-form glass" id="lgForm" novalidate autocomplete="on">
        <h1>${inicial ? 'Configuración inicial' : 'Ingresá a tu cuenta'}</h1>
        <p class="lg-sub">${inicial ? 'Creá el usuario administrador con el código de activación de un solo uso.' : 'Acceso exclusivo para usuarios autorizados.'}</p>
        ${aviso ? `<p class="lg-aviso">${esc(aviso)}</p>` : ''}
        ${inicial ? `<div class="fld"><label class="eti" for="lgCod">Código de activación</label><input id="lgCod" class="in" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" maxlength="23"></div>` : ''}
        <div class="fld"><label class="eti" for="lgUsr">Usuario</label><input id="lgUsr" class="in" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="32" value="${inicial ? 'rmaldonado' : esc(ls.get(LS_USR) || '')}"></div>
        <div class="fld"><label class="eti" for="lgPass">Contraseña</label><div class="lg-pass"><input id="lgPass" class="in" type="password" autocomplete="${inicial ? 'new-password' : 'current-password'}" maxlength="128"><button type="button" class="ico" id="lgVer" aria-label="Mostrar contraseña" aria-pressed="false"><svg><use href="#i-ojo"/></svg></button></div></div>
        ${inicial ? `<div class="fld"><label class="eti" for="lgPass2">Repetir contraseña</label><input id="lgPass2" class="in" type="password" autocomplete="new-password" maxlength="128"></div>` : ''}
        <button type="button" class="lg-sw" id="lgRec" role="switch" aria-checked="true"><i></i><span>Mantener la sesión iniciada en este equipo</span></button>
        <p class="lg-err" id="lgErr" role="alert"></p>
        <button class="btn-p lg-btn" type="submit" id="lgBtn">${inicial ? 'Crear usuario e ingresar' : 'Ingresar'}</button>
        <p class="lg-cookie">Usamos una única cookie necesaria para mantener tu sesión. No usamos cookies de seguimiento.</p>
      </form>
      <p class="lg-pie">${conRutas() ? '<a href="/">Volver al inicio</a> · ' : ''}rodma.dev · Pluvia v${VERSION}</p>
    </main>`;
    el.hidden = false;
    const err = t => { $('#lgErr').textContent = t || ''; };
    const foco = $(inicial ? '#lgCod' : ($('#lgUsr').value ? '#lgPass' : '#lgUsr')); setTimeout(() => foco && foco.focus(), 50);
    $('#lgVer').onclick = () => { const i = $('#lgPass'), v = i.type === 'password'; i.type = v ? 'text' : 'password'; $('#lgVer').setAttribute('aria-pressed', String(v)); $('#lgVer').setAttribute('aria-label', v ? 'Ocultar contraseña' : 'Mostrar contraseña'); $('#lgVer use').setAttribute('href', v ? '#i-ojo-no' : '#i-ojo'); };
    $('#lgRec').onclick = () => { const b = $('#lgRec'); b.setAttribute('aria-checked', String(b.getAttribute('aria-checked') !== 'true')); };
    el.querySelectorAll('input').forEach(i => i.addEventListener('input', () => err('')));
    $('#lgForm').onsubmit = async e => {
      e.preventDefault();
      if (op.sinConexion) { location.reload(); return; }
      const usuario = $('#lgUsr').value.trim().toLowerCase(), clave = $('#lgPass').value, recordar = $('#lgRec').getAttribute('aria-checked') === 'true';
      if (!usuario) { err('Ingresá tu usuario'); $('#lgUsr').focus(); return; }
      if (!clave) { err('Ingresá tu contraseña'); $('#lgPass').focus(); return; }
      const cuerpo = { usuario, clave, recordar };
      if (inicial) {
        cuerpo.codigo = $('#lgCod').value.trim().toUpperCase();
        if (!cuerpo.codigo) { err('Ingresá el código de activación'); $('#lgCod').focus(); return; }
        if (clave.length < 8) { err('La contraseña debe tener al menos 8 caracteres'); return; }
        if (clave !== $('#lgPass2').value) { err('Las contraseñas no coinciden'); $('#lgPass2').focus(); return; }
      }
      const b = $('#lgBtn'); b.disabled = true; b.textContent = 'Verificando…';
      try {
        const r = await api(inicial ? 'inicial' : 'login', cuerpo);
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          USUARIO = j.usuario; SES = { rol: j.rol, recordar: j.recordar }; ls.set(LS_USR, j.usuario);
          if (recordar) ls.set(LS_OFF, String(Date.now() + 30 * 864e5)); else ls.del(LS_OFF);
          el.hidden = true; el.innerHTML = ''; ruta('dashboard'); resolve(); return;
        }
        if (r.status === 429 || j.espera) err(`Demasiados intentos. Probá de nuevo en ${Math.max(1, Math.ceil((j.espera || 900) / 60))} min.`);
        else if (j.error === 'codigo') err('El código de activación no es correcto');
        else if (j.error === 'credenciales') err('Usuario o contraseña incorrectos');
        else err(j.error || 'No se pudo ingresar. Probá de nuevo.');
      } catch (x) { err('No hay conexión con el servidor'); }
      b.disabled = false; b.textContent = inicial ? 'Crear usuario e ingresar' : 'Ingresar';
    };
    if (op.sinConexion) { $('#lgBtn').textContent = 'Reintentar'; el.querySelectorAll('.fld,.lg-sw').forEach(x => { x.hidden = true; }); }
  });
}
async function cerrarSesion() {
  if (!await confirmar('Cerrar sesión', 'Se cierra la sesión y se borra la copia de los datos de este equipo. Todo queda guardado en el servidor.', 'Cerrar sesión', false)) return;
  if (servidor && tGuardarActivo()) { clearTimeout(tGuardar); tGuardarFin = 0; await subir(0); }
  try { await api('salir', {}); } catch (e) { /* igual se limpia */ }
  [LS_DATOS, LS_PEND, LS_OFF].forEach(k => ls.del(k));
  location.replace(conRutas() ? '/login' : location.pathname);
}
const iniciales = u => { const p = String(u || '?').split(/[._-]+/).filter(Boolean); return (p.length > 1 ? p[0][0] + p[1][0] : String(u || '?').slice(0, 2)).toUpperCase(); };
function botonAjustes() { const b = $('#ajBtn'); if (b) b.hidden = servidor || !esAdmin(); }
function botonUsuario() {
  botonAjustes();
  if (!servidor || !USUARIO || $('#usrBtn')) return;
  const b = document.createElement('button');
  b.id = 'usrBtn'; b.className = 'usr'; b.dataset.act = 'usuario'; b.setAttribute('aria-label', 'Tu usuario');
  b.innerHTML = `<span class="usr-av">${esc(iniciales(USUARIO))}</span><span class="usr-n">${esc(USUARIO)}</span><svg class="chd"><use href="#i-chd"/></svg>`;
  $('.top-der').appendChild(b);
}
/* mi perfil: datos personales, usuario y contraseña */
async function panelPerfil() {
  let d;
  try { const r = await api('perfil'); d = await r.json(); if (!r.ok) throw new Error(d.error); }
  catch (e) { toast(e.message || 'No se pudo leer tu perfil', 'err'); return; }
  const m = $('#modal'), box = m.firstElementChild;
  const campo = (id, eti, val, extra = '') => `<div class="fld"><label class="eti" for="${id}">${eti}</label><input id="${id}" class="in" value="${esc(val || '')}" ${extra}></div>`;
  const nom = ((d.nombre || '') + ' ' + (d.apellido || '')).trim();
  box.innerHTML = `<form id="pfForm" class="usr-pan pf-pan" novalidate>
    <div class="pf-cab"><span class="usr-av">${esc(iniciales(nom || d.usuario))}</span><div><span class="eti">Mi perfil</span><b>${esc(nom || d.usuario)}</b><small>${d.rol === 'admin' ? 'Administrador' : 'Operario'}${d.creado ? ' · desde ' + esc(txFecha(String(d.creado).slice(0, 10))) : ''}</small></div><button type="button" class="ico" data-act="ucerrar" aria-label="Cerrar"><svg><use href="#i-x"/></svg></button></div>
    <section><span class="eti">Datos personales</span><div class="pf-grid">${campo('pfNom', 'Nombre', d.nombre, 'maxlength="60" autocomplete="given-name"')}${campo('pfApe', 'Apellido', d.apellido, 'maxlength="60" autocomplete="family-name"')}${campo('pfMail', 'Email', d.email, 'type="email" maxlength="120" autocomplete="email" inputmode="email" placeholder="nombre@ejemplo.com"')}${campo('pfTel', 'Teléfono', d.telefono, 'type="tel" maxlength="30" autocomplete="tel" inputmode="tel" placeholder="+54 9 11 1234 5678"')}</div></section>
    <section><span class="eti">Cuenta</span><div class="pf-grid">${campo('pfUsr', 'Usuario', d.usuario, 'maxlength="32" autocomplete="username" autocapitalize="none" spellcheck="false"')}<div class="fld"><span class="eti">Rol</span><span class="pf-rol">${d.rol === 'admin' ? 'Administrador' : 'Operario'}</span></div></div></section>
    <section><span class="eti">Contraseña <small>· completá solo para cambiarla o para cambiar el usuario</small></span><div class="pf-grid tres">${campo('pfAct', 'Actual', '', 'type="password" maxlength="128" autocomplete="current-password"')}${campo('pfNue', 'Nueva', '', 'type="password" maxlength="128" autocomplete="new-password" placeholder="mín. 8 caracteres"')}${campo('pfRep', 'Repetir la nueva', '', 'type="password" maxlength="128" autocomplete="new-password"')}</div></section>
    <div class="pf-pie"><p class="lg-err" id="pfErr" role="alert"></p><button type="button" class="btn-s" data-act="ucerrar">Cancelar</button><button class="btn-p" type="submit"><svg><use href="#i-check"/></svg>Guardar</button></div>
  </form>`;
  m.hidden = false; m.onclick = e => { if (e.target === m) m.hidden = true; };
  $('#pfForm').onsubmit = async e => {
    e.preventDefault();
    const err = t => { $('#pfErr').textContent = t; };
    const v = id => $('#' + id).value.trim();
    const usuario = v('pfUsr').toLowerCase(), actual = $('#pfAct').value, nueva = $('#pfNue').value, rep = $('#pfRep').value;
    if (v('pfMail') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('pfMail'))) return err('El email no es válido');
    if (!/^[a-z0-9._-]{3,32}$/.test(usuario)) return err('El usuario debe tener de 3 a 32 letras minúsculas, números, puntos o guiones');
    if (nueva || rep) { if (nueva.length < 8) return err('La contraseña nueva debe tener al menos 8 caracteres'); if (nueva !== rep) return err('Las contraseñas nuevas no coinciden'); if (!actual) return err('Escribí tu contraseña actual para cambiarla'); }
    if (usuario !== d.usuario && !actual) return err('Para cambiar el usuario, escribí tu contraseña actual');
    err(''); const btn = e.submitter || $('#pfForm .btn-p'); btn.disabled = true;
    try {
      if (nueva) {
        const r = await api('cambiarClave', { actual, nueva }); const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) { btn.disabled = false; return err(r.status === 429 ? 'Demasiados intentos. Probá en 15 min.' : (j.error || 'No se pudo cambiar la contraseña')); }
      }
      const r = await api('guardarPerfil', { nombre: v('pfNom'), apellido: v('pfApe'), email: v('pfMail'), telefono: v('pfTel'), usuario, clave: nueva || actual });
      const j = await r.json().catch(() => ({}));
      btn.disabled = false;
      if (!r.ok || !j.ok) return err(r.status === 429 ? 'Demasiados intentos. Probá en 15 min.' : (j.error || 'No se pudieron guardar los cambios'));
      if (j.usuario !== USUARIO) { USUARIO = j.usuario; ls.set(LS_USR, j.usuario); const ub = $('#usrBtn'); if (ub) ub.remove(); botonUsuario(); }
      m.hidden = true;
      toast(nueva ? 'Perfil y contraseña actualizados' : 'Perfil actualizado', 'ok');
    } catch (x) { btn.disabled = false; err('No hay conexión con el servidor'); }
  };
}
/* panel de ajustes del administrador: campos, datos y configuración compartida */
function panelAjustes() {
  const m = $('#modal'), box = m.firstElementChild;
  const fila = (act, tit, sub, ico, txt) => `<div class="aj-fila"><div><b>${tit}</b><small>${sub}</small></div><button class="btn-s" data-act="${act}"><svg><use href="#i-${ico}"/></svg>${txt}</button></div>`;
  const campos = DB.campos.map(c => `<li><svg><use href="#i-pin"/></svg><div><b>${esc(c.nombre)}</b><small class="num">${fha(haLotes(c))} ha · ${c.lotes.length} lote${c.lotes.length === 1 ? '' : 's'} · ${pluvs(c).length} pluviómetro${pluvs(c).length === 1 ? '' : 's'}</small></div></li>`).join('');
  box.innerHTML = `<div class="usr-pan aj-pan"><div class="usr-pan-cab"><h3>Ajustes</h3><button class="ico" data-act="ucerrar" aria-label="Cerrar"><svg><use href="#i-x"/></svg></button></div>
    <section><span class="eti">Campos</span>${campos ? `<ul class="aj-campos">${campos}</ul>` : '<p class="vacio">Todavía no hay campos cargados.</p>'}${fila('importar', 'Importar KML o KMZ', 'agrega un campo con sus lotes y pluviómetros', 'upload', 'Importar')}</section>
    <section><span class="eti">Mapa</span><div class="aj-fila col"><div><b>Radio general de los pluviómetros</b><small>área que cubre cada pluviómetro en el mapa de lluvia; se aplica a todos los usuarios</small></div><div class="chips">${[1000, 2000, 3000, 5000, 8000, 12000].map(r => `<button type="button" data-act="radiodef" data-v="${r}" class="${DB.config.radio === r ? 'on' : ''}">${fkm(r)}</button>`).join('')}</div></div></section>
    <section><span class="eti">Datos</span>${fila('csv', 'Exportar registros', 'todas las lluvias en CSV, para Excel o Google Sheets', 'download', 'CSV')}${fila('json', 'Copia de seguridad', 'campos, pluviómetros y registros en un archivo JSON', 'download', 'Descargar')}${fila('importar', 'Restaurar una copia', 'elegí un archivo JSON de copia de seguridad', 'upload', 'Restaurar')}</section>
  </div>`;
  m.hidden = false; m.onclick = e => { if (e.target === m) m.hidden = true; };
}
async function panelUsuarios() {
  const m = $('#modal'), box = m.firstElementChild;
  let lista = [];
  try { const r = await api('usuarios'); const j = await r.json(); if (!r.ok) throw new Error(j.error); lista = j.usuarios || []; }
  catch (e) { toast(e.message || 'No se pudo leer la lista de usuarios', 'err'); return; }
  box.innerHTML = `<div class="usr-pan"><div class="usr-pan-cab"><h3>Usuarios</h3><button class="ico" data-act="ucerrar" aria-label="Cerrar"><svg><use href="#i-x"/></svg></button></div>
    <ul class="usr-lista">${lista.map(x => `<li><span class="usr-av">${esc(iniciales(x.usuario))}</span><div><b>${esc(x.usuario)}</b><small>${x.rol === 'admin' ? 'Administrador' : 'Operario'}${x.creado ? ' · desde ' + esc(txFecha(String(x.creado).slice(0, 10))) : ''}${x.usuario === USUARIO ? ' · vos' : ''}</small></div>${x.usuario === USUARIO ? '' : `<button class="ico sm" data-act="uborrar" data-v="${esc(x.usuario)}" aria-label="Quitar ${esc(x.usuario)}"><svg><use href="#i-trash"/></svg></button>`}</li>`).join('')}</ul>
    <form id="uForm" class="usr-form" novalidate><span class="eti">Agregar usuario</span>
      <div class="fld"><label class="eti" for="uNom">Usuario</label><input id="uNom" class="in" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="32" placeholder="operario1"></div>
      <div class="fld"><label class="eti" for="uPass">Contraseña inicial</label><input id="uPass" class="in" type="password" autocomplete="new-password" maxlength="128" placeholder="al menos 8 caracteres"></div>
      <div class="fld"><span class="eti">Rol</span><div class="chips"><button type="button" data-act="urol" data-v="operario" class="on">Operario</button><button type="button" data-act="urol" data-v="admin">Administrador</button></div></div>
      <p class="lg-err" id="uErr" role="alert"></p>
      <button class="btn-p" type="submit"><svg><use href="#i-plus"/></svg>Agregar usuario</button>
    </form></div>`;
  m.hidden = false; m.onclick = e => { if (e.target === m) m.hidden = true; };
  $('#uForm').onsubmit = async e => {
    e.preventDefault();
    const usuario = $('#uNom').value.trim().toLowerCase(), clave = $('#uPass').value, rol = $('#uForm .chips .on').dataset.v;
    const err = t => { $('#uErr').textContent = t; };
    if (!/^[a-z0-9._-]{3,32}$/.test(usuario)) { err('Usá de 3 a 32 letras minúsculas, números, puntos o guiones'); $('#uNom').focus(); return; }
    if (clave.length < 8) { err('La contraseña debe tener al menos 8 caracteres'); $('#uPass').focus(); return; }
    const r = await api('crearUsuario', { usuario, clave, rol }); const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) { err(j.error || 'No se pudo agregar el usuario'); return; }
    toast(`Usuario ${usuario} agregado`, 'ok'); panelUsuarios();
  };
}
async function cambiarClave() {
  const actual = await pedirTexto('Cambiar contraseña', 'Contraseña actual', '', 'password'); if (actual === null) return;
  const nueva = await pedirTexto('Cambiar contraseña', 'Contraseña nueva', '', 'password', 'Al menos 8 caracteres. Conviene que no se parezca al usuario.'); if (nueva === null) return;
  if (nueva.length < 8) { toast('La contraseña nueva debe tener al menos 8 caracteres', 'err'); return; }
  const rep = await pedirTexto('Cambiar contraseña', 'Repetir la contraseña nueva', '', 'password'); if (rep === null) return;
  if (rep !== nueva) { toast('Las contraseñas no coinciden', 'err'); return; }
  try {
    const r = await api('cambiarClave', { actual, nueva }); const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok) toast('Contraseña cambiada', 'ok');
    else toast(r.status === 429 ? 'Demasiados intentos. Probá en 15 min.' : (j.error || 'No se pudo cambiar la contraseña'), 'err');
  } catch (e) { toast('No hay conexión con el servidor', 'err'); }
}

function guardar() {
  ls.set(LS_DATOS, JSON.stringify(DB));
  if (!servidor) return;
  ls.set(LS_PEND, '1');
  clearTimeout(tGuardar); setSync('sav', 'Guardando…');
  tGuardarFin = Date.now() + 700;
  tGuardar = setTimeout(() => { tGuardarFin = 0; subir(0); }, 700);
}
async function subir(n) {
  if (guardando) { pendiente = true; return; }
  guardando = true;
  try {
    const r = await api('guardar', DB);
    const j = await r.json().catch(() => null);
    if (r.status === 409 && j && j.actual && n < 3) {
      const rev = +j.actual.rev || 0;
      DB = fusionar(norm(j.actual), DB); DB.rev = rev; regVer++; geoVer++;
      guardando = false; refrescar(); return subir(n + 1);
    }
    if (r.status === 401) { guardando = false; setSync('err', 'Sesión vencida'); await pantallaLogin({ vencida: true }); return subir(0); }
    else if (r.ok && j && j.ok) { DB.rev = j.rev; ls.set(LS_DATOS, JSON.stringify(DB)); if (!pendiente && !tGuardarActivo()) ls.del(LS_PEND); setSync('ok', 'Sincronizado'); }
    else setSync('err', 'No se pudo guardar en el servidor');
  } catch (e) { setSync('err', 'Sin conexión · se reintentará'); }
  guardando = false;
  if (pendiente) { pendiente = false; subir(0); }
}
let tGuardarFin = 0;
const tGuardarActivo = () => Date.now() < tGuardarFin;
function fusionar(R, Lo) {
  const borr = new Set([...R.borrados, ...Lo.borrados]);
  const mez = (a, b) => { const m = new Map(); a.forEach(x => m.set(x.id, x)); b.forEach(x => m.set(x.id, x)); return [...m.values()].filter(x => !borr.has(x.id)); };
  const o = vacio();
  o.config = Lo.config || R.config;
  o.campos = mez(R.campos, Lo.campos); o.pluvios = mez(R.pluvios, Lo.pluvios);
  const reg = new Map();
  [...R.registros, ...Lo.registros].filter(r => !borr.has(r.id)).forEach(r => { const k = r.pluvioId + '|' + r.fecha; const p = reg.get(k); if (!p || r.ts >= p.ts) reg.set(k, r); });
  o.registros = [...reg.values()]; o.borrados = [...borr].slice(-6000);
  return o;
}
setInterval(() => { if (servidor && $('#sync').classList.contains('err')) subir(0); }, 60e3);
window.addEventListener('online', () => { if (servidor) subir(0); });
window.addEventListener('pagehide', () => { if (servidor && tGuardarActivo()) { clearTimeout(tGuardar); tGuardarFin = 0; subir(0); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && servidor && tGuardarActivo()) { clearTimeout(tGuardar); tGuardarFin = 0; subir(0); } });
const guardarUI = () => ls.set(LS_UI, JSON.stringify({ uiv: 5, base: S.base, campoId: S.campoId, tipo: S.periodo.tipo, capa: S.capa, sat: S.sat, clima: S.climaFuente, ver: S.ver, cmp: S.cmp }));

/* ================= campo de ejemplo ================= */
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function demo() {
  const rnd = mulberry(11), lat0 = -35.585, lng0 = -61.06;
  const dLat = 1 / 111320, dLng = 1 / (111320 * Math.cos(lat0 * Math.PI / 180));
  const W = 1150, H = 950, G = 28;
  const c = { id: 'demo', nombre: 'Campo de ejemplo', demo: true, lotes: [] };
  let n = 1;
  for (let f = 0; f < 2; f++) for (let k = 0; k < 4; k++) {
    const x0 = k * (W + G), y0 = f * (H + G), w = () => (rnd() - .5) * 50;
    const pts = [[x0, y0], [x0 + W, y0], [x0 + W, y0 + H], [x0, y0 + H]].map(([x, y]) => [+(lng0 + (x + w()) * dLng).toFixed(6), +(lat0 - (y + w()) * dLat).toFixed(6)]);
    pts.push(pts[0]); c.lotes.push({ id: 'dl' + n, nombre: String(n), ring: pts }); n++;
  }
  const TW = 4 * W + 3 * G, TH = 2 * H + G;
  const ps = [['Pluvio Norte', .2, .22], ['Pluvio Casco', .78, .26], ['Pluvio Bajo', .3, .8], ['Pluvio Sur', .84, .74]]
    .map(([nm, fx, fy], i) => ({ id: 'dp' + (i + 1), campoId: 'demo', nombre: nm, lat: +(lat0 - fy * TH * dLat).toFixed(6), lng: +(lng0 + fx * TW * dLng).toFixed(6), area: null }));
  const reg = [], fin = new Date(), est = [.27, .25, .23, .17, .1, .07, .06, .07, .11, .18, .22, .25];
  for (let d = addD(fin, -440); d <= fin; d = addD(d, 1)) {
    if (rnd() > est[d.getMonth()]) continue;
    const base = -Math.log(1 - rnd()) * 13 + 1;
    ps.forEach((p, i) => { const v = base * (.68 + rnd() * .64) * (i === 2 ? 1.15 : 1); if (v >= .5) reg.push({ id: 'dr' + reg.length, pluvioId: p.id, fecha: ymd(d), mm: Math.round(v * 2) / 2, obs: '', ts: d.getTime() }); });
  }
  const db = vacio(); db.campos = [c]; db.pluvios = ps; db.registros = reg;
  return db;
}
function quitarDemo() {
  const ids = new Set(DB.campos.filter(c => c.demo).map(c => c.id));
  if (!ids.size) return;
  const pids = new Set(DB.pluvios.filter(p => ids.has(p.campoId)).map(p => p.id));
  DB.borrados.push(...ids, ...pids);
  DB.campos = DB.campos.filter(c => !ids.has(c.id));
  DB.pluvios = DB.pluvios.filter(p => !pids.has(p.id));
  DB.registros = DB.registros.filter(r => !pids.has(r.pluvioId));
  regVer++; geoVer++;
}

/* ================= índices y cálculos de lluvia ================= */
let IDX = new Map(), idxVer = -1;
function idx() {
  if (idxVer === regVer) return IDX;
  IDX = new Map();
  DB.registros.forEach(r => { let m = IDX.get(r.pluvioId); if (!m) IDX.set(r.pluvioId, m = new Map()); m.set(r.fecha, (m.get(r.fecha) || 0) + r.mm); });
  idxVer = regVer; return IDX;
}
const sumP = (pid, a, b) => { const m = idx().get(pid); if (!m) return 0; let s = 0; for (const [f, v] of m) if (f >= a && f <= b) s += v; return s; };
const diaP = (pid, f) => idx().get(pid)?.get(f) || 0;
const TODOS = '__todos';
const esTodos = () => S.campoId === TODOS && DB.campos.length > 0;
const campo = () => esTodos() ? null : (DB.campos.find(c => c.id === S.campoId) || DB.campos[0] || null);
const camposVis = () => esTodos() ? DB.campos : [campo()].filter(Boolean);
const pluvs = c => c ? DB.pluvios.filter(p => p.campoId === c.id) : [];
const regDe = (pid, f) => DB.registros.find(r => r.pluvioId === pid && r.fecha === f);

/* Áreas de influencia: Thiessen (Voronoi) de los pluviómetros automáticos + áreas trazadas a mano,
   recortadas contra cada lote. Así cada pluviómetro representa hectáreas reales de lote. */
const memo = new Map();
function sectores(c) {
  const key = c.id + ':' + geoVer;
  if (memo.has(key)) return memo.get(key);
  if (memo.size > 30) memo.clear();
  const res = { por: {}, lotes: {}, totalHa: 0 };
  const lots = c.lotes.map(l => ({ l, f: seguro(() => turf.polygon([l.ring])) })).filter(x => x.f);
  lots.forEach(({ l, f }) => { res.lotes[l.id] = { ha: turf.area(f) / 1e4, cuotas: {} }; });
  const ps = pluvs(c);
  ps.forEach(p => { res.por[p.id] = { piezas: [], ha: 0 }; });
  memo.set(key, res);
  if (!ps.length || !lots.length) return res;
  let bb = turf.bbox(fc(...lots.map(x => x.f), ...ps.map(p => turf.point([p.lng, p.lat]))));
  const dx = (bb[2] - bb[0]) * .15 + .002, dy = (bb[3] - bb[1]) * .15 + .002;
  bb = [bb[0] - dx, bb[1] - dy, bb[2] + dx, bb[3] + dy];
  const reg = {};
  let manual = null;
  ps.filter(p => p.area).forEach(p => {
    let f = seguro(() => turf.polygon([p.area]));
    if (f && manual) f = seguro(() => turf.difference(fc(f, manual)));
    if (!f) return;
    reg[p.id] = f;
    manual = manual ? (seguro(() => turf.union(fc(manual, f))) || manual) : f;
  });
  const auto = ps.filter(p => !p.area);
  if (auto.length === 1) reg[auto[0].id] = turf.bboxPolygon(bb);
  else if (auto.length > 1) {
    const v = seguro(() => turf.voronoi(fc(...auto.map(p => turf.point([p.lng, p.lat]))), { bbox: bb }));
    if (v) v.features.forEach((f, i) => { if (f && auto[i]) reg[auto[i].id] = f; });
  }
  if (manual) auto.forEach(p => { if (reg[p.id]) reg[p.id] = seguro(() => turf.difference(fc(reg[p.id], manual))); });
  ps.forEach(p => {
    const r = reg[p.id]; if (!r) return;
    lots.forEach(({ l, f }) => {
      const i = seguro(() => turf.intersect(fc(f, r)));
      if (!i) return;
      const ha = turf.area(i) / 1e4;
      if (ha < .01) return;
      res.por[p.id].piezas.push({ loteId: l.id, f: i, ha });
      res.por[p.id].ha += ha;
      res.lotes[l.id].cuotas[p.id] = (res.lotes[l.id].cuotas[p.id] || 0) + ha;
    });
    res.totalHa += res.por[p.id].ha;
  });
  return res;
}
function pesos(c) {
  const sec = sectores(c), ps = pluvs(c), w = {};
  let W = 0;
  ps.forEach(p => { w[p.id] = sec.por[p.id]?.ha || 0; W += w[p.id]; });
  if (W <= 0) { ps.forEach(p => { w[p.id] = 1; }); W = ps.length; }
  return { w, W, ps };
}
function promC(c, a, b) { const { w, W, ps } = pesos(c); if (!W) return 0; let s = 0; ps.forEach(p => { s += w[p.id] * sumP(p.id, a, b); }); return s / W; }
function diaC(c, f) { const { w, W, ps } = pesos(c); if (!W) return 0; let s = 0; ps.forEach(p => { s += w[p.id] * diaP(p.id, f); }); return s / W; }
function mmLote(c, lid, mmP) {
  const q = sectores(c).lotes[lid]; if (!q) return 0;
  let s = 0, t = 0;
  for (const pid in q.cuotas) { s += q.cuotas[pid] * (mmP[pid] || 0); t += q.cuotas[pid]; }
  return t ? s / t : 0;
}
function pesoCampo(c) { const t = sectores(c).totalHa; return t > 0 ? t : pluvs(c).length; }
function promG(a, b) { let s = 0, W = 0; camposVis().forEach(c => { if (!pluvs(c).length) return; const w = pesoCampo(c); s += w * promC(c, a, b); W += w; }); return W ? s / W : 0; }
function diaG(f) { let s = 0, W = 0; camposVis().forEach(c => { if (!pluvs(c).length) return; const w = pesoCampo(c); s += w * diaC(c, f); W += w; }); return W ? s / W : 0; }
function haLotes(c) { return Object.values(sectores(c).lotes).reduce((s, l) => s + l.ha, 0); }
function campoDe(ll) {
  const pt = turf.point([ll.lng, ll.lat]);
  const dentro = DB.campos.find(c => c.lotes.some(l => seguro(() => turf.booleanPointInPolygon(pt, turf.polygon([l.ring])))));
  if (dentro) return dentro;
  let mejor = null, d = Infinity;
  camposVis().forEach(c => { const k = centro(c), x = distM([ll.lng, ll.lat], [k.lng, k.lat]); if (x < d) { d = x; mejor = c; } });
  return mejor;
}
function loteDe(c, p) {
  const pt = turf.point([p.lng, p.lat]);
  return c.lotes.find(l => seguro(() => turf.booleanPointInPolygon(pt, turf.polygon([l.ring])))) || null;
}
function centro(c) {
  const pts = c.lotes.flatMap(l => l.ring).concat(pluvs(c).map(p => [p.lng, p.lat]));
  if (!pts.length) return { lat: -34.6, lng: -58.4 };
  const b = turf.bbox(turf.multiPoint(pts));
  return { lat: (b[1] + b[3]) / 2, lng: (b[0] + b[2]) / 2 };
}

/* ================= período ================= */
function rangoS() {
  const p = S.periodo, a = parse(p.ancla);
  switch (p.tipo) {
    case 'dia': return [p.ancla, p.ancla];
    case 'semana': { const d = addD(a, -((a.getDay() + 6) % 7)); return [ymd(d), ymd(addD(d, 6))]; }
    case 'mes': return [ymd(new Date(a.getFullYear(), a.getMonth(), 1)), ymd(new Date(a.getFullYear(), a.getMonth() + 1, 0))];
    case 'anio': return [`${a.getFullYear()}-01-01`, `${a.getFullYear()}-12-31`];
    default: return [p.desde, p.hasta];
  }
}
function etiquetaPeriodo() {
  const [a, b] = rangoS(), A = parse(a), B = parse(b);
  switch (S.periodo.tipo) {
    case 'dia': return `${cap(txDia(a))} ${A.getFullYear()}`;
    case 'semana': return A.getMonth() === B.getMonth() ? `${A.getDate()} – ${B.getDate()} ${M3[B.getMonth()]} ${B.getFullYear()}` : `${A.getDate()} ${M3[A.getMonth()]} – ${B.getDate()} ${M3[B.getMonth()]} ${B.getFullYear()}`;
    case 'mes': return `${cap(MES[A.getMonth()])} ${A.getFullYear()}`;
    case 'anio': return String(A.getFullYear());
    default: return `${txFecha(a)} – ${txFecha(b)}`;
  }
}
function mover(k) {
  const p = S.periodo, a = parse(p.ancla);
  if (p.tipo === 'dia') p.ancla = ymd(addD(a, k));
  else if (p.tipo === 'semana') p.ancla = ymd(addD(a, 7 * k));
  else if (p.tipo === 'mes') p.ancla = ymd(new Date(a.getFullYear(), a.getMonth() + k, 1));
  else if (p.tipo === 'anio') p.ancla = ymd(new Date(a.getFullYear() + k, 0, 1));
  else { const n = diasEntre(p.desde, p.hasta); p.desde = ymd(addD(parse(p.desde), n * k)); p.hasta = ymd(addD(parse(p.hasta), n * k)); }
  refrescar();
}
function setTipo(t) {
  const p = S.periodo;
  if (t === 'rango' && !p.desde) { const [a, b] = rangoS(); p.desde = a; p.hasta = b; }
  if (p.tipo === 'rango' && t !== 'rango') p.ancla = p.hasta;
  p.tipo = t; guardarUI(); refrescar();
}
const htmlNav = () => `<div class="pnav"><button class="ico" data-act="pprev" aria-label="Período anterior"><svg><use href="#i-chl"/></svg></button><button class="plbl" data-act="pcal"><svg><use href="#i-cal"/></svg><span>${esc(etiquetaPeriodo())}</span></button><button class="ico" data-act="pnext" aria-label="Período siguiente"><svg><use href="#i-chr"/></svg></button></div>`;
const htmlPeriodo = () => `<div class="seg" role="group" aria-label="Período">${[['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes'], ['anio', 'Año'], ['rango', 'Rango']].map(([k, t]) => `<button data-act="ptipo" data-v="${k}" class="${S.periodo.tipo === k ? 'on' : ''}">${t}</button>`).join('')}</div>${htmlNav()}`;

/* ================= escala de color de lluvia ================= */
const RAMPA = ['#e3f0fb', '#c6e0f6', '#9fcbef', '#74b2e6', '#4a96d9', '#2b79c6', '#1b5eab', '#11478d', '#082f68'];
const RAMPA_RGB = RAMPA.map(h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; });
const CLASES = ['Ligera', 'Moderada', 'Fuerte', 'Extrema'];
let CORTES = [0, 5, 20, 50, 100];
function niceMax(v) { if (v <= 0) return 1; const e = 10 ** Math.floor(Math.log10(v)); const f = v / e; return ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(x => f <= x) || 10) * e; }
/* un día usa la escala fija de intensidad; los períodos más largos, cuartos del máximo registrado */
function fijarCortes(maxV) {
  if (S.periodo.tipo === 'dia') CORTES = [0, 5, 20, 50, 100];
  else { const M = niceMax(Math.max(8, maxV)); CORTES = [0, M / 4, M / 2, M * 3 / 4, M]; }
}
function tMM(v) {
  if (!(v > 0)) return 0;
  for (let i = 1; i < CORTES.length; i++) if (v <= CORTES[i]) return ((i - 1) + (v - CORTES[i - 1]) / (CORTES[i] - CORTES[i - 1])) / (CORTES.length - 1);
  return 1;
}
function rgbT(t) {
  const x = Math.max(0, Math.min(1, t)) * (RAMPA_RGB.length - 1), i = Math.min(RAMPA_RGB.length - 2, Math.floor(x)), f = x - i, a = RAMPA_RGB[i], b = RAMPA_RGB[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
function colorMM(v) { if (!(v > 0)) return '#9fb3c8'; const c = rgbT(tMM(v)); return `rgb(${c.map(Math.round).join(',')})`; }
const radioDe = p => p.radio || DB.config.radio || 3000;
const fkm = m => `${nf1.format(Math.round(m / 100) / 10)} km`;

/* Capa de lluvia continua: cada pluviómetro irradia su lluvia hasta su radio, con caída suave.
   Donde se superponen, el valor es el promedio ponderado por cercanía. Se dibuja en baja resolución y se difumina. */
const CapaLluvia = L.Layer.extend({
  onAdd(m) {
    this._c = L.DomUtil.create('canvas', 'capa-lluvia');
    m.getPane('sect').appendChild(this._c);
    m.on('moveend resize zoomend', this._dib, this);
    m.on('zoomstart', this._ocultar, this);
    this._dib();
  },
  onRemove(m) { L.DomUtil.remove(this._c); m.off('moveend resize zoomend', this._dib, this); m.off('zoomstart', this._ocultar, this); },
  datos(pts) { this._p = pts; if (this._map) this._dib(); return this; },
  _ocultar() { if (this._c) this._c.style.opacity = 0; },
  _dib() {
    const m = this._map, c = this._c; if (!m || !c) return;
    const sz = m.getSize(), K = 4, w = Math.ceil(sz.x / K), h = Math.ceil(sz.y / K);
    L.DomUtil.setPosition(c, m.containerPointToLayerPoint([0, 0]));
    c.width = sz.x; c.height = sz.y; c.style.opacity = 1;
    const ctx = c.getContext('2d'); ctx.clearRect(0, 0, sz.x, sz.y);
    const pts = (this._p || []).map(p => {
      const a = m.latLngToContainerPoint([p.lat, p.lng]);
      const b = m.latLngToContainerPoint([p.lat, p.lng + p.radio / (111320 * Math.cos(p.lat * Math.PI / 180))]);
      return { x: a.x / K, y: a.y / K, r: Math.max(2, Math.abs(b.x - a.x) / K), mm: p.mm };
    }).filter(p => p.x + p.r > 0 && p.y + p.r > 0 && p.x - p.r < w && p.y - p.r < h);
    if (!pts.length) return;
    const off = document.createElement('canvas'); off.width = w; off.height = h;
    const oc = off.getContext('2d'), img = oc.createImageData(w, h), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let ws = 0, vs = 0, wmax = 0;
      for (const p of pts) {
        const dx = x - p.x, dy = y - p.y; if (Math.abs(dx) > p.r || Math.abs(dy) > p.r) continue;
        const dd = Math.sqrt(dx * dx + dy * dy); if (dd >= p.r) continue;
        const t = 1 - dd / p.r, k = t * t * (3 - 2 * t);
        ws += k; vs += k * p.mm; if (k > wmax) wmax = k;
      }
      if (!ws) continue;
      const v = vs / ws; if (v < .1) continue;
      const col = rgbT(tMM(v)), i = (y * w + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = Math.round(Math.min(1, wmax * 1.7) * (120 + 105 * tMM(v)));
    }
    oc.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.filter = 'blur(10px)';
    ctx.drawImage(off, 0, 0, sz.x, sz.y);
    ctx.filter = 'none';
  }
});
let capaLluvia = null;

/* Isoyetas: interpolación por distancia inversa (IDW, potencia 2) en una grilla, suavizada,
   y curvas de igual lluvia con d3-contour. El alcance de cada pluviómetro (su radio) limita la extrapolación. */
let gIso = null, isoClave = '';
function nivelesIso(min, max) {
  if (!(max >= .5)) return [];
  const crudo = Math.max(.5, (max - min) / 6), e = 10 ** Math.floor(Math.log10(crudo)), f = crudo / e;
  const paso = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
  const out = [];
  let v = Math.floor(min / paso) * paso;
  if (v <= 0) { out.push(Math.min(1, paso / 2)); v = paso; }
  for (; v <= max + 1e-9 && out.length < 10; v += paso) if (!out.length || v > out[out.length - 1]) out.push(Math.round(v * 10) / 10);
  return out;
}
/* Isoyetas: campo de lluvia suave (regresión por núcleo gaussiano entre pluviómetros), limitado al contorno
   de los campos con borde difuminado, y bandas de igual lluvia sin superposición (d3-contour). */
function dibujarIsoyetas(cs, mmP) {
  const ps = cs.flatMap(c => pluvs(c));
  const clave = JSON.stringify([geoVer, CORTES, cs.map(c => c.id), ps.map(p => [p.id, p.lat, p.lng, Math.round((mmP[p.id] || 0) * 10)])]);
  if (clave === isoClave && gIso.getLayers().length) return;
  isoClave = clave; gIso.clearLayers();
  if (!ps.length || !window.d3 || !d3.contours) return;
  const vals = ps.map(p => mmP[p.id] || 0), vmin = Math.min(...vals), vmax = Math.max(...vals);
  const niveles = nivelesIso(vmin, vmax);
  if (!niveles.length) return;
  // dominio: contorno de cada campo (envolvente de lotes y pluviómetros) ampliado 600 m
  const dominios = cs.map(c => {
    const pts = c.lotes.flatMap(l => l.ring).concat(pluvs(c).map(p => [p.lng, p.lat]));
    if (pts.length < 3) return null;
    const h = seguro(() => turf.convex(turf.multiPoint(pts)));
    return h && seguro(() => turf.buffer(h, .6, { units: 'kilometers' }));
  }).filter(Boolean);
  if (!dominios.length) return;
  const bb = turf.bbox(fc(...dominios));
  const lat0 = (bb[1] + bb[3]) / 2, mLat = 111320, mLng = 111320 * Math.cos(lat0 * Math.PI / 180);
  const [w, so, e, n] = bb, anchoM = (e - w) * mLng, altoM = (n - so) * mLat;
  const cols = Math.max(60, Math.min(260, Math.round(anchoM / 90))), filas = Math.max(60, Math.min(260, Math.round(cols * altoM / anchoM)));
  const dx = anchoM / cols, dy = altoM / filas;
  const px = ps.map(p => ({ x: (p.lng - w) * mLng, y: (n - p.lat) * mLat, v: mmP[p.id] || 0 }));
  // ancho del núcleo: separación típica entre pluviómetros
  const nn = px.map((p, i) => Math.min(...px.map((q, j) => i === j ? Infinity : Math.hypot(p.x - q.x, p.y - q.y))));
  const nnOk = nn.filter(isFinite).sort((a, b) => a - b);
  const hb = Math.max(900, (nnOk.length ? nnOk[Math.floor(nnOk.length / 2)] : 3000) * .85), h2 = 2 * hb * hb;
  const val = new Float64Array(cols * filas);
  for (let j = 0; j < filas; j++) for (let i = 0; i < cols; i++) {
    const x = (i + .5) * dx, y = (j + .5) * dy;
    let sw = 0, sv = 0, dmin = Infinity, vmin2 = 0;
    for (const p of px) {
      const d2 = (x - p.x) ** 2 + (y - p.y) ** 2, k = Math.exp(-d2 / h2);
      sw += k; sv += k * p.v; if (d2 < dmin) { dmin = d2; vmin2 = p.v; }
    }
    val[j * cols + i] = sw > 1e-12 ? sv / sw : vmin2;
  }
  // máscara del dominio, difuminada para un borde orgánico
  let mk = new Float64Array(cols * filas);
  for (let j = 0; j < filas; j++) for (let i = 0; i < cols; i++) {
    const pt = turf.point([w + (i + .5) / cols * (e - w), n - (j + .5) / filas * (n - so)]);
    mk[j * cols + i] = dominios.some(d => turf.booleanPointInPolygon(pt, d)) ? 1 : 0;
  }
  const caja = (a, pasadas, r) => {
    let b = new Float64Array(a.length);
    for (let q = 0; q < pasadas; q++) {
      for (let j = 0; j < filas; j++) for (let i = 0; i < cols; i++) {
        let s2 = 0, k = 0;
        for (let jj = Math.max(0, j - r); jj <= Math.min(filas - 1, j + r); jj++) for (let ii = Math.max(0, i - r); ii <= Math.min(cols - 1, i + r); ii++) { s2 += a[jj * cols + ii]; k++; }
        b[j * cols + i] = s2 / k;
      }
      [a, b] = [b, a];
    }
    return a;
  };
  mk = caja(mk, 3, 2);
  const suave = caja(val, 2, 1);
  const g = new Array(cols * filas);
  for (let q = 0; q < g.length; q++) { const t = Math.min(1, mk[q] * 1.6); g[q] = t <= .02 ? -1 : suave[q] * (t * t * (3 - 2 * t)); }
  const aLL = ([x, y]) => [n - (y / filas) * (n - so), w + (x / cols) * (e - w)];
  const areaA = r => { let a = 0; for (let q = 0, m = r.length - 1; q < r.length; m = q++) a += (r[m][0] + r[q][0]) * (r[m][1] - r[q][1]); return Math.abs(a / 2); };
  const minA = Math.max(6, cols * filas / 2500);
  const curvas = d3.contours().size([cols, filas]).smooth(true).thresholds(niveles)(g).map(cv => ({
    value: cv.value,
    coordinates: cv.coordinates.filter(pol => areaA(pol[0]) >= minA).map(pol => [pol[0], ...pol.slice(1).filter(h => areaA(h) >= minA)])
  }));
  const anillos = cv => cv.coordinates.flatMap(pol => pol.map(r => r.map(aLL)));
  let etiquetas = 0;
  curvas.forEach((cv, k) => {
    if (!cv.coordinates.length) return;
    const sig = curvas[k + 1], hasta = sig && sig.coordinates.length ? sig.value : null;
    // banda = esta curva menos la siguiente (relleno par-impar), sin superponer colores
    const rings = anillos(cv).concat(sig ? anillos(sig) : []);
    const t = niveles.length > 1 ? k / (niveles.length - 1) : 1;
    L.polygon(rings, { pane: 'sect', stroke: false, fillColor: colorMM(cv.value), fillOpacity: .42 + .3 * t, fillRule: 'evenodd', smoothFactor: .5 })
      .bindTooltip(`<b>${hasta !== null ? `${fmm(cv.value)} a ${fmm(hasta)} mm` : `${fmm(cv.value)} mm o más`}</b>`, { sticky: true, className: 'tt', direction: 'top', offset: [0, -8] })
      .on('click', ev => { L.DomEvent.stopPropagation(ev); clicMapa(ev); })
      .addTo(gIso);
    L.polygon(cv.coordinates.map(pol => pol.map(r => r.map(aLL))), { pane: 'sect', color: '#e6f1fb', weight: .9, opacity: .6, fill: false, interactive: false, smoothFactor: .5 }).addTo(gIso);
    cv.coordinates.forEach(pol => {
      const r = pol[0]; if (r.length < 30 || etiquetas > 40) return;
      const pt = r[Math.floor(r.length * .3)];
      gIso.addLayer(L.tooltip({ permanent: true, direction: 'center', className: 'tt-iso', interactive: false }).setLatLng(aLL(pt)).setContent(fmm(cv.value)));
      etiquetas++;
    });
  });
}
/* ================= mapa ================= */
let map, gLotes, gSect, gPluv, gDibujo, gYo, capaSat = null, satErr = 0, satPedidoApp = 0;
function iniciarMapa() {
  map = L.map('map', { zoomControl: false, zoomSnap: .25, worldCopyJump: true }).setView([-35.6, -61], 12);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18, attribution: 'Imágenes © Esri, Maxar', className: 'base-sat' }).addTo(map);
  aplicarBase();
  map.attributionControl.setPrefix(false);
  [['sat', 405, 'none'], ['sect', 410], ['lotes', 420]].forEach(([n, z, pe]) => { const p = map.createPane(n); p.style.zIndex = z; if (pe) p.style.pointerEvents = pe; });
  gSect = L.layerGroup().addTo(map); gIso = L.layerGroup().addTo(map); gLotes = L.layerGroup().addTo(map); gPluv = L.layerGroup().addTo(map);
  gDibujo = L.layerGroup().addTo(map); gYo = L.layerGroup().addTo(map);
  L.control.zoom({ position: 'bottomright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(map);
  map.on('click', clicMapa);
  map.on('dblclick', e => { if (S.tool === 'area') { L.DomEvent.stop(e); terminarArea(); } });
  const claseZoom = () => { const z = map.getZoom(), el = $('#map'); el.classList.toggle('z-lejos', z < 14.5); el.classList.toggle('z-min', z < 13); el.classList.toggle('z-sin', z < 12); };
  map.on('zoomend', claseZoom); claseZoom();
}
function aplicarBase() { $('#map').classList.toggle('base-mono', S.base !== 'color'); }
function ajustar() {
  const pts = camposVis().flatMap(c => c.lotes.flatMap(l => l.ring).concat(c.perimetro || []).map(([x, y]) => [y, x]).concat(pluvs(c).map(p => [p.lat, p.lng])));
  if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: movil() ? [30, 30] : [70, 70], maxZoom: 16 });
}
/* número del lote: el primer número de su nombre («Lote 12», «12 - Soja» → 12); sin número no se rotula */
const numeroLote = n => { const m = String(n || '').match(/\d+/); return m ? String(+m[0]) : ''; };
/* centro visual: el punto interior más alejado de los bordes (búsqueda en grilla con refinamiento) */
const memoCentro = new Map();
function centroVisual(l) {
  const k = l.id + ':' + l.ring.length + ':' + l.ring[0];
  if (memoCentro.has(k)) return memoCentro.get(k);
  const r = l.ring, lat0 = r[0][1], mx = 111320 * Math.cos(lat0 * Math.PI / 180), my = 111320;
  const P = r.map(([x, y]) => [x * mx, y * my]);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  P.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
  const dentro = (x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const dist = (x, y) => { let d = Infinity; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [ax, ay] = P[j], [bx, by] = P[i], vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy; let t = L2 ? ((x - ax) * vx + (y - ay) * vy) / L2 : 0; t = Math.max(0, Math.min(1, t)); d = Math.min(d, Math.hypot(x - ax - t * vx, y - ay - t * vy)); } return d; };
  // centroide de área (fórmula del polígono)
  let A = 0, gx = 0, gy = 0;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const f = P[j][0] * P[i][1] - P[i][0] * P[j][1]; A += f; gx += (P[j][0] + P[i][0]) * f; gy += (P[j][1] + P[i][1]) * f; }
  const G = A ? [gx / (3 * A), gy / (3 * A)] : [(x0 + x1) / 2, (y0 + y1) / 2];
  let best = null, bs = -Infinity, bd = 0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, wx = x1 - x0, wy = y1 - y0;
  for (let paso = 0; paso < 4; paso++) {
    const N = 16;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const x = cx - wx / 2 + wx * i / N, y = cy - wy / 2 + wy * j / N;
      if (!dentro(x, y)) continue;
      const d = dist(x, y), sc = Math.min(d, 220) - .35 * Math.hypot(x - G[0], y - G[1]);
      if (sc > bs) { bs = sc; bd = d; best = [x, y]; }
    }
    if (!best) break;
    [cx, cy] = best; wx /= 3; wy /= 3;
  }
  if (dentro(G[0], G[1]) && (dist(G[0], G[1]) >= Math.min(160, bd * .7))) best = G;
  const res = best ? [best[1] / my, best[0] / mx] : null;
  memoCentro.set(k, res);
  return res;
}
function puntoInterior(f) {
  const c = turf.centroid(f);
  return turf.booleanPointInPolygon(c, f) ? c : turf.pointOnFeature(f);
}
/* último registro de cada pluviómetro, si se cargó en las últimas 24 h o es de hoy (burbuja de info rápida en el mapa) */
const fDiaMes = f => { const d = parse(f); return `${d.getDate()} ${cap(M3[d.getMonth()])}`; };
const fCorta = f => { const d = parse(f); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`; };
function ultimosRecientes() {
  const out = {}, ahora = Date.now(), h = hoy();
  DB.registros.forEach(r => {
    const o = out[r.pluvioId];
    if (!o || r.fecha > o.fecha || (r.fecha === o.fecha && (r.ts || 0) > (o.ts || 0))) out[r.pluvioId] = r;
  });
  Object.keys(out).forEach(k => { const r = out[k], ts = typeof r.ts === 'number' ? r.ts : Date.parse(r.ts || ''); if (!(r.fecha === h || (ts && ahora - ts < 864e5))) delete out[k]; });
  return out;
}
function renderMapa() {
  gLotes.clearLayers(); gSect.clearLayers(); gPluv.clearLayers();
  const cs = camposVis(); if (!cs.length) return;
  const [a, b] = rangoS(), mmP = {}, lm = {};
  cs.forEach(c => { pluvs(c).forEach(p => { mmP[p.id] = sumP(p.id, a, b); }); });
  cs.forEach(c => { c.lotes.forEach(l => { lm[l.id] = mmLote(c, l.id, mmP); }); });
  fijarCortes(Math.max(0, ...(S.capa === 'lotes' ? Object.values(lm) : Object.values(mmP))));
  const enRadio = S.capa === 'radio';
  if (S.capa === 'isoyetas') dibujarIsoyetas(cs, mmP); else if (gIso.getLayers().length) { gIso.clearLayers(); isoClave = ''; }
  if (enRadio && !capaLluvia) capaLluvia = new CapaLluvia().addTo(map);
  if (!enRadio && capaLluvia) { map.removeLayer(capaLluvia); capaLluvia = null; }
  if (enRadio) capaLluvia.datos(cs.flatMap(c => pluvs(c).map(p => ({ lat: p.lat, lng: p.lng, radio: radioDe(p), mm: mmP[p.id] }))));
  if (S.edit || (enRadio || S.capa === 'isoyetas') && S.sel) cs.forEach(c => pluvs(c).forEach(p => {
    if (!S.edit && p.id !== S.sel) return;
    L.circle([p.lat, p.lng], { pane: 'lotes', radius: radioDe(p), color: p.id === S.sel ? '#ffc94a' : '#ffffff', weight: p.id === S.sel ? 1.6 : 1, opacity: p.id === S.sel ? .95 : .5, dashArray: '4 6', fill: false, interactive: false }).addTo(gLotes);
  }));
  const varios = cs.length > 1;
  cs.forEach(c => {
    const sec = sectores(c), ps = pluvs(c);
    if (S.capa === 'sectores') {
      ps.forEach(p => {
        const s = sec.por[p.id]; if (!s) return;
        s.piezas.forEach(pz => {
          const lote = c.lotes.find(l => l.id === pz.loteId);
          L.geoJSON(pz.f, {
            pane: 'sect',
            style: { color: 'rgba(255,255,255,.55)', weight: 1, dashArray: '3 5', fillColor: colorMM(mmP[p.id]), fillOpacity: mmP[p.id] > 0 ? .55 : .14 }
          }).on('click', e => { L.DomEvent.stopPropagation(e); if (!S.tool) seleccionar(p.id); else clicMapa(e); })
            .bindTooltip(`<b>${esc(p.nombre)}</b><br>${fmm(mmP[p.id])} mm · ${fha(pz.ha)} ha${lote && lote.nombre ? ` del lote ${esc(lote.nombre)}` : ''}${varios ? `<br>${esc(c.nombre)}` : ''}`, { sticky: true, className: 'tt', direction: 'top', offset: [0, -8] })
            .addTo(gSect);
        });
      });
    }
    // perímetro y caminos o cortinas que trae el KML
    if (S.ver.kml) {
      (c.perimetro || []).forEach(r => L.polyline(r.map(([x, y]) => [y, x]), { pane: 'lotes', color: '#ffc94a', weight: 2.2, opacity: .9, dashArray: '8 6', interactive: false }).addTo(gLotes));
      (c.lineas || []).forEach(r => L.polyline(r.map(([x, y]) => [y, x]), { pane: 'lotes', color: '#d7dee7', weight: 1.4, opacity: .7, dashArray: '2 5', interactive: false }).addTo(gLotes));
    }
    // contornos de lotes
    const colorLote = S.capa === 'lotes';
    if (!S.ver.lotes && !colorLote) return;
    c.lotes.forEach(l => {
      const ll = l.ring.map(([x, y]) => [y, x]), q = sec.lotes[l.id];
      if (S.ver.lotes) L.polyline(ll, { pane: 'lotes', color: '#000', weight: 2.4, opacity: .14, interactive: false }).addTo(gLotes);
      const interact = !['sectores', 'radio', 'isoyetas'].includes(S.capa) && !S.tool;
      const pol = L.polygon(ll, {
        pane: 'lotes', stroke: S.ver.lotes, color: '#ffffff', weight: 1, opacity: .5, interactive: interact,
        fill: colorLote || interact, fillColor: colorLote ? colorMM(lm[l.id]) : '#fff', fillOpacity: colorLote ? (lm[l.id] > 0 ? .58 : .12) : 0
      });
      if (interact) pol.bindTooltip(`<b>Lote ${esc(l.nombre || '')}</b><br>${fha(q ? q.ha : 0)} ha · ${fmm(lm[l.id])} mm promedio${varios ? `<br>${esc(c.nombre)}` : ''}`, { sticky: true, className: 'tt', direction: 'top', offset: [0, -8] })
        .on('click', e => { L.DomEvent.stopPropagation(e); clicMapa(e); });
      pol.addTo(gLotes);
      const num = numeroLote(l.nombre);
      if (S.ver.nombres && num) {
        const ct = centroVisual(l);
        if (ct) L.marker(ct, { pane: 'lotes', interactive: false, keyboard: false, icon: L.divIcon({ className: 'lote-num', html: `<span>${num}</span>`, iconSize: [0, 0] }) }).addTo(gLotes);
      }
    });
  });
  const ult = ultimosRecientes();
  cs.forEach(c => pluvs(c).forEach(p => {
    const on = S.sel === p.id, u = ult[p.id];
    const burb = u ? `<b class="pm-ult" title="Último registro: ${fmm(u.mm)} mm el ${esc(txFecha(u.fecha))}"><span class="num">${fmm(u.mm)} <i>MM</i></span><small>${fDiaMes(u.fecha)}</small></b>` : '';
    const m = L.marker([p.lat, p.lng], {
      icon: L.divIcon({ className: 'pm-w', html: `<div class="pm${on ? ' on' : ''}${S.edit ? ' ed' : ''}${u ? ' con-ult' : ''}">${burb}<div><svg><use href="#i-drop"/></svg><span class="num">${fmm(mmP[p.id])}</span></div><em>${esc(p.nombre)}</em></div>`, iconSize: [0, 0] }),
      draggable: S.edit, keyboard: true, title: `${p.nombre}: ${fmm(mmP[p.id])} mm`, zIndexOffset: on ? 1000 : 0, riseOnHover: true
    });
    m.on('click', e => { L.DomEvent.stopPropagation(e); if (!S.tool) seleccionar(p.id); });
    m.on('dragend', () => { const ll = m.getLatLng(); p.lat = +ll.lat.toFixed(6); p.lng = +ll.lng.toFixed(6); geoVer++; guardar(); refrescar(); });
    m.addTo(gPluv);
  }));
}
function renderLeyenda() {
  const titulo = S.capa === 'isoyetas' ? 'Isoyetas' : S.capa === 'lotes' ? 'Promedio por lote' : S.capa === 'sectores' ? 'Área por pluviómetro' : S.capa === 'radio' ? 'Lluvia por radio' : 'Pluviómetros';
  const n = v => v >= 100 && S.periodo.tipo === 'dia' ? '100+' : fmm(v);
  $('#leyenda').innerHTML = `<div class="ley-t"><span>${titulo} · mm</span><b>${esc(etiquetaPeriodo())}</b></div><div class="ley-b" style="background:linear-gradient(90deg,${RAMPA.join(',')})"></div><div class="ley-n num">${CORTES.map(c => `<span>${n(c)}</span>`).join('')}</div><div class="ley-c">${CLASES.map(c => `<span>${c}</span>`).join('')}</div>`;
}
function renderOverlays() {
  const c = campo(), cs = camposVis();
  let btn;
  if (esTodos()) {
    const lotes = cs.reduce((n, x) => n + x.lotes.length, 0), ha = cs.reduce((n, x) => n + haLotes(x), 0), np = cs.reduce((n, x) => n + pluvs(x).length, 0);
    btn = `<button class="campo-btn" data-act="campos"><span><b>Todos los campos</b><small>${fha(ha)} ha</small></span><svg class="chd"><use href="#i-chd"/></svg></button>`;
  } else if (c) btn = `<button class="campo-btn" data-act="campos"><span><b>${esc(c.nombre)}</b><small>${fha(haLotes(c))} ha</small></span><svg class="chd"><use href="#i-chd"/></svg></button>`;
  $('#ovCampo').innerHTML = btn ? `${btn}<span class="sep"></span>${htmlNav()}` : `<button class="campo-btn" data-act="importar"><span><b>Sin campos</b><small>Importá un KML</small></span></button>`;
  const ag = S.tool === 'agregar';
  $('#ovHerr').innerHTML = `<button class="btn-t prim${ag ? ' act' : ''}" data-act="nuevo" data-tip="${ag ? 'Cancelar: tocá el mapa para ubicarlo' : 'Agregar pluviómetro'}" aria-label="Agregar pluviómetro"><svg><use href="#i-${ag ? 'x' : 'plus'}"/></svg></button>${esAdmin() ? `<button class="btn-t" data-act="capas" data-tip="Capas y radio" aria-label="Capas"><svg><use href="#i-layers"/></svg></button>` : ''}<button class="btn-t" data-act="centrar" data-tip="Centrar" aria-label="Centrar el mapa"><svg><use href="#i-centrar"/></svg></button><button class="btn-t" data-act="ubic" data-tip="Mi ubicación" aria-label="Mi ubicación"><svg><use href="#i-loc"/></svg></button><button class="btn-t" data-act="v3d" data-tip="Relieve 3D" aria-label="Relieve 3D"><svg><use href="#i-cubo"/></svg></button><button class="btn-t${S.edit ? ' on' : ''}" data-act="editar" data-tip="${S.edit ? 'Terminar edición' : 'Editar pluviómetros'}" aria-pressed="${S.edit}" aria-label="${S.edit ? 'Terminar edición' : 'Editar pluviómetros'}"><svg><use href="#i-${S.edit ? 'check' : 'edit'}"/></svg></button>`;
  const dv = $('#demoAviso'), demo = cs.some(x => x.demo);
  dv.hidden = !demo;
  if (demo) dv.innerHTML = `<span>Campo de ejemplo con lluvias simuladas</span>${esAdmin() ? '<button class="btn-s" data-act="importar">Importar KML</button><button class="btn-s" data-act="quitardemo">Quitar</button>' : ''}`;
}
function capaSatelite() {
  if (capaSat) { map.removeLayer(capaSat); capaSat = null; }
  const pedido = ++satPedidoApp;
  if (S.sat === 'none') return;
  satErr = 0;
  if (S.sat === 'goes') {
    // la misma imagen que la página de inicio: la arma el servidor (NOAA) y se colorea con la paleta de Pluvia
    (async () => {
      try {
        const L0 = await (await fetch('api.php?accion=satLista', { cache: 'no-store' })).json();
        const t = L0 && L0.cuadros && L0.cuadros[L0.cuadros.length - 1]; if (!t) throw 0;
        const b = await (await fetch(`api.php?accion=satImagen&t=${t}`)).blob();
        const bm = await createImageBitmap(b), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bm, 0, 0); bm.close();
        if (window.PluviaSat) window.PluviaSat.realceLienzo(x, c.width, c.height, 'sat');
        if (pedido !== satPedidoApp || S.sat !== 'goes') return;
        capaSat = L.imageOverlay(c.toDataURL('image/png'), L.latLngBounds([L0.lat[0], L0.lng[0]], [L0.lat[1], L0.lng[1]]), { pane: 'sat', opacity: .8, interactive: false, attribution: 'Satélite: GOES-East (NOAA)' }).addTo(map);
      } catch (e) { if (pedido === satPedidoApp) toast('La capa satelital no respondió. Abrí el satélite del SMN desde Capas.', 'err'); }
    })();
    return;
  }
  // lluvia estimada (NASA IMERG): la imagen la arma el servidor de Pluvia con el último dato publicado
  (async () => {
    try {
      const j = await (await fetch('api.php?accion=imergInfo', { cache: 'no-store' })).json(); if (!j || !j.ok) throw 0;
      if (pedido !== satPedidoApp || S.sat !== 'imerg') return;
      capaSat = L.imageOverlay(`api.php?accion=imerg&v=${j.v}`, L.latLngBounds([j.lat[0], j.lng[0]], [j.lat[1], j.lng[1]]), { pane: 'sat', opacity: .8, interactive: false, attribution: 'Lluvia estimada: NASA IMERG' }).addTo(map);
      capaSat.on('error', () => toast('La lluvia estimada no respondió en este momento.', 'err'));
    } catch (e) { if (pedido === satPedidoApp) toast('La lluvia estimada no respondió en este momento.', 'err'); }
  })();
}

/* ---- herramientas de edición ---- */
function clicMapa(e) {
  if (S.tool === 'agregar') { crearPluvio(e.latlng); return; }
  if (S.tool === 'area') { S.dibujo.push([+e.latlng.lng.toFixed(6), +e.latlng.lat.toFixed(6)]); dibujarTrazo(); return; }
  if (S.sel && !S.tool) cerrarFicha();
}
function herr(html) { const h = $('#herr'); h.innerHTML = html; h.hidden = false; }
function salirHerr() {
  S.tool = null; S.dibujo = []; gDibujo.clearLayers(); map.doubleClickZoom.enable();
  $('#herr').hidden = true; $('#map').classList.remove('cur-add');
}
function iniciarAgregar() {
  if (!DB.campos.length) { toast('Primero importá el KML del campo', 'err'); return; }
  if (S.tool === 'agregar') { salirHerr(); renderOverlays(); return; }
  salirHerr();
  S.tool = 'agregar'; $('#map').classList.add('cur-add');
  if (movil()) cerrarFichaVisual();
  herr(`<p>Tocá el mapa donde está el pluviómetro</p><button class="btn-s" data-act="agregargps"><svg><use href="#i-loc"/></svg>Usar mi GPS</button><button class="btn-s" data-act="herrno">Cancelar</button>`);
  renderOverlays(); renderMapa();
}
function crearPluvio(ll) {
  const c = campoDe(ll);
  if (!c) { toast('No hay un campo cerca de ese punto', 'err'); return; }
  const p = { id: uid(), campoId: c.id, nombre: `Pluviómetro ${pluvs(c).length + 1}`, lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6), area: null };
  DB.pluvios.push(p); geoVer++; guardar(); salirHerr();
  S.edit = true;
  const l = loteDe(c, p);
  toast(l ? `${p.nombre} ubicado en el lote ${l.nombre}${esTodos() ? ` de ${c.nombre}` : ''}. Podés arrastrarlo o renombrarlo.` : 'Quedó fuera de los lotes: igual representa el área más cercana', l ? 'ok' : 'err');
  seleccionar(p.id);
}
function iniciarArea() {
  const p = DB.pluvios.find(x => x.id === S.sel); if (!p) return;
  S.tool = 'area'; S.dibujo = []; map.doubleClickZoom.disable(); $('#map').classList.add('cur-add');
  dibujarTrazo();
  if (movil()) cerrarFichaVisual();
}
function dibujarTrazo() {
  gDibujo.clearLayers();
  const ll = S.dibujo.map(([x, y]) => [y, x]);
  if (ll.length > 2) L.polygon(ll, { color: '#ffc94a', weight: 0, fillColor: '#ffc94a', fillOpacity: .18, interactive: false }).addTo(gDibujo);
  if (ll.length > 1) L.polyline(ll, { color: '#ffc94a', weight: 2, dashArray: '5 5', interactive: false }).addTo(gDibujo);
  ll.forEach(p => L.circleMarker(p, { radius: 4, color: '#ffc94a', weight: 2, fillColor: '#0a0c0f', fillOpacity: 1, interactive: false }).addTo(gDibujo));
  const p = DB.pluvios.find(x => x.id === S.sel);
  herr(`<p>Área de ${esc(p ? p.nombre : '')}: ${S.dibujo.length} puntos</p><button class="btn-s" data-act="herrdeshacer"${S.dibujo.length ? '' : ' disabled'}>Deshacer</button><button class="btn-s" data-act="herrno">Cancelar</button><button class="btn-p" data-act="herrok"><svg><use href="#i-check"/></svg>Terminar</button>`);
}
function terminarArea() {
  const pts = S.dibujo.filter((q, i, a) => i === 0 || distM(q, a[i - 1]) > 2);
  if (pts.length < 3) { toast('Marcá al menos 3 puntos del contorno', 'err'); return; }
  const ring = [...pts, pts[0]];
  const pol = seguro(() => turf.polygon([ring]));
  if (!pol || turf.kinks(pol).features.length) { toast('El contorno se cruza consigo mismo. Volvé a marcarlo.', 'err'); return; }
  const p = DB.pluvios.find(x => x.id === S.sel); if (!p) return;
  p.area = ring; geoVer++; guardar(); salirHerr(); refrescar();
  toast(`Área asignada a ${p.nombre}`, 'ok');
}
function miUbicacion() {
  if (!navigator.geolocation) { toast('Este dispositivo no informa la ubicación', 'err'); return; }
  navigator.geolocation.getCurrentPosition(pos => {
    const ll = [pos.coords.latitude, pos.coords.longitude];
    S.geo = { lat: ll[0], lng: ll[1] };
    gYo.clearLayers();
    L.circle(ll, { radius: pos.coords.accuracy, color: '#4cb4ff', weight: 1, fillOpacity: .08, interactive: false }).addTo(gYo);
    L.marker(ll, { icon: L.divIcon({ className: 'pm-w', html: '<div class="yo"></div>', iconSize: [0, 0] }), interactive: false }).addTo(gYo);
    map.flyTo(ll, Math.max(map.getZoom(), 15), { duration: .8 });
    const c = campoDe({ lat: ll[0], lng: ll[1] }); const l = c && loteDe(c, { lat: ll[0], lng: ll[1] });
    toast(l ? `Estás en el lote ${l.nombre} de ${c.nombre}` : 'Ubicación encontrada', 'ok');
  }, () => toast('No se pudo obtener la ubicación. Revisá el permiso del navegador.', 'err'), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
}

/* ================= ficha del pluviómetro ================= */
function seleccionar(pid) {
  const p = DB.pluvios.find(x => x.id === pid); if (!p) return;
  if (!esTodos() && p.campoId !== S.campoId) { S.campoId = p.campoId; guardarUI(); }
  if (S.sel !== pid) { S.fMM = ''; S.fObs = ''; S.fFecha = hoy(); }
  S.sel = pid;
  refrescar();
  setTimeout(() => {
    if (movil()) map.panInside([p.lat, p.lng], { paddingTopLeft: [20, 60], paddingBottomRight: [20, innerHeight * .5] });
    else map.panInside([p.lat, p.lng], { paddingTopLeft: [40, 80], paddingBottomRight: [400, 60] });
  }, 60);
}
function cerrarFichaVisual() { $('#ficha').classList.remove('on'); document.body.classList.remove('con-ficha'); }
function cerrarFicha() { S.sel = null; refrescar(); }
function renderFicha() {
  const f = $('#ficha'), p = DB.pluvios.find(x => x.id === S.sel);
  if (!p || (S.tool === 'area' && movil())) { f.classList.remove('on'); f.setAttribute('aria-hidden', 'true'); document.body.classList.remove('con-ficha'); if (!p) f.innerHTML = ''; return; }
  const c = DB.campos.find(x => x.id === p.campoId), sec = sectores(c).por[p.id] || { ha: 0 };
  const lote = loteDe(c, p), ex = regDe(p.id, S.fFecha), [a, b] = rangoS();
  const anio = new Date().getFullYear();
  const hist = DB.registros.filter(r => r.pluvioId === p.id).sort((x, y) => y.fecha.localeCompare(x.fecha)).slice(0, 12);
  const ayer = ymd(addD(new Date(), -1)), otra = S.fFecha !== hoy() && S.fFecha !== ayer;
  f.innerHTML = `
  <div class="f-cab"><div class="f-tit"><span class="eti">Pluviómetro</span>${S.edit ? `<input id="fNom" class="in" value="${esc(p.nombre)}" aria-label="Nombre del pluviómetro" maxlength="40">` : `<h3>${esc(p.nombre)}</h3>`}<p>${esc(c.nombre)}${lote ? ` · Lote ${esc(lote.nombre)}` : ''}</p></div><button class="ico" data-act="fcerrar" aria-label="Cerrar"><svg><use href="#i-x"/></svg></button></div>
  <div class="f-kpi"><div><span class="eti">Área que representa</span><b class="num">${fha(sec.ha)} <small>ha</small></b><em>${p.area ? 'Trazada a mano' : 'Automática por cercanía'}</em></div><div><span class="eti">${esc(etiquetaPeriodo())}</span><b class="num">${fmm(sumP(p.id, a, b))} <small>mm</small></b><em>Año ${anio}: ${fmm(sumP(p.id, `${anio}-01-01`, hoy()))} mm</em></div></div>
  <div class="f-radio"><span class="eti">Radio de cobertura</span><div class="chips">${[1000, 2000, 3000, 5000, 8000].map(r => `<button type="button" data-act="radio" data-v="${r}" class="${p.radio === r ? 'on' : ''}">${fkm(r)}</button>`).join('')}<button type="button" data-act="radiootro" class="${p.radio && ![1000, 2000, 3000, 5000, 8000].includes(p.radio) ? 'on' : ''}">${p.radio && ![1000, 2000, 3000, 5000, 8000].includes(p.radio) ? fkm(p.radio) : 'Otro'}</button></div><p class="nota">${p.radio ? `Propio de este pluviómetro. <button type="button" class="lnk" data-act="radio" data-v="0">Usar el general (${fkm(DB.config.radio)})</button>` : `Usa el radio general de ${fkm(DB.config.radio)}.`}</p></div>
  ${S.edit ? `<div class="f-ed"><span class="eti">Área del pluviómetro</span><div class="fila-b"><button class="btn-s" data-act="area"><svg><use href="#i-poly"/></svg>Dibujar área</button>${p.area ? `<button class="btn-s" data-act="areaauto">Volver a automática</button>` : ''}</div><p class="nota">Arrastrá el marcador en el mapa para moverlo. Las áreas de los demás pluviómetros se recalculan solas.</p><div class="fila-b"><button class="btn-s peligro" data-act="pdel"><svg><use href="#i-trash"/></svg>Eliminar pluviómetro</button></div></div>` : ''}
  <form class="f-form" id="fForm" novalidate>
    <div class="fld"><label class="eti" for="fMM">Lluvia caída</label>
      <div class="mm"><button type="button" class="ico" data-act="mmmenos" aria-label="Restar medio milímetro"><svg><use href="#i-minus"/></svg></button><input id="fMM" class="num" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(S.fMM)}"><span>mm</span><button type="button" class="ico" data-act="mmmas" aria-label="Sumar medio milímetro"><svg><use href="#i-plus"/></svg></button></div>
      <div class="chips">${[2, 5, 10, 20, 40].map(v => `<button type="button" data-act="mmset" data-v="${v}">${v}</button>`).join('')}</div>
    </div>
    <div class="fld"><span class="eti">Fecha</span>
      <div class="chips"><button type="button" data-act="fdia" data-v="${hoy()}" class="${S.fFecha === hoy() ? 'on' : ''}">Hoy</button><button type="button" data-act="fdia" data-v="${ayer}" class="${S.fFecha === ayer ? 'on' : ''}">Ayer</button><button type="button" data-act="fcal" class="${otra ? 'on' : ''}"><svg><use href="#i-cal"/></svg>${otra ? esc(cap(txFecha(S.fFecha))) : 'Otra fecha'}</button></div>
    </div>
    <div class="fld"><label class="eti" for="fObs">Observación</label><input id="fObs" class="in" maxlength="140" placeholder="Opcional, ej.: con granizo" value="${esc(S.fObs)}"></div>
    ${ex ? `<p class="aviso">Ya hay ${fmm(ex.mm)} mm cargados el ${esc(txDia(S.fFecha))}. Al guardar se reemplazan.</p>` : ''}
    <button class="btn-p" type="submit"><svg><use href="#i-check"/></svg>${ex ? 'Actualizar registro' : 'Guardar registro'}</button>
  </form>
  <div class="f-hist"><div class="f-h4"><span class="eti">Últimos registros</span><button class="lnk" data-act="verserie" data-v="${esc(p.id)}">Ver en el gráfico</button></div>
  ${hist.length ? `<ul>${hist.map(r => `<li><button class="h-row" data-act="hedit" data-id="${esc(r.id)}"><span>${esc(txFecha(r.fecha))}</span><em>${esc(r.obs)}</em><b class="num">${fmm(r.mm)} mm</b></button><button class="ico sm" data-act="hdel" data-id="${esc(r.id)}" aria-label="Eliminar registro"><svg><use href="#i-trash"/></svg></button></li>`).join('')}</ul>` : `<p class="vacio">Todavía no hay registros en este pluviómetro.</p>`}</div>`;
  f.classList.add('on'); f.setAttribute('aria-hidden', 'false'); document.body.classList.add('con-ficha');
}
function guardarRegistro() {
  const p = DB.pluvios.find(x => x.id === S.sel); if (!p) return;
  const v = parseFloat(String($('#fMM').value).replace(',', '.'));
  if (!isFinite(v) || v < 0 || v > 500) { toast('Ingresá los milímetros (de 0 a 500)', 'err'); $('#fMM').focus(); return; }
  if (S.fFecha > hoy()) { toast('La fecha no puede ser futura', 'err'); return; }
  const mm = Math.round(v * 10) / 10, obs = $('#fObs').value.trim().slice(0, 140), ex = regDe(p.id, S.fFecha);
  if (ex) { ex.mm = mm; ex.obs = obs; ex.ts = Date.now(); }
  else DB.registros.push({ id: uid(), pluvioId: p.id, fecha: S.fFecha, mm, obs, ts: Date.now() });
  regVer++; S.fMM = ''; S.fObs = '';
  guardar(); refrescar();
  toast(`${fmm(mm)} mm · ${p.nombre} · ${txDia(S.fFecha)}`, 'ok');
}

/* ================= estadística ================= */
let G = { datos: [], modo: 'barras', prom: null };
/* ================= estadísticas =================
 * Curvas de lluvia acumulada día a día (o mes a mes en la vista anual):
 *  - Todos los campos: una curva, el promedio por área de toda la superficie.
 *  - Un campo: la curva del campo más una por pluviómetro (registro real, sin promediar).
 *  - Comparación: el mismo cálculo en el período anterior o en el del año pasado, punteado.
 *  - Debajo, la lluvia de cada día (o mes) en barras finas.
 */
const COL_P = ['#4cb4ff', '#a78bfa', '#34d399', '#fbbf24', '#f472b6', '#7dd3fc', '#c4b5fd', '#5eead4', '#fda4af', '#93c5fd', '#fcd34d', '#86efac'];
function cubetas(a, b, mensual) {
  const out = [], tipo = S.periodo.tipo;
  if (mensual) {
    for (let d = parse(a.slice(0, 8) + '01'); ymd(d) <= b; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const x = ymd(d) < a ? a : ymd(d), fin = ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)), y = fin > b ? b : fin;
      out.push({ a: x, b: y, lab: `${cap(MES[d.getMonth()])} ${d.getFullYear()}`, corto: cap(M3[d.getMonth()]), nivel: 'mes' });
    }
  } else for (let d = parse(a); ymd(d) <= b; d = addD(d, 1)) {
    const f = ymd(d);
    out.push({ a: f, b: f, lab: cap(txFecha(f)), corto: tipo === 'semana' ? `${cap(D3[d.getDay()])} ${d.getDate()}` : String(d.getDate()), nivel: 'dia' });
  }
  return out;
}
/* período con el que se compara: el anterior (mes anterior, semana anterior…) o el mismo del año pasado */
function rangoCmp() {
  const [a, b] = rangoS(), t = S.periodo.tipo, A = parse(a);
  if (S.cmp === 'anio') {
    const nom = t === 'mes' ? `${cap(MES[A.getMonth()])} ${A.getFullYear() - 1}` : t === 'anio' ? String(A.getFullYear() - 1) : t === 'dia' ? `Mismo día de ${A.getFullYear() - 1}` : `Mismo período de ${A.getFullYear() - 1}`;
    return { a: menosAnio(a), b: menosAnio(b), nom };
  }
  if (t === 'dia') { const d = ymd(addD(A, -1)); return { a: d, b: d, nom: 'Día anterior' }; }
  if (t === 'semana') return { a: ymd(addD(A, -7)), b: ymd(addD(parse(b), -7)), nom: 'Semana anterior' };
  if (t === 'mes') { const p = new Date(A.getFullYear(), A.getMonth() - 1, 1); return { a: ymd(p), b: ymd(new Date(p.getFullYear(), p.getMonth() + 1, 0)), nom: cap(MES[p.getMonth()]) + (p.getFullYear() !== A.getFullYear() ? ' ' + p.getFullYear() : '') }; }
  if (t === 'anio') return { a: `${A.getFullYear() - 1}-01-01`, b: `${A.getFullYear() - 1}-12-31`, nom: String(A.getFullYear() - 1) };
  const n = diasEntre(a, b); return { a: ymd(addD(A, -n)), b: ymd(addD(A, -1)), nom: 'Período anterior' };
}
const acumular = vs => { let s = 0; return vs.map(v => (s += v)); };
function renderEstad(anim = true) {
  const cs = camposVis(), todosPs = cs.flatMap(x => pluvs(x)), nomG = esTodos() ? 'Todos los campos' : (cs[0] ? cs[0].nombre : '');
  if (!S.cmp) S.cmp = 'prev';
  $('#pCtl').innerHTML = htmlPeriodo();
  $('#gCmp').innerHTML = `<span class="eti">Comparar con</span>${[['prev', 'Período anterior'], ['anio', 'Año anterior'], ['no', 'Nada']].map(([k, t]) => `<button data-act="gcmp" data-v="${k}" class="${S.cmp === k ? 'on' : ''}">${k === 'prev' ? rangoCmpNombre() : t}</button>`).join('')}`;
  $('#gSub').textContent = `${nomG} · ${etiquetaPeriodo()}`;
  $('#campoEst span').textContent = nomG;
  if (!cs.length) { G = { cub: [], modo: 'lineas', series: [] }; dibujarGraf(false); $('#kpis').innerHTML = ''; $('#rank').innerHTML = ''; $('#gLey').innerHTML = ''; return; }
  const [a, b] = rangoS(), tipo = S.periodo.tipo, cmp = S.cmp !== 'no' ? rangoCmp() : null;
  const nomP = p => esTodos() ? `${p.nombre} · ${(DB.campos.find(x => x.id === p.campoId) || {}).nombre || ''}` : p.nombre;
  if (S.gFoco && !todosPs.some(p => p.id === S.gFoco)) S.gFoco = null;

  if (tipo === 'dia') {
    // un día: barras por pluviómetro y el promedio del área como referencia
    const datos = todosPs.map(p => ({ lab: nomP(p), corto: p.nombre, v: diaP(p.id, a), pid: p.id, nivel: 'pluv' }));
    G = { modo: 'dia', datos, prom: diaG(a), cmpV: cmp ? diaG(cmp.a) : null, cmpNom: cmp ? cmp.nom : '' };
  } else {
    const mensual = tipo === 'anio' || (tipo === 'rango' && diasEntre(a, b) > 62);
    const cub = cubetas(a, b, mensual);
    const series = [];
    const vPri = cub.map(c => c.nivel === 'mes' ? promG(c.a, c.b) : diaG(c.a));
    series.push({ id: 'pri', nom: esTodos() ? 'Todos los campos' : 'Promedio del campo', col: 'var(--ink)', ancho: 2.6, area: true, v: vPri, cum: acumular(vPri) });
    const ps = esTodos() ? todosPs.filter(p => p.id === S.gFoco) : todosPs;
    ps.forEach((p, i) => { const v = cub.map(c => c.nivel === 'mes' ? sumP(p.id, c.a, c.b) : diaP(p.id, c.a)); series.push({ id: p.id, nom: nomP(p), corto: p.nombre, col: COL_P[(esTodos() ? todosPs.indexOf(p) : i) % COL_P.length], ancho: 1.6, v, cum: acumular(v) }); });
    let comp = null;
    if (cmp) {
      const cc = cubetas(cmp.a, cmp.b, mensual), v = cc.map(c => c.nivel === 'mes' ? promG(c.a, c.b) : diaG(c.a));
      comp = { id: 'cmp', nom: cmp.nom, v, cum: acumular(v), cub: cc };
    }
    const hoyS = hoy(), hasta = cub.reduce((k, c, i) => c.a <= hoyS ? i : k, -1);
    G = { modo: 'lineas', cub, series, comp, mensual, hasta: hasta < 0 ? cub.length - 1 : hasta };
  }
  dibujarGraf(anim);
  pintarLeyenda();

  // indicadores
  const vRango = (x, y) => promG(x, y);
  let k;
  if (tipo === 'dia') {
    const vals = G.datos.map(d => d.v), mx = G.datos.reduce((m, d) => d.v > m.v ? d : m, { v: -1 }), mn = G.datos.reduce((m, d) => d.v < m.v ? d : m, { v: 1e9 });
    k = [
      ['Promedio por área', fmm(G.prom), 'mm', `${todosPs.length} pluviómetro${todosPs.length === 1 ? '' : 's'}`],
      ['Máximo', fmm(Math.max(0, ...vals)), 'mm', mx.v > 0 ? esc(mx.lab) : 'sin lluvia registrada'],
      ['Mínimo', fmm(vals.length ? Math.min(...vals) : 0), 'mm', mn.v < 1e9 ? esc(mn.lab) : '—'],
      cmp ? [esc(cmp.nom), fmm(G.cmpV), 'mm', difTxt(G.prom, G.cmpV)] : ['Comparación', '—', '', 'elegí con qué comparar']
    ];
  } else {
    const tot = vRango(a, b), n = diasEntre(a, b);
    let dl = 0, mx = 0, mxF = '';
    if (n <= 1200) for (let d = parse(a); ymd(d) <= b; d = addD(d, 1)) { const f = ymd(d), v = diaG(f); if (v >= .2) dl++; if (v > mx) { mx = v; mxF = f; } }
    const prev = cmp ? vRango(cmp.a, cmp.b) : null;
    k = [
      ['Acumulado', fmm(tot), 'mm', esTodos() ? 'promedio por área de todos los campos' : 'promedio por área del campo'],
      cmp ? [`vs. ${esc(cmp.nom)}`, `${tot - prev >= 0 ? '+' : '−'}${fmm(Math.abs(tot - prev))}`, 'mm', `${esc(cmp.nom)}: ${fmm(prev)} mm${prev > 0 ? ` · ${tot >= prev ? '+' : '−'}${Math.round(Math.abs(tot - prev) / prev * 100)} %` : ''}`, tot - prev >= 0 ? 'up' : 'dn'] : ['Comparación', '—', '', 'elegí con qué comparar'],
      ['Días con lluvia', String(dl), `de ${n}`, n > 0 ? `${Math.round(dl / n * 100)} % del período` : ''],
      ['Máximo diario', fmm(mx), 'mm', mxF ? esc(cap(txFecha(mxF))) : 'sin lluvia registrada']
    ];
  }
  $('#kpis').innerHTML = k.map(([e, v, u, s, cls]) => `<div${cls ? ` class="k-${cls}"` : ''}><span class="eti">${e}</span><b class="num">${v}${u ? ` <small>${u}</small>` : ''}</b><em>${s}</em></div>`).join('');

  // ranking por pluviómetro
  const filas = todosPs.map(p => ({ p, v: sumP(p.id, a, b), ha: sectores(DB.campos.find(x => x.id === p.campoId)).por[p.id]?.ha || 0 })).sort((x, y) => y.v - x.v);
  const mxr = Math.max(1, ...filas.map(f => f.v));
  const MAXR = 8, todosR = S.rankTodos && filas.length > MAXR;
  let vis = todosR ? filas : filas.slice(0, MAXR);
  const elegida = !todosR && S.sel && filas.find(f => f.p.id === S.sel && !vis.includes(f));
  if (elegida) vis = [...vis.slice(0, MAXR - 1), elegida];
  const resto = filas.length - vis.length;
  const colDe = p => G.series ? (G.series.find(s => s.id === p.id) || {}).col : null;
  const fila = f => `<button class="rk${S.sel === f.p.id ? ' on' : ''}" data-act="rkp" data-v="${esc(f.p.id)}"${colDe(f.p) ? ` style="--c:${colDe(f.p)}"` : ''}><span>${esc(f.p.nombre)}<small>${esTodos() ? esc((DB.campos.find(x => x.id === f.p.campoId) || {}).nombre || '') + ' · ' : ''}${fha(f.ha)} ha</small></span><b class="num">${fmm(f.v)} mm</b><i style="--w:${(f.v / mxr * 100).toFixed(1)}%"></i></button>`;
  $('#rankN').textContent = filas.length > MAXR ? `${vis.length} de ${filas.length}` : '';
  $('#rank').innerHTML = filas.length ? vis.map(fila).join('') + (filas.length > MAXR ? `<button class="rk-mas" data-act="rkmas">${todosR ? 'Mostrar solo los 8 con más lluvia' : `Ver ${resto} pluviómetro${resto > 1 ? 's' : ''} más`}<svg class="${todosR ? 'arriba' : ''}"><use href="#i-chd"/></svg></button>` : '')
    : `<p class="vacio">Tocá «Agregar pluviómetro» sobre el mapa para ubicarlos.</p>`;
}
function rangoCmpNombre() {
  const t = S.periodo.tipo;
  return t === 'dia' ? 'Día anterior' : t === 'semana' ? 'Semana anterior' : t === 'mes' ? 'Mes anterior' : t === 'anio' ? 'Año anterior' : 'Período anterior';
}
const difTxt = (v, p) => p > 0 || v > 0 ? `${v >= p ? '+' : '−'}${fmm(Math.abs(v - p))} mm respecto de hoy` : 'sin lluvia en ambos';
function pintarLeyenda() {
  const l = $('#gLey'); if (!l) return;
  if (G.modo !== 'lineas') { l.innerHTML = `<span class="lg-it"><i style="--c:#4cb4ff"></i>mm por pluviómetro</span><span class="lg-it"><i class="lin" style="--c:var(--ink)"></i>Promedio por área</span>${G.cmpV != null ? `<span class="lg-it cmp"><i class="lin pun"></i>${esc(G.cmpNom)}</span>` : ''}`; return; }
  const it = s => `<button class="lg-it${S.gFoco === s.id ? ' on' : ''}${S.gFoco && S.gFoco !== s.id && s.id !== 'pri' ? ' off' : ''}" data-act="gfoco" data-v="${esc(s.id)}" style="--c:${s.col}"><i class="lin"></i>${esc(s.corto || s.nom)}<b class="num">${fmm(s.cum[Math.min(G.hasta, s.cum.length - 1)] || 0)}</b></button>`;
  l.innerHTML = G.series.map(it).join('') + (G.comp ? `<span class="lg-it cmp"><i class="lin pun"></i>${esc(G.comp.nom)}<b class="num">${fmm(G.comp.cum[G.comp.cum.length - 1] || 0)}</b></span>` : '');
}
/* curva suave que no se pasa de los puntos (monótona) */
function curva(pts) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]} ${pts[0][1]}` : '';
  const n = pts.length, dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; m[i] = (pts[i + 1][1] - pts[i][1]) / (dx[i] || 1); }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; } const a = t[i] / m[i], b = t[i + 1] / m[i], h = a * a + b * b; if (h > 9) { const s = 3 / Math.sqrt(h); t[i] = s * a * m[i]; t[i + 1] = s * b * m[i]; } }
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += `C${(pts[i][0] + h).toFixed(1)} ${(pts[i][1] + t[i] * h).toFixed(1)} ${(pts[i + 1][0] - h).toFixed(1)} ${(pts[i + 1][1] - t[i + 1] * h).toFixed(1)} ${pts[i + 1][0].toFixed(1)} ${pts[i + 1][1].toFixed(1)}`; }
  return d;
}
function dibujarGraf(anim) {
  const s = $('#graf'); if (!s) return;
  const W = s.clientWidth, H = s.clientHeight; if (!W || !H) return;
  const chico = W < 520;
  s.classList.toggle('quieto', !anim); s.classList.remove('vis');
  if (G.modo === 'dia') return dibujarDia(s, W, H, chico, anim);
  const cub = G.cub || [], n = cub.length;
  if (!n || !G.series.length) { s.innerHTML = `<text class="g-vac" x="${W / 2}" y="${H / 2}" text-anchor="middle">No hay pluviómetros en este campo</text>`; return; }
  const tira = chico ? 44 : 56, m = { l: chico ? 30 : 38, r: chico ? 46 : 64, t: 16, b: 26 };
  const iw = W - m.l - m.r, ihT = H - m.t - m.b - tira - 18, y0 = m.t + ihT, yT = H - m.b - tira, yTb = H - m.b;
  const fin = s2 => s2.cum[Math.min(G.hasta, s2.cum.length - 1)] || 0;
  const visibles = G.series.filter(x => !(S.gFoco && x.id !== 'pri' && x.id !== S.gFoco && esTodos()));
  const cmax = niceMax(Math.max(1, ...visibles.map(fin), G.comp ? Math.max(...G.comp.cum, 0) : 0));
  const bw = iw / n, X = i => m.l + bw * i + bw / 2, Y = v => y0 - v / cmax * ihT;
  let h = `<defs><linearGradient id="gArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4cb4ff" stop-opacity=".28"/><stop offset="1" stop-color="#4cb4ff" stop-opacity="0"/></linearGradient></defs>`;
  for (let i = 0; i <= 3; i++) { const v = cmax * i / 3, yy = Y(v).toFixed(1); h += `<line class="${i ? 'grid' : 'base'}" x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}"/><text class="g-y" x="${m.l - 8}" y="${+yy + 4}" text-anchor="end">${fmm(v)}</text>`; }
  // comparación (punteada, detrás)
  if (G.comp) {
    const pts = G.comp.cum.slice(0, n).map((v, i) => [X(i), Y(v)]);
    h += `<path class="g-cmp" d="${curva(pts)}" pathLength="1"/>`;
    const u = pts[pts.length - 1]; if (u) h += `<text class="g-fin cmp" x="${(W - m.r + 8).toFixed(1)}" y="${(u[1] + 4).toFixed(1)}">${fmm(G.comp.cum[pts.length - 1])}</text>`;
  }
  // curvas: primero los pluviómetros, arriba la principal
  const orden = [...G.series.filter(x => x.id !== 'pri'), G.series[0]];
  const finales = [];
  orden.forEach((x, k) => {
    const pts = x.cum.slice(0, G.hasta + 1).map((v, i) => [X(i), Y(v)]), d = curva(pts);
    const dim = S.gFoco && x.id !== 'pri' && x.id !== S.gFoco ? ' dim' : '', foco = S.gFoco === x.id ? ' foco' : '';
    if (x.area) h += `<path class="g-area" d="${d}L${pts[pts.length - 1][0].toFixed(1)} ${y0}L${pts[0][0].toFixed(1)} ${y0}Z"/>`;
    h += `<path class="g-lin${x.id === 'pri' ? ' pri' : ''}${dim}${foco}" d="${d}" pathLength="1" style="--c:${x.col};--w:${x.ancho};--d:${Math.min(k * 60, 480)}ms"/>`;
    const u = pts[pts.length - 1];
    h += `<circle class="g-pt${dim}" cx="${u[0].toFixed(1)}" cy="${u[1].toFixed(1)}" r="${x.id === 'pri' ? 4 : 3}" style="--c:${x.col}"/>`;
    if (x.id === 'pri' || foco || G.series.length <= 4) finales.push({ x: u[0], y: u[1], t: fmm(fin(x)), c: x.col, pri: x.id === 'pri' });
  });
  // etiquetas al final de las curvas, sin superponerse
  finales.sort((p, q) => p.y - q.y).forEach((f, i, arr) => { if (i && f.y - arr[i - 1].y < 14) f.y = arr[i - 1].y + 14; });
  finales.forEach(f => { h += `<text class="g-fin${f.pri ? ' pri' : ''}" x="${(Math.min(f.x, W - m.r) + 9).toFixed(1)}" y="${(f.y + 4).toFixed(1)}" style="--c:${f.c}">${f.t}</text>`; });
  // tira inferior: lluvia de cada día (o mes) del promedio
  const pri = G.series[0], vmax = niceMax(Math.max(.1, ...pri.v)), bwi = Math.max(1.5, Math.min(bw * .56, 22));
  h += `<line class="base" x1="${m.l}" x2="${W - m.r}" y1="${yTb}" y2="${yTb}"/><text class="g-y" x="${m.l - 8}" y="${yT + 9}" text-anchor="end">${fmm(vmax)}</text><text class="g-tira" x="${W - m.r + 8}" y="${yT + 9}">${G.mensual ? 'por mes' : 'por día'}</text>`;
  pri.v.forEach((v, i) => { if (v > 0) { const bh = Math.max(1.5, v / vmax * (tira - 4)); h += `<rect class="bar" data-i="${i}" x="${(X(i) - bwi / 2).toFixed(1)}" y="${(yTb - bh).toFixed(1)}" width="${bwi.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" style="--d:${Math.min(i * 10, 360)}ms"/>`; if (v >= .5 && bw >= 18) h += `<text class="g-bv" x="${X(i).toFixed(1)}" y="${(yTb - bh - 4).toFixed(1)}" text-anchor="middle">${fmm(v)}</text>`; } });
  const paso = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / (chico ? 30 : 42)))));
  cub.forEach((c, i) => { if (i % paso === 0 || i === n - 1 && n <= 12) h += `<text class="g-x" x="${X(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(c.corto)}</text>`; });
  h += `<line class="g-cruz" x1="0" x2="0" y1="${m.t}" y2="${yTb}" visibility="hidden"/>`;
  cub.forEach((c, i) => { h += `<rect class="hit" data-i="${i}" x="${(m.l + bw * i).toFixed(1)}" y="${m.t}" width="${bw.toFixed(1)}" height="${yTb - m.t}"/>`; });
  G.geo = { m, bw, X, Y, y0, yTb };
  s.innerHTML = h;
  if (anim) { s.getBoundingClientRect(); requestAnimationFrame(() => s.classList.add('vis')); } else s.classList.add('vis');
}
function dibujarDia(s, W, H, chico, anim) {
  const d = G.datos, n = d.length;
  if (!n) { s.innerHTML = `<text class="g-vac" x="${W / 2}" y="${H / 2}" text-anchor="middle">No hay pluviómetros en este campo</text>`; return; }
  const m = { l: chico ? 30 : 38, r: 16, t: 22, b: 30 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
  const ymax = niceMax(Math.max(1, G.prom || 0, G.cmpV || 0, ...d.map(x => x.v)));
  const bw = iw / n, w = Math.max(3, Math.min(bw * .5, 40)), y = v => m.t + ih - v / ymax * ih;
  let h = '<defs><linearGradient id="gb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cc8ff"/><stop offset="1" stop-color="#1b5eab"/></linearGradient></defs>';
  for (let i = 0; i <= 3; i++) { const v = ymax * i / 3, yy = y(v).toFixed(1); h += `<line class="${i ? 'grid' : 'base'}" x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}"/><text class="g-y" x="${m.l - 8}" y="${+yy + 4}" text-anchor="end">${fmm(v)}</text>`; }
  const paso = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / (chico ? 40 : 64)))));
  d.forEach((x, i) => {
    const cx = m.l + bw * i + bw / 2, bh = x.v / ymax * ih;
    if (x.v > 0) h += `<rect class="bar dia" data-i="${i}" x="${(cx - w / 2).toFixed(1)}" y="${(m.t + ih - bh).toFixed(1)}" width="${w.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" style="--d:${Math.min(i * 16, 420)}ms"/>`;
    if (x.v > 0 && n <= 16 && w > 16) h += `<text class="g-v" x="${cx.toFixed(1)}" y="${(m.t + ih - bh - 6).toFixed(1)}" text-anchor="middle">${fmm(x.v)}</text>`;
    if (i % paso === 0) h += `<text class="g-x" x="${cx.toFixed(1)}" y="${H - 9}" text-anchor="middle">${esc(x.corto.length > 12 && chico ? x.corto.slice(0, 10) + '…' : x.corto)}</text>`;
  });
  if (G.prom > 0) { const yy = y(G.prom).toFixed(1); h += `<line class="g-prom" x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}"/><text class="g-fin pri" x="${W - m.r}" y="${+yy - 7}" text-anchor="end">Promedio ${fmm(G.prom)} mm</text>`; }
  if (G.cmpV > 0) { const yy = y(G.cmpV).toFixed(1); h += `<line class="g-prom cmp" x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}"/><text class="g-fin cmp" x="${m.l + 4}" y="${+yy - 7}">${esc(G.cmpNom)} ${fmm(G.cmpV)} mm</text>`; }
  d.forEach((x, i) => { h += `<rect class="hit" data-i="${i}" x="${(m.l + bw * i).toFixed(1)}" y="${m.t}" width="${bw.toFixed(1)}" height="${ih}"/>`; });
  G.geo = { m, bw, ih, ymax };
  s.innerHTML = h;
  if (anim) { s.getBoundingClientRect(); requestAnimationFrame(() => s.classList.add('vis')); } else s.classList.add('vis');
}
function tipGraf(e) {
  const t = e.target.closest && e.target.closest('.hit'), tip = $('#gTip'), s = $('#graf');
  s.querySelectorAll('.bar.hv').forEach(b => b.classList.remove('hv'));
  const cruz = s.querySelector('.g-cruz');
  if (!t) { tip.hidden = true; if (cruz) cruz.setAttribute('visibility', 'hidden'); s.querySelectorAll('.g-hv').forEach(x => x.remove()); return; }
  const i = +t.dataset.i, W = s.clientWidth;
  const bar = s.querySelector(`.bar[data-i="${i}"]`); if (bar) bar.classList.add('hv');
  if (G.modo === 'dia') {
    const x = G.datos[i]; if (!x) return; const { m, bw, ih, ymax } = G.geo;
    tip.innerHTML = `<b class="num">${fmm(x.v)} mm</b><span>${esc(x.lab)}</span>`;
    tip.hidden = false; const cx = m.l + bw * i + bw / 2, tw = tip.offsetWidth;
    tip.style.left = Math.min(Math.max(cx, tw / 2 + 4), W - tw / 2 - 4) + 'px'; tip.style.top = (m.t + ih - x.v / ymax * ih - 10) + 'px';
    return;
  }
  const c = G.cub[i]; if (!c) return;
  const { X, Y, m } = G.geo, cx = X(i);
  if (cruz) { cruz.setAttribute('x1', cx); cruz.setAttribute('x2', cx); cruz.setAttribute('visibility', 'visible'); }
  s.querySelectorAll('.g-hv').forEach(x => x.remove());
  const ns = 'http://www.w3.org/2000/svg';
  const sers = G.series.filter(x => !(S.gFoco && x.id !== 'pri' && x.id !== S.gFoco && esTodos()));
  const futuro = i > G.hasta;
  if (!futuro) sers.forEach(x => { const p = document.createElementNS(ns, 'circle'); p.setAttribute('class', 'g-hv'); p.setAttribute('cx', cx); p.setAttribute('cy', Y(x.cum[i])); p.setAttribute('r', x.id === 'pri' ? 4.5 : 3.5); p.style.setProperty('--c', x.col); s.insertBefore(p, s.querySelector('.hit')); });
  const pri = G.series[0], pl = G.series.slice(1).sort((p, q) => q.cum[i] - p.cum[i]), MAXT = 6;
  const fila = (x, v, d) => `<li style="--c:${x.col}"><i></i><span>${esc(x.corto || x.nom)}</span><b class="num">${fmm(v)}</b>${d != null ? `<em class="num">${d > 0 ? '+' + fmm(d) : '·'}</em>` : ''}</li>`;
  const cmpV = G.comp && G.comp.cum[i] != null ? G.comp.cum[i] : null;
  tip.innerHTML = `<span class="t-tit">${esc(c.lab)}</span><ul>${futuro ? '<li class="t-mas">Todavía sin registros</li>' : fila(pri, pri.cum[i], pri.v[i]) + pl.slice(0, MAXT).map(x => fila(x, x.cum[i], x.v[i])).join('')}${!futuro && pl.length > MAXT ? `<li class="t-mas">y ${pl.length - MAXT} más</li>` : ''}${cmpV != null ? `<li class="t-cmp"><i></i><span>${esc(G.comp.nom)}</span><b class="num">${fmm(cmpV)}</b></li>` : ''}</ul><span class="t-pie">mm acumulados${G.mensual ? '' : ' al día'} · <em>+ lluvia ${G.mensual ? 'del mes' : 'del día'}</em></span>`;
  tip.hidden = false;
  const tw = tip.offsetWidth, izq = cx + 16 + tw > W ? cx - 16 - tw / 2 : cx + 16 + tw / 2;
  tip.style.left = Math.min(Math.max(izq, tw / 2 + 4), W - tw / 2 - 4) + 'px';
  tip.style.top = (m.t + 8) + 'px';
}
function clicGraf(e) {
  const t = e.target.closest && e.target.closest('.hit'); if (!t) return;
  const i = +t.dataset.i;
  if (G.modo === 'dia') { const x = G.datos[i]; if (x) seleccionar(x.pid); return; }
  const c = G.cub[i]; if (!c) return;
  if (c.nivel === 'mes') { S.periodo.tipo = 'mes'; S.periodo.ancla = c.a; }
  else { S.periodo.tipo = 'dia'; S.periodo.ancla = c.a; }
  $('#gTip').hidden = true; guardarUI(); refrescar();
}

/* ================= clima (Open-Meteo, cada 20 minutos) ================= */
const WX = { 0: ['Despejado', 'sol'], 1: ['Mayormente despejado', 'sol'], 2: ['Parcialmente nublado', 'nub-sol'], 3: ['Nublado', 'nube'], 45: ['Niebla', 'niebla'], 48: ['Niebla con escarcha', 'niebla'], 51: ['Llovizna débil', 'llovizna'], 53: ['Llovizna', 'llovizna'], 55: ['Llovizna intensa', 'llovizna'], 56: ['Llovizna helada', 'llovizna'], 57: ['Llovizna helada', 'llovizna'], 61: ['Lluvia débil', 'lluvia'], 63: ['Lluvia', 'lluvia'], 65: ['Lluvia fuerte', 'lluvia'], 66: ['Lluvia helada', 'lluvia'], 67: ['Lluvia helada', 'lluvia'], 71: ['Nevada débil', 'nieve'], 73: ['Nevada', 'nieve'], 75: ['Nevada fuerte', 'nieve'], 77: ['Granos de nieve', 'nieve'], 80: ['Chaparrones', 'lluvia'], 81: ['Chaparrones', 'lluvia'], 82: ['Chaparrones fuertes', 'lluvia'], 85: ['Chaparrones de nieve', 'nieve'], 86: ['Chaparrones de nieve', 'nieve'], 95: ['Tormenta', 'tormenta'], 96: ['Tormenta con granizo', 'tormenta'], 99: ['Tormenta con granizo', 'tormenta'] };
const wx = c => WX[c] || WX[3];
const icoWx = (code, dia = 1) => { let k = wx(code)[1]; if (!dia) { if (k === 'sol') k = 'luna'; if (k === 'nub-sol') k = 'nub-luna'; } return `<svg class="wx" aria-hidden="true"><use href="#w-${k}"/></svg>`; };
const rumbo = g => ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(((g % 360) + 360) % 360 / 45) % 8];
const CADA = 20 * 60e3;
const CL = { ts: 0, dato: null, lugar: '', pos: null, cargando: false };
/* el clima sigue al campo elegido en el mapa (con «Todos los campos», el centro de todos) */
/* centro de un grupo de campos: el centro de sus lotes y pluviómetros */
function centroCampos(cs) {
  const pts = cs.flatMap(c => c.lotes.flatMap(l => l.ring).concat(pluvs(c).map(p => [p.lng, p.lat])));
  const b = pts.length ? turf.bbox(turf.multiPoint(pts)) : null;
  return b ? { lat: (b[1] + b[3]) / 2, lng: (b[0] + b[2]) / 2 } : centro(cs[0]);
}
/* de dónde se toma el clima: este equipo, un campo fijo o el campo elegido en el mapa */
const LS_CLIMA = 'pluvia.climaDe';
const campoPor = id => DB.campos.find(c => c.id === id) || null;
let CLIMA_DE = (() => { try { return localStorage.getItem(LS_CLIMA); } catch (e) { return null; } })();
function climaDe() {
  const v = CLIMA_DE || (YO.estado === 'ok' ? 'yo' : 'mapa');
  if (v === 'yo') return YO.pos ? 'yo' : 'mapa';
  if (v !== 'mapa' && !campoPor(v)) return 'mapa';
  return v;
}
function posClima() {
  const de = climaDe();
  if (de === 'yo') return Promise.resolve({ ...YO.pos, fuente: 'equipo', nombre: YO.lugar || 'Este equipo' });
  if (de !== 'mapa') { const c = campoPor(de); return Promise.resolve({ ...centroCampos([c]), fuente: 'campo', nombre: c.nombre }); }
  const cs = camposVis();
  if (!cs.length) return Promise.resolve({ lat: -34.6, lng: -58.4, fuente: 'campo', nombre: 'Buenos Aires' });
  return Promise.resolve({ ...centroCampos(cs), fuente: 'campo', nombre: esTodos() ? 'Todos los campos' : cs[0].nombre });
}
async function clima() {
  if (CL.cargando) { CL.otra = true; return; }
  CL.cargando = true; CL.otra = false;
  try {
    const pos = await posClima();
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${pos.lat.toFixed(4)}&longitude=${pos.lng.toFixed(4)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&timezone=auto&forecast_days=7&wind_speed_unit=kmh`;
    const r = await fetch(u, { cache: 'no-store' });
    if (!r.ok) throw new Error('clima');
    const j = await r.json();
    if (!j.current || !j.daily) throw new Error('clima');
    CL.dato = j; CL.ts = Date.now();
    const mismo = CL.pos && Math.abs(CL.pos.lat - pos.lat) < .02 && Math.abs(CL.pos.lng - pos.lng) < .02;
    CL.pos = pos;
    if (pos.fuente !== 'gps') CL.lugar = pos.nombre;
    else if (!mismo || !CL.lugar) { CL.lugar = 'Mi ubicación'; nombreLugar(pos); }
    pintarClima();
  } catch (e) {
    if (!CL.dato) $('#clima').innerHTML = `<div class="c-err"><svg class="wx"><use href="#w-nube"/></svg><span>No se pudo obtener el clima.</span><button class="btn-s" data-act="climaref">Reintentar</button></div>`;
  }
  CL.cargando = false;
  if (CL.otra) { CL.otra = false; clima(); }
}
async function nombreLugar(pos) {
  try {
    const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${pos.lat}&longitude=${pos.lng}&localityLanguage=es`);
    const j = await r.json();
    const n = [j.city || j.locality, j.principalSubdivision].filter(Boolean).join(', ');
    if (n) { CL.lugar = n; const b = $('#cLugar'); if (b) b.textContent = n; }
  } catch (e) { /* queda «Mi ubicación» */ }
}
function pintarClima() {
  const d = CL.dato; if (!d) return;
  const cu = d.current, dl = d.daily;
  $('#clima').classList.toggle('ver-pron', !!S.verPron);
  $('#clima').innerHTML = `
  <div class="c-loc c-yo" id="cYo">${htmlYo()}</div>
  <div class="c-now" id="cAct">${fxAhora(cu)}<div class="c-temp num">${Math.round(cu.temperature_2m)}°</div><div class="c-desc"><b>${wx(cu.weather_code)[0]}</b><small class="num">Mín ${Math.round(dl.temperature_2m_min[0])}° - Máx ${Math.round(dl.temperature_2m_max[0])}°</small><small class="num">Sensación ${Math.round(cu.apparent_temperature)}°</small></div></div>
  <div class="c-viento">${fxViento(cu)}<div class="v-datos"><span class="v-tit"><svg><use href="#i-wind"/></svg>Viento</span><dl><dt>Viento</dt><dd class="num">${Math.round(cu.wind_speed_10m)} km/h</dd><dt>Ráfagas</dt><dd class="num">${Math.round(cu.wind_gusts_10m ?? cu.wind_speed_10m)} km/h</dd><dt>Dirección</dt><dd class="num">${Math.round(((cu.wind_direction_10m % 360) + 360) % 360)}° ${rumbo16(cu.wind_direction_10m)}</dd></dl></div>${brujula(cu.wind_direction_10m, cu.wind_speed_10m)}</div>
  <div class="c-det">${fxDet(cu)}<span><svg><use href="#i-drop"/></svg>Humedad</span><b class="num">${Math.round(cu.relative_humidity_2m)} %</b><span><svg><use href="#i-gauge"/></svg>Presión</span><b class="num">${Math.round(cu.surface_pressure)} hPa</b><span><svg><use href="#i-drop"/></svg>Lluvia hoy</span><b class="num">${fmm(dl.precipitation_sum[0])} mm · ${dl.precipitation_probability_max[0] ?? 0} %</b></div>
  <button type="button" class="c-pron-btn" data-act="pronostico" aria-expanded="${!!S.verPron}"><span>${S.verPron ? 'Ocultar el pronóstico extendido' : 'Pronóstico extendido · 7 días'}</span><svg class="${S.verPron ? 'arriba' : ''}"><use href="#i-chd"/></svg></button>
  <div class="c-sem">${fxSem(dl)}${dl.time.slice(0, 7).map((t, i) => { const f = parse(t); return `<div class="d${i === 0 ? ' ah' : ''}" title="${esc(cap(txFecha(t)))}: ${esc(wx(dl.weather_code[i])[0])}"><span>${i === 0 ? 'Hoy' : `${cap(D3[f.getDay()])} ${f.getDate()}`}</span>${icoWx(dl.weather_code[i], 1)}<b class="num">${Math.round(dl.temperature_2m_max[i])}° <small>${Math.round(dl.temperature_2m_min[i])}°</small></b><em class="num">${dl.precipitation_sum[i] >= .1 ? fmm(dl.precipitation_sum[i]) + ' mm' : ''}</em></div>`; }).join('')}</div>`;
  tickClima();
}
/* ---------- fondos animados de la franja del clima (solo CSS: transform y opacidad) ---------- */
const rnd = (a, b) => a + Math.random() * (b - a);
const f1 = n => n.toFixed(1);
const capaFx = (cls, html) => `<div class="fx ${cls}" aria-hidden="true">${html}</div>`;
function fxNubes(n, op) {
  return Array.from({ length: n }, (_, i) => `<i class="fx-nube" style="--x:${f1(rnd(-30, 80))}%;--y:${f1(rnd(-35, 35))}%;--w:${f1(rnd(90, 160))}px;--o:${op};--t:${f1(rnd(38, 70))}s;--r:-${f1(rnd(0, 60))}s"></i>`).join('');
}
function fxLluvia(n, largo, sesgo, rapido) {
  return `<div class="fx-cae" style="--sesgo:${f1(sesgo)}deg">${Array.from({ length: n }, () => `<i class="fx-gota" style="--x:${f1(rnd(-10, 110))}%;--l:${f1(rnd(largo * .7, largo * 1.3))}px;--t:${f1(rnd(rapido * .8, rapido * 1.25))}s;--r:-${f1(rnd(0, 2))}s;--o:${f1(rnd(.25, .6))}"></i>`).join('')}</div>`;
}
function fxVidrio(n) {
  return Array.from({ length: n }, () => `<i class="fx-perla" style="--x:${f1(rnd(2, 98))}%;--y:${f1(rnd(5, 90))}%;--s:${f1(rnd(2, 5))}px;--t:${f1(rnd(7, 16))}s;--r:-${f1(rnd(0, 16))}s"></i>`).join('');
}
function fxNieve(n) {
  return Array.from({ length: n }, () => `<i class="fx-copo" style="--x:${f1(rnd(0, 100))}%;--s:${f1(rnd(2, 4))}px;--t:${f1(rnd(5, 9))}s;--r:-${f1(rnd(0, 9))}s;--d:${f1(rnd(-14, 14))}px"></i>`).join('');
}
function fxEstrellas(n) {
  return Array.from({ length: n }, () => `<i class="fx-estrella" style="--x:${f1(rnd(2, 98))}%;--y:${f1(rnd(5, 95))}%;--t:${f1(rnd(2.5, 6))}s;--r:-${f1(rnd(0, 6))}s"></i>`).join('');
}
/* inclinación de la lluvia según el viento (componente este-oeste) */
function sesgoViento(cu) {
  const hacia = ((+cu.wind_direction_10m || 0) + 180) * Math.PI / 180;
  return Math.max(-24, Math.min(24, -Math.sin(hacia) * (+cu.wind_speed_10m || 0) * .9));
}
/* clima actual: foto real según el tiempo (Unsplash, licencia libre) con efectos encima */
const FOTO = {
  sol: '1754764979352-ed7ce14dc545', 'nub-sol': '1751398695966-6d04816633b6', nube: '1560928863-e140ee0fc733',
  llovizna: '1560928863-e140ee0fc733', lluvia: '1754215624552-41ff8ad1819b', tormenta: '1516490981167-dc990a242afe',
  niebla: '1649530750638-c99f6a623bd5', nieve: '1768215241564-cee8a532c772',
  'sol-noche': '1768467040818-3594e3f7ef4f', 'nub-sol-noche': '1572183038168-fd699d68dbc4'
};
const urlFoto = id => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=760&h=240&q=62`;
function fxAhora(cu) {
  const k = wx(cu.weather_code)[1], dia = !!cu.is_day, sg = sesgoViento(cu);
  const id = (!dia && FOTO[k + '-noche']) || FOTO[k] || FOTO.nube;
  let h = `<i class="fx-foto" style="background-image:url('${urlFoto(id)}')"></i>`;
  if (k === 'sol' && dia) h += '<i class="fx-destello"></i>';
  else if (k === 'sol' || (k === 'nub-sol' && !dia)) h += fxEstrellas(10);
  else if (k === 'niebla') h += '<i class="fx-banda" style="--y:30%;--t:22s"></i><i class="fx-banda" style="--y:62%;--t:28s;--r:-10s"></i>';
  else if (k === 'llovizna') h += fxLluvia(22, 10, sg, 1.1) + fxVidrio(10);
  else if (k === 'lluvia') h += fxLluvia(40, 18, sg, .7) + fxVidrio(14);
  else if (k === 'tormenta') h += '<i class="fx-rayo"></i>' + fxLluvia(46, 20, sg, .55) + fxVidrio(14);
  else if (k === 'nieve') h += fxNieve(26);
  return capaFx(`fx-cielo cielo-${k}${dia ? ' cielo-dia' : ' cielo-noche'}`, h + '<i class="fx-velo"></i>');
}
function fxViento(cu) {
  const v = +cu.wind_speed_10m || 0, hacia = ((+cu.wind_direction_10m || 0) + 180) % 360;
  const t = Math.max(1.1, 5.5 - v / 9), n = Math.round(Math.min(16, 6 + v / 4));
  const ls = Array.from({ length: n }, () => `<i class="fx-raya" style="--y:${f1(rnd(4, 96))}%;--l:${f1(rnd(26, 70))}px;--t:${f1(rnd(t * .75, t * 1.3))}s;--r:-${f1(rnd(0, t * 1.3))}s;--o:${f1(rnd(.18, .45))}"></i>`).join('');
  return capaFx('fx-viento', `<div class="fx-giro" style="--ang:${hacia - 90}deg">${ls}</div>`);
}
function fxDet(cu) {
  const n = Math.round(Math.max(3, (+cu.relative_humidity_2m || 0) / 9));
  return capaFx('fx-det', fxVidrio(n));
}
function fxSem(dl) {
  const llueve = dl.precipitation_sum.slice(0, 7).some(x => x >= .1);
  return capaFx('fx-sem', fxNubes(3, .09) + (llueve ? fxLluvia(14, 10, -6, 1.6) : ''));
}
const RUMBOS = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
const rumboLargo = g => `del ${RUMBOS[Math.round((((g % 360) + 360) % 360) / 45) % 8]}`;
/* brújula: la aguja apunta hacia donde sopla; la cola queda del lado de donde viene */
const R16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
const rumbo16 = g => R16[Math.round((((+g || 0) % 360) + 360) % 360 / 22.5) % 16];
/* brújula al estilo de la app Clima de Apple: el punto marca de dónde viene, la flecha hacia dónde va */
function brujula(g, vel) {
  const d = ((+g || 0) % 360 + 360) % 360;
  const pt = (ang, r) => [50 + r * Math.sin(ang * Math.PI / 180), 50 - r * Math.cos(ang * Math.PI / 180)].map(v => v.toFixed(2));
  const marcas = Array.from({ length: 72 }, (_, i) => i * 5).filter(a => a % 90 > 8 && a % 90 < 82).map(a => { const m = a % 30 === 0, [x1, y1] = pt(a, m ? 39 : 41), [x2, y2] = pt(a, 46); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${m ? ' class="b-may"' : ''}/>`; }).join('');
  const letra = (t, a) => { const [x, y] = pt(a, 43); return `<text x="${x}" y="${(+y + 2.6).toFixed(2)}" class="b-l">${t}</text>`; };
  return `<svg class="brujula" viewBox="0 0 100 100" role="img" aria-label="Viento ${rumboLargo(d)}, ${Math.round(d)} grados"><g class="b-marcas">${marcas}</g>${letra('N', 0)}${letra('E', 90)}${letra('S', 180)}${letra('O', 270)}<g transform="rotate(${Math.round(d)} 50 50)" class="b-flecha"><line x1="50" y1="11" x2="50" y2="87.5"/><path d="M43.5 82 50 89.5 56.5 82"/><circle cx="50" cy="11" r="4"/></g><circle cx="50" cy="50" r="25" class="b-disco"/><text x="50" y="51" class="b-vel">${Math.round(+vel || 0)}</text><text x="50" y="62" class="b-uni">km/h</text></svg>`;
}
/* ubicación del equipo: ciudad, y lote o distancia al campo */
const YO = { pos: null, lugar: '', estado: 'nada' };
function detalleYo() {
  const cs = DB.campos, pt = { lat: YO.pos.lat, lng: YO.pos.lng };
  for (const c of cs) { const l = loteDe(c, pt); if (l) return `en el lote ${l.nombre} de ${c.nombre}`; }
  if (!cs.length) return '';
  let mejor = null, dm = Infinity;
  cs.forEach(c => { const k = centro(c), x = distM([pt.lng, pt.lat], [k.lng, k.lat]); if (x < dm) { dm = x; mejor = c; } });
  return `a ${dm < 1000 ? nf0.format(dm) + ' m' : nf1.format(Math.round(dm / 100) / 10) + ' km'} de ${mejor.nombre}`;
}
const fCoord = k => `${k.lat.toFixed(4).replace('.', ',')}°, ${k.lng.toFixed(4).replace('.', ',')}°`;
function htmlYo() {
  const de = climaDe();
  let ico = 'i-pin', eti, nom, det, viva = false;
  if (de === 'yo') { ico = 'i-loc'; viva = true; eti = 'Este equipo'; nom = YO.lugar || 'Tu ubicación'; det = detalleYo(); }
  else if (de !== 'mapa') { const c = campoPor(de); eti = 'Campo'; nom = c.nombre; det = `${fha(haLotes(c))} ha · ${fCoord(centroCampos([c]))}`; }
  else {
    const cs = camposVis();
    eti = 'Campo del mapa'; nom = !cs.length ? 'Sin campos' : esTodos() ? 'Todos los campos' : cs[0].nombre;
    det = cs.length ? `${fha(cs.reduce((s, c) => s + haLotes(c), 0))} ha · ${fCoord(centroCampos(cs))}` : '';
    if (CLIMA_DE === 'yo' && YO.estado === 'buscando') det = 'Buscando la ubicación del equipo…';
    if (CLIMA_DE === 'yo' && YO.estado === 'denegado') det = 'Ubicación del equipo bloqueada en el navegador';
  }
  return `<button type="button" class="c-ubi${viva ? ' viva' : ''}" data-act="climaDe" aria-label="Elegir de dónde se muestra el clima"><svg class="u-ico"><use href="#${ico}"/></svg><span><small class="eti">${esc(eti)}</small><b>${esc(nom)}</b><small>${esc(det)}</small></span><svg class="u-cambiar"><use href="#i-chd"/></svg></button>`;
}
function menuClimaDe(b) {
  const de = climaDe(), fijo = CLIMA_DE;
  const yoSub = YO.estado === 'ok' ? esc(YO.lugar || 'ubicación actual') : YO.estado === 'denegado' ? 'bloqueada en el navegador' : 'usa la ubicación del navegador';
  abrirPop(b, `<div class="op-g"><span class="eti">Ver el clima de</span>${op('climaSel', 'yo', 'Este equipo', yoSub, de === 'yo')}${op('climaSel', 'mapa', 'Campo del mapa', 'sigue al campo elegido en el mapa', de === 'mapa' && fijo !== 'yo')}</div>${DB.campos.length ? `<div class="op-g"><span class="eti">Campos</span>${DB.campos.map(c => op('climaSel', c.id, esc(c.nombre), `${fha(haLotes(c))} ha`, de === c.id)).join('')}</div>` : ''}`);
}
function elegirClimaDe(v) {
  CLIMA_DE = v; try { localStorage.setItem(LS_CLIMA, v); } catch (e) { /* sin almacenamiento */ }
  cerrarPop();
  if (v === 'yo' && YO.estado !== 'ok') buscarYo();
  pintarYo(); clima();
}
function pintarYo() { const el = $('#cYo'); if (el) el.innerHTML = htmlYo(); }
function buscarYo() {
  if (!navigator.geolocation) return;
  YO.estado = YO.pos ? 'ok' : 'buscando'; pintarYo();
  navigator.geolocation.getCurrentPosition(async p => {
    const nueva = { lat: p.coords.latitude, lng: p.coords.longitude };
    const movio = !YO.pos || distM([YO.pos.lng, YO.pos.lat], [nueva.lng, nueva.lat]) > 500;
    YO.pos = nueva; YO.estado = 'ok'; S.geo = nueva; pintarYo();
    if (movio) setTimeout(revisarAlertas, 800);
    if (climaDe() === 'yo' && (movio || !CL.pos || CL.pos.fuente !== 'equipo')) clima();
    if (movio || !YO.lugar) {
      try {
        const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${nueva.lat}&longitude=${nueva.lng}&localityLanguage=es`);
        const j = await r.json(); YO.lugar = [j.city || j.locality, j.principalSubdivision].filter(Boolean).join(', ');
      } catch (e) { YO.lugar = fCoord(nueva); }
      pintarYo(); if (climaDe() === 'yo' && CL.dato) { CL.lugar = YO.lugar; }
    }
  }, err => { YO.estado = err && err.code === 1 ? 'denegado' : (YO.pos ? 'ok' : 'nada'); pintarYo(); }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60e3 });
}
async function iniciarYo() {
  if (!navigator.geolocation) return;
  try { const pm = await navigator.permissions.query({ name: 'geolocation' }); if (pm.state === 'granted') buscarYo(); else if (pm.state === 'denied') { YO.estado = 'denegado'; pintarYo(); } } catch (e) { /* sin consulta de permisos: se espera el botón */ }
}
setInterval(() => { if (YO.estado === 'ok') buscarYo(); }, CADA);
function tickClima() {
  const el = $('#cAct'); if (!el || !CL.ts) return;
  const min = Math.floor((Date.now() - CL.ts) / 60e3), rest = Math.max(0, Math.ceil((CL.ts + CADA - Date.now()) / 60e3));
  el.title = `Clima ${min < 1 ? 'actualizado recién' : `actualizado hace ${min} min`} · próxima actualización en ${rest} min`;
}
setInterval(tickClima, 30e3);
setInterval(() => { clima(); if (S.sat !== 'none') capaSatelite(); }, CADA);
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - CL.ts > CADA) clima(); });

/* ================= KML / KMZ ================= */
const coords = t => String(t || '').replace(/\s*,\s*/g, ',').trim().split(/\s+/).map(s => s.split(',').map(Number)).filter(a => a.length >= 2 && isFinite(a[0]) && isFinite(a[1])).map(a => [+a[0].toFixed(7), +a[1].toFixed(7)]);
const cerrar = r => { const a = r[0], b = r[r.length - 1]; return (a[0] === b[0] && a[1] === b[1]) ? r : [...r, a]; };
function leerKML(txt, archivo) {
  const x = new DOMParser().parseFromString(txt, 'application/xml');
  if (x.getElementsByTagName('parsererror').length) throw new Error(`${archivo}: no es un KML válido`);
  const T = (el, n) => Array.from(el.getElementsByTagNameNS('*', n));
  const hijo = (el, n) => Array.from(el.children).find(e => e.localName === n);
  const doc = T(x, 'Document')[0];
  const nombre = limpiarNombre(((doc && hijo(doc, 'name')?.textContent) || '').trim() || archivo);
  let lotes = [];
  const pts = [], lineas = [];
  const dentroDe = (el, n) => { for (let e = el.parentElement; e; e = e.parentElement) if (e.localName === n) return true; return false; };
  T(x, 'Placemark').forEach(pm => {
    let nm = (hijo(pm, 'name')?.textContent || '').trim();
    if (!nm) { const sd = T(pm, 'SimpleData').concat(T(pm, 'Data')).find(e => /lote|nombre|name|^id$/i.test(e.getAttribute('name') || '')); if (sd) nm = sd.textContent.trim(); }
    const polys = T(pm, 'Polygon');
    polys.forEach((pg, i) => {
      const ob = T(pg, 'outerBoundaryIs')[0], co = T(ob || pg, 'coordinates')[0];
      const r = coords(co && co.textContent);
      if (r.length >= 3) { const ring = cerrar(r); if (ring.length >= 4) lotes.push({ id: uid(), nombre: (nm || String(lotes.length + 1)) + (polys.length > 1 ? ` (${i + 1})` : ''), ring }); }
    });
    T(pm, 'LinearRing').filter(lr => !dentroDe(lr, 'Polygon')).forEach(lr => { const r = coords(T(lr, 'coordinates')[0]?.textContent); if (r.length >= 3) lotes.push({ id: uid(), nombre: nm || String(lotes.length + 1), ring: cerrar(r) }); });
    T(pm, 'LineString').forEach(lsn => {
      const r = coords(T(lsn, 'coordinates')[0]?.textContent);
      if (r.length >= 4 && distM(r[0], r[r.length - 1]) < 50) lotes.push({ id: uid(), nombre: nm || String(lotes.length + 1), ring: cerrar(r) });
      else if (r.length >= 2) lineas.push(r);
    });
    T(pm, 'Point').forEach(pt => { const r = coords(T(pt, 'coordinates')[0]?.textContent); if (r[0]) pts.push({ nombre: nm || `Pluviómetro ${pts.length + 1}`, lng: r[0][0], lat: r[0][1] }); });
  });
  // un polígono que contiene a otros lotes es el perímetro del campo, no un lote
  let perimetro = [];
  if (lotes.length >= 3) {
    const fs = lotes.map(l => seguro(() => turf.polygon([l.ring]))), ar = fs.map(f => f ? turf.area(f) : 0);
    const per = new Set();
    lotes.forEach((l, i) => {
      if (!fs[i]) return;
      let n = 0;
      lotes.forEach((o, j) => { if (i !== j && fs[j] && ar[j] < ar[i] * .8 && seguro(() => turf.booleanPointInPolygon(puntoInterior(fs[j]), fs[i]))) n++; });
      if (n >= 2) per.add(i);
    });
    perimetro = [...per].map(i => lotes[i].ring);
    lotes = lotes.filter((l, i) => !per.has(i));
  }
  if (!lotes.length && !pts.length) throw new Error(`${archivo}: no tiene lotes (polígonos) ni puntos`);
  return { nombre, lotes, pts, perimetro, lineas };
}
function aplicarKML(res) {
  const habiaDemo = DB.campos.some(c => c.demo);
  quitarDemo();
  let c = DB.campos.find(x => x.nombre.toLowerCase() === res.nombre.toLowerCase());
  if (c && res.lotes.length) { c.lotes = res.lotes; c.perimetro = res.perimetro; c.lineas = res.lineas; }
  else if (!c) {
    if (!res.lotes.length) throw new Error(`${res.nombre}: el KML solo tiene puntos; importá primero el de los lotes`);
    c = { id: uid(), nombre: res.nombre, lotes: res.lotes, perimetro: res.perimetro, lineas: res.lineas }; DB.campos.push(c);
  }
  let nuevos = 0;
  res.pts.forEach(pt => {
    if (!DB.pluvios.some(p => p.campoId === c.id && distM([p.lng, p.lat], [pt.lng, pt.lat]) < 15)) { DB.pluvios.push({ id: uid(), campoId: c.id, nombre: pt.nombre.slice(0, 40), lat: pt.lat, lng: pt.lng, area: null }); nuevos++; }
  });
  S.campoId = c.id; S.sel = null; geoVer++; regVer++;
  return { c, nuevos, habiaDemo };
}
async function importarArchivos(files) {
  if (!esAdmin()) { toast('Solo un administrador puede importar campos', 'err'); return; }
  let ultimo = null;
  for (const f of files) {
    try {
      if (/\.json$/i.test(f.name)) { await restaurar(f); continue; }
      let txt;
      if (/\.kmz$/i.test(f.name)) {
        const z = await JSZip.loadAsync(f);
        const k = Object.values(z.files).find(e => /\.kml$/i.test(e.name));
        if (!k) throw new Error(`${f.name}: el KMZ no contiene un KML`);
        txt = await k.async('string');
      } else if (/\.kml$/i.test(f.name)) txt = await f.text();
      else throw new Error(`${f.name}: formato no admitido (usá KML o KMZ)`);
      ultimo = aplicarKML(leerKML(txt, f.name));
      toast(`${ultimo.c.nombre}: ${ultimo.c.lotes.length} lotes${ultimo.c.perimetro.length ? ', perímetro' : ''}${ultimo.c.lineas.length ? `, ${ultimo.c.lineas.length} caminos o líneas` : ''}${ultimo.nuevos ? ` y ${ultimo.nuevos} pluviómetros` : ''} importados`, 'ok');
    } catch (e) { toast(e.message || 'No se pudo leer el archivo', 'err'); }
  }
  if (ultimo) {
    guardar(); guardarUI(); refrescar(); ajustar();
    if (!pluvs(ultimo.c).length) setTimeout(() => toast('Ahora tocá «Agregar pluviómetro» para ubicarlos en el mapa'), 3400);
  }
}
async function restaurar(f) {
  const j = norm(JSON.parse(await f.text()));
  if (!j.campos.length) throw new Error('La copia no tiene campos');
  if (!await confirmar('Restaurar copia', `Se reemplazan todos los datos actuales por ${j.campos.length} campos y ${j.registros.length} registros de la copia.`, 'Restaurar', false)) return;
  const rev = DB.rev; DB = j; DB.rev = rev; S.campoId = DB.campos[0].id; S.sel = null; geoVer++; regVer++;
  guardar(); refrescar(); ajustar(); toast('Copia restaurada', 'ok');
}
function descargar(nombre, txt, tipo) {
  const u = URL.createObjectURL(new Blob([txt], { type: tipo }));
  const a = document.createElement('a'); a.href = u; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 3000);
}
function exportarCSV() {
  const pp = new Map(DB.pluvios.map(p => [p.id, p])), cc = new Map(DB.campos.map(c => [c.id, c]));
  const q = s => `"${String(s).replace(/"/g, '""')}"`;
  const filas = DB.registros.slice().sort((a, b) => a.fecha.localeCompare(b.fecha)).map(r => { const p = pp.get(r.pluvioId); const c = p && cc.get(p.campoId); return [r.fecha, q(c ? c.nombre : ''), q(p ? p.nombre : ''), String(r.mm).replace('.', ','), q(r.obs)].join(';'); });
  descargar(`lluvias-${hoy()}.csv`, '﻿' + ['fecha;campo;pluviometro;mm;observacion', ...filas].join('\r\n'), 'text/csv;charset=utf-8');
}

/* ================= popovers, calendario, modal, aviso ================= */
let popAnchor = null, CAL = null;
function abrirPop(anchor, html) { const p = $('#pop'); p.innerHTML = html; p.hidden = false; popAnchor = anchor; posPop(); }
function posPop() {
  const p = $('#pop'); if (p.hidden || !popAnchor || !popAnchor.isConnected) return;
  const r = popAnchor.getBoundingClientRect(), pw = p.offsetWidth, ph = p.offsetHeight;
  let x = r.left, y = r.bottom + 6;
  if (x + pw > innerWidth - 8) x = innerWidth - pw - 8;
  if (x < 8) x = 8;
  if (y + ph > innerHeight - 8) y = Math.max(8, r.top - ph - 6);
  p.style.left = x + 'px'; p.style.top = y + 'px';
}
function cerrarPop() { $('#pop').hidden = true; popAnchor = null; CAL = null; }
document.addEventListener('pointerdown', e => {
  const p = $('#pop'); if (p.hidden) return;
  if (p.contains(e.target) || (popAnchor && popAnchor.contains(e.target))) return;
  cerrarPop();
}, true);
window.addEventListener('resize', () => { posPop(); });
// al desplazarse dentro del propio menú no se recalcula su posición ni su tamaño
document.addEventListener('scroll', e => { const p = $('#pop'); if (p && (e.target === p || p.contains(e.target))) return; posPop(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden && $('.usr-pan')) { $('#modal').hidden = true; return; } if (e.key === 'Escape') { if (V3.abierta && $('#pop').hidden) { if ($('#v3d').classList.contains('v3d-max')) { maxV3(); return; } if (!document.fullscreenElement) cerrarV3(); return; } if (!$('#pop').hidden) cerrarPop(); else if (S.tool) salirHerr(); else if (S.sel) cerrarFicha(); } });

function abrirCal(anchor, o) {
  CAL = { ...o, vista: parse(o.valor || o.desde || hoy()), ini: null, anchor };
  CAL.vista.setDate(1); pintarCal();
}
function diasLluvia(y, m) {
  const s = new Set(), pre = `${y}-${pad(m + 1)}`;
  camposVis().flatMap(c => pluvs(c)).forEach(p => { const mp = idx().get(p.id); if (mp) for (const [f, v] of mp) if (v > 0 && f.startsWith(pre)) s.add(f); });
  return s;
}
function pintarCal() {
  const v = CAL.vista, y = v.getFullYear(), m = v.getMonth();
  const off = (new Date(y, m, 1).getDay() + 6) % 7, nd = new Date(y, m + 1, 0).getDate(), ll = diasLluvia(y, m), h = hoy();
  let cel = ''; for (let i = 0; i < off; i++) cel += '<span></span>';
  for (let d = 1; d <= nd; d++) {
    const f = `${y}-${pad(m + 1)}-${pad(d)}`;
    let cl = f === h ? ' hoy' : '';
    if (CAL.modo === 'rango') {
      const a = CAL.ini || CAL.desde, b = CAL.ini ? null : CAL.hasta;
      if (a && b && f > a && f < b) cl += ' rng';
      if (f === a || f === b) cl += ' sel';
    } else if (f === CAL.valor) cl += ' sel';
    if (f > h) cl += ' fut';
    cel += `<button type="button" class="cd${cl}" data-act="caldia" data-v="${f}"${CAL.max && f > CAL.max ? ' disabled' : ''}>${d}${ll.has(f) ? '<i></i>' : ''}</button>`;
  }
  abrirPop(CAL.anchor, `<div class="cal"><div class="cal-c"><button type="button" class="ico" data-act="calmes" data-v="-1" aria-label="Mes anterior"><svg><use href="#i-chl"/></svg></button><b>${cap(MES[m])} ${y}</b><button type="button" class="ico" data-act="calmes" data-v="1" aria-label="Mes siguiente"><svg><use href="#i-chr"/></svg></button></div><div class="cal-s">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<span>${x}</span>`).join('')}</div><div class="cal-g">${cel}</div><div class="cal-p">${CAL.modo === 'rango' ? `<span>${CAL.ini ? 'Elegí la fecha final' : 'Elegí la fecha inicial'}</span>` : '<span><i></i>día con lluvia</span>'}<button type="button" class="lnk" data-act="caldia" data-v="${h}">Hoy</button></div></div>`);
}
function popAnios(anchor) {
  const ys = DB.registros.map(r => +r.fecha.slice(0, 4)); const ya = new Date().getFullYear();
  const min = Math.min(ya - 2, ...ys), act = parse(S.periodo.ancla).getFullYear();
  let b = ''; for (let y = ya; y >= min; y--) b += `<button type="button" class="${y === act ? 'on' : ''}" data-act="anio" data-v="${y}">${y}</button>`;
  abrirPop(anchor, `<div class="anios">${b}</div>`);
}
function modal(html) {
  return new Promise(res => {
    const m = $('#modal'), box = m.firstElementChild; box.innerHTML = html; m.hidden = false;
    let hecho = false;
    const fin = v => { if (hecho) return; hecho = true; m.hidden = true; m.onclick = null; document.removeEventListener('keydown', k, true); res(v); };
    const k = e => { if (e.key === 'Escape') { e.stopPropagation(); fin(null); } };
    document.addEventListener('keydown', k, true);
    m.onclick = e => { if (e.target === m) return fin(null); const b = e.target.closest('[data-m]'); if (!b) return; if (b.dataset.m === 'ok') { const i = box.querySelector('input'); fin(i ? i.value : true); } else fin(null); };
    const f = box.querySelector('form'); if (f) f.onsubmit = e => { e.preventDefault(); fin(box.querySelector('input').value); };
    setTimeout(() => (box.querySelector('input') || box.querySelector('[data-m=ok]'))?.focus(), 30);
  });
}
const confirmar = (t, x, ok = 'Eliminar', peligro = true) => modal(`<h3>${esc(t)}</h3><p>${esc(x)}</p><div class="m-b"><button class="btn-s" data-m="no">Cancelar</button><button class="btn-p${peligro ? ' peligro' : ''}" data-m="ok">${esc(ok)}</button></div>`).then(v => v === true);
const pedirTexto = (t, lab, val, tipo = 'text', nota = '') => modal(`<form><h3>${esc(t)}</h3>${nota ? `<p>${esc(nota)}</p>` : ''}<div class="fld"><label class="eti" for="mIn">${esc(lab)}</label><input id="mIn" class="in" type="${tipo === 'password' ? 'password' : 'text'}" value="${esc(val)}" autocomplete="off" maxlength="60"></div><div class="m-b"><button type="button" class="btn-s" data-m="no">Cancelar</button><button type="submit" class="btn-p" data-m="ok">Aceptar</button></div></form>`).then(v => (v === null || v === true) ? null : String(v).trim());
let tToast = null;
function toast(msg, tipo = '') {
  const t = $('#toast');
  t.className = 'toast glass ' + tipo;
  t.innerHTML = `<svg><use href="#i-${tipo === 'err' ? 'x' : tipo === 'ok' ? 'check' : 'drop'}"/></svg><span>${esc(msg)}</span>`;
  t.hidden = false; clearTimeout(tToast); tToast = setTimeout(() => { t.hidden = true; }, 3400);
}

/* ================= acciones ================= */
const op = (act, v, titulo, sub, on, extra = '') => `<div class="op-fila"><button class="op${on ? ' on' : ''}" data-act="${act}" data-v="${esc(v)}"><span><b>${titulo}</b>${sub ? `<small>${sub}</small>` : ''}</span><svg class="ck"><use href="#i-check"/></svg></button>${extra}</div>`;
const A = {
  ptipo: b => setTipo(b.dataset.v),
  pprev: () => mover(-1), pnext: () => mover(1),
  pcal: b => {
    const t = S.periodo.tipo;
    if (t === 'anio') return popAnios(b);
    if (t === 'rango') return abrirCal(b, { modo: 'rango', desde: S.periodo.desde, hasta: S.periodo.hasta, onPick: (x, y) => { S.periodo.desde = x; S.periodo.hasta = y; refrescar(); } });
    abrirCal(b, { valor: S.periodo.ancla, onPick: f => { S.periodo.ancla = f; refrescar(); } });
  },
  anio: b => { S.periodo.ancla = `${b.dataset.v}-01-01`; cerrarPop(); refrescar(); },
  caldia: b => {
    if (!CAL) return; const f = b.dataset.v;
    if (CAL.max && f > CAL.max) return;
    if (CAL.modo === 'rango') {
      if (!CAL.ini) { CAL.ini = f; CAL.vista = parse(f); CAL.vista.setDate(1); return pintarCal(); }
      const x = CAL.ini < f ? CAL.ini : f, y = CAL.ini < f ? f : CAL.ini, cb = CAL.onPick; cerrarPop(); return cb(x, y);
    }
    const cb = CAL.onPick; cerrarPop(); cb(f);
  },
  calmes: b => { if (!CAL) return; CAL.vista = new Date(CAL.vista.getFullYear(), CAL.vista.getMonth() + +b.dataset.v, 1); pintarCal(); },
  campos: b => {
    const lista = DB.campos.map(c => op('campo', c.id, esc(c.nombre), `${fha(haLotes(c))} ha`, !esTodos() && c.id === S.campoId,
      S.edit ? `<button class="ico sm" data-act="cren" data-v="${esc(c.id)}" aria-label="Renombrar"><svg><use href="#i-edit"/></svg></button><button class="ico sm" data-act="cdel" data-v="${esc(c.id)}" aria-label="Eliminar campo"><svg><use href="#i-trash"/></svg></button>` : '')).join('');
    const todos = DB.campos.length > 1 ? op('campo', TODOS, 'Todos los campos', `${fha(DB.campos.reduce((n, c) => n + haLotes(c), 0))} ha`, esTodos()) : '';
    abrirPop(b, `<div class="op-g"><span class="eti">Campos</span>${todos}${lista}</div>${esAdmin() ? `<div class=\"pie-pop\"><button class=\"lnk\" data-act=\"importar\">Importar otro campo (KML o KMZ)</button></div>` : ''}`);
  },
  campo: b => { S.campoId = b.dataset.v; S.sel = null; S.rankTodos = false; S.gFoco = null; cerrarPop(); salirHerr(); guardarUI(); refrescar(); ajustar(); clima(); },
  cren: async b => { const c = DB.campos.find(x => x.id === b.dataset.v); cerrarPop(); const n = await pedirTexto('Renombrar campo', 'Nombre', c.nombre); if (n) { c.nombre = n; guardar(); refrescar(); } },
  cdel: async b => {
    const c = DB.campos.find(x => x.id === b.dataset.v); cerrarPop();
    if (!await confirmar('Eliminar campo', `Se eliminan ${c.nombre}, sus ${pluvs(c).length} pluviómetros y todos sus registros de lluvia.`)) return;
    const pids = new Set(pluvs(c).map(p => p.id));
    DB.borrados.push(c.id, ...pids, ...DB.registros.filter(r => pids.has(r.pluvioId)).map(r => r.id));
    DB.campos = DB.campos.filter(x => x.id !== c.id); DB.pluvios = DB.pluvios.filter(p => !pids.has(p.id)); DB.registros = DB.registros.filter(r => !pids.has(r.pluvioId));
    S.campoId = DB.campos[0]?.id || null; S.sel = null; geoVer++; regVer++; guardar(); guardarUI(); refrescar(); ajustar();
  },
  serie: b => {
    const lista = camposVis().flatMap(c => pluvs(c).map(p => op('serieop', p.id, esc(p.nombre), `${esTodos() ? esc(c.nombre) + ' · ' : ''}${fha(sectores(c).por[p.id]?.ha)} ha`, S.serie === p.id))).join('');
    abrirPop(b, `<div class="op-g"><span class="eti">Serie del gráfico</span>${op('serieop', 'campo', esTodos() ? 'Promedio ponderado de todos' : 'Promedio ponderado del campo', 'cada pluviómetro pesa según su área', S.serie === 'campo')}${lista}</div>`);
  },
  serieop: b => { S.serie = b.dataset.v; cerrarPop(); renderEstad(); },
  centrar: () => { cerrarPop(); ajustar(); },
  capas: b => { if (!esAdmin()) { toast('Solo un administrador puede cambiar las capas', 'err'); return; } A._capas(b); },
  _capas: b => abrirPop(b, `<div class="op-g"><span class="eti">Colorear según la lluvia del período</span>${op('capa', 'radio', 'Mapa de lluvia por radio', 'cada pluviómetro cubre su radio, con transición suave', S.capa === 'radio')}${op('capa', 'isoyetas', 'Isoyetas interpoladas', 'curvas de igual lluvia entre pluviómetros', S.capa === 'isoyetas')}${op('capa', 'sectores', 'Área de cada pluviómetro', 'polígonos por cercanía, recortados por lote', S.capa === 'sectores')}${op('capa', 'lotes', 'Promedio por lote', 'ponderado por la superficie de cada área', S.capa === 'lotes')}${op('capa', 'contorno', 'Sin color', 'solo contornos y pluviómetros', S.capa === 'contorno')}</div><div class="op-g"><span class="eti">Radio general de los pluviómetros</span><div class="chips pop-chips">${[1000, 2000, 3000, 5000, 8000, 12000].map(r => `<button type="button" data-act="radiodef" data-v="${r}" class="${DB.config.radio === r ? 'on' : ''}">${fkm(r)}</button>`).join('')}</div></div><div class="op-g"><span class="eti">Mostrar</span>${op('ver', 'lotes', 'Contornos de lotes', 'la división de lotes del KML', S.ver.lotes)}${op('ver', 'nombres', 'Nombres de lotes', '', S.ver.nombres)}${op('ver', 'kml', 'Perímetro y caminos del KML', 'si el archivo los trae', S.ver.kml)}</div><div class="op-g"><span class="eti">Mapa base</span>${op('base', 'mono', 'Satelital monocromático', 'gris neutro: resalta la escala de azules', S.base !== 'color')}${op('base', 'color', 'Satelital en color', '', S.base === 'color')}</div><div class="op-g"><span class="eti">Satélite (superpuesto)</span>${op('sat', 'none', 'Sin satélite', '', S.sat === 'none')}${op('sat', 'goes', 'Nubes · infrarrojo GOES', 'mismo satélite que usa el SMN, cada 10 min', S.sat === 'goes')}${op('sat', 'imerg', 'Lluvia estimada · NASA IMERG', 'precipitación estimada por satélite', S.sat === 'imerg')}</div><div class="pie-pop"><a class="lnk" href="https://www.smn.gob.ar/satelite" target="_blank" rel="noopener">Abrir el satélite del SMN</a></div>`),
  capa: b => { if (!esAdmin()) return; S.capa = b.dataset.v; cerrarPop(); guardarUI(); refrescar(); },
  base: b => { S.base = b.dataset.v; cerrarPop(); guardarUI(); aplicarBase(); },
  radiodef: b => { if (!esAdmin()) return; DB.config.radio = +b.dataset.v; b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); guardar(); refrescar(); },
  radio: b => { const p = DB.pluvios.find(x => x.id === S.sel); if (!p) return; p.radio = radioOk(+b.dataset.v); guardar(); refrescar(); },
  radiootro: async () => {
    const p = DB.pluvios.find(x => x.id === S.sel); if (!p) return;
    const v = await pedirTexto('Radio de cobertura', 'Distancia en km', p.radio ? String(p.radio / 1000).replace('.', ',') : '', 'text', 'Entre 0,2 y 30 km.');
    if (v === null) return;
    const r = radioOk(parseFloat(v.replace(',', '.')) * 1000);
    if (!r) { toast('Ingresá un radio entre 0,2 y 30 km', 'err'); return; }
    p.radio = r; guardar(); refrescar();
  },
  ver: b => { const k = b.dataset.v; S.ver[k] = !S.ver[k]; b.classList.toggle('on', S.ver[k]); guardarUI(); refrescar(); },
  agregargps: () => {
    if (!navigator.geolocation) { toast('Este dispositivo no informa la ubicación', 'err'); return; }
    toast('Buscando tu ubicación…');
    navigator.geolocation.getCurrentPosition(pos => crearPluvio(L.latLng(pos.coords.latitude, pos.coords.longitude)), () => toast('No se pudo obtener la ubicación. Revisá el permiso del navegador.', 'err'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  },
  sat: b => { S.sat = b.dataset.v; cerrarPop(); guardarUI(); capaSatelite(); },
  editar: () => { S.edit = !S.edit; if (!S.edit) salirHerr(); refrescar(); if (S.edit) toast('Edición: arrastrá los pluviómetros o tocá uno para trazar su área'); },
  nuevo: () => iniciarAgregar(),
  ubic: () => miUbicacion(),
  fcerrar: () => cerrarFicha(),
  mmmenos: () => { const i = $('#fMM'); const v = Math.max(0, (parseFloat(i.value.replace(',', '.')) || 0) - .5); i.value = S.fMM = fmm(v); },
  mmmas: () => { const i = $('#fMM'); const v = (parseFloat(i.value.replace(',', '.')) || 0) + .5; i.value = S.fMM = fmm(v); },
  mmset: b => { const i = $('#fMM'); i.value = S.fMM = b.dataset.v; i.focus(); },
  fdia: b => { S.fFecha = b.dataset.v; renderFicha(); },
  fcal: b => abrirCal(b, { valor: S.fFecha, max: hoy(), onPick: f => { S.fFecha = f; renderFicha(); } }),
  hedit: b => { const r = DB.registros.find(x => x.id === b.dataset.id); if (!r) return; S.fFecha = r.fecha; S.fMM = fmm(r.mm); S.fObs = r.obs; renderFicha(); $('#fMM').focus(); },
  hdel: async b => {
    const r = DB.registros.find(x => x.id === b.dataset.id); if (!r) return;
    if (!await confirmar('Eliminar registro', `Se elimina el registro de ${fmm(r.mm)} mm del ${txFecha(r.fecha)}.`)) return;
    DB.registros = DB.registros.filter(x => x.id !== r.id); DB.borrados.push(r.id); regVer++; guardar(); refrescar();
  },
  verserie: b => { S.gFoco = b.dataset.v; renderEstad(); $('#estad').scrollIntoView({ behavior: 'smooth' }); },
  gcmp: b => { S.cmp = b.dataset.v; guardarUI(); renderEstad(); },
  gfoco: b => { S.gFoco = S.gFoco === b.dataset.v || b.dataset.v === 'pri' ? null : b.dataset.v; renderEstad(false); },
  rkp: b => seleccionar(b.dataset.v),
  pronostico: () => { S.verPron = !S.verPron; $('#clima').classList.toggle('ver-pron', S.verPron); pintarClima(); },
  rkmas: () => { S.rankTodos = !S.rankTodos; refrescar(); },
  area: () => iniciarArea(),
  areaauto: () => { const p = DB.pluvios.find(x => x.id === S.sel); if (p) { p.area = null; geoVer++; guardar(); refrescar(); } },
  pdel: async () => {
    const p = DB.pluvios.find(x => x.id === S.sel); if (!p) return;
    const n = DB.registros.filter(r => r.pluvioId === p.id).length;
    if (!await confirmar('Eliminar pluviómetro', `Se elimina ${p.nombre}${n ? ` y sus ${n} registros` : ''}. Su área pasa a los pluviómetros vecinos.`)) return;
    DB.borrados.push(p.id, ...DB.registros.filter(r => r.pluvioId === p.id).map(r => r.id));
    DB.pluvios = DB.pluvios.filter(x => x.id !== p.id); DB.registros = DB.registros.filter(r => r.pluvioId !== p.id);
    S.sel = null; geoVer++; regVer++; guardar(); refrescar();
  },
  herrdeshacer: () => { S.dibujo.pop(); dibujarTrazo(); },
  herrok: () => terminarArea(),
  herrno: () => { salirHerr(); refrescar(); },
  herrsalir: () => salirHerr(),
  importar: () => { cerrarPop(); $('#modal').hidden = true; if (!esAdmin()) { toast('Solo un administrador puede importar', 'err'); return; } $('#fArchivo').click(); },
  ajustes: () => { cerrarPop(); if (esAdmin()) panelAjustes(); },
  exportar: b => abrirPop(b, `<div class="op-g"><span class="eti">Exportar</span>${op('csv', '', 'Registros de lluvia (CSV)', 'para Excel o Google Sheets')}${op('json', '', 'Copia de seguridad (JSON)', 'campos, pluviómetros y registros')}</div><div class="op-g">${op('importar', '', 'Restaurar una copia…', 'elegí el archivo JSON')}</div>`),
  pass: () => { cerrarPop(); cambiarClave(); },
  perfil: () => { cerrarPop(); panelPerfil(); },
  usuario: b => {
    const admin = SES.rol === 'admin';
    abrirPop(b, `<div class="usr-cab"><span class="usr-av">${esc(iniciales(USUARIO))}</span><div><b>${esc(USUARIO || '')}</b><small>${admin ? 'Administrador' : 'Operario'} · ${SES.recordar ? 'sesión mantenida 30 días' : 'sesión de 12 h sin uso'}</small></div></div><div class="op-g">${op('perfil', '', 'Mi perfil', 'nombre, email, teléfono, usuario y contraseña')}${admin ? op('usuarios', '', 'Administrar usuarios', 'agregar o quitar accesos') : ''}</div>${admin ? `<div class="op-g">${op('ajustes', '', 'Ajustes', 'campos, datos y configuración')}</div>` : ''}<div class="op-g">${op('salir', '', 'Cerrar sesión', 'borra la copia de este equipo')}</div>`);
  },
  usuarios: () => { cerrarPop(); panelUsuarios(); },
  urol: b => { b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); },
  uborrar: async b => {
    const u = b.dataset.v;
    if (!await confirmar('Quitar usuario', `Se quita el acceso de ${u}. Si tiene una sesión abierta, se cierra.`, 'Quitar')) { panelUsuarios(); return; }
    const r = await api('borrarUsuario', { usuario: u }); const j = await r.json().catch(() => ({}));
    toast(r.ok && j.ok ? `Se quitó el acceso de ${u}` : (j.error || 'No se pudo quitar el usuario'), r.ok && j.ok ? 'ok' : 'err');
    panelUsuarios();
  },
  ucerrar: () => { $('#modal').hidden = true; },
  salir: () => { cerrarPop(); cerrarSesion(); },
  migrar: () => migrar(),
  csv: () => { cerrarPop(); exportarCSV(); },
  json: () => { cerrarPop(); descargar(`pluvia-respaldo-${hoy()}.json`, JSON.stringify(DB), 'application/json'); },
  quitardemo: async () => { if (!await confirmar('Quitar el ejemplo', 'Se borra el campo de ejemplo y sus lluvias simuladas.', 'Quitar')) return; quitarDemo(); S.campoId = DB.campos[0]?.id || null; S.sel = null; guardar(); refrescar(); },
  climaref: () => { cerrarPop(); clima(); },
  yoActivar: () => buscarYo(),
  climaDe: b => menuClimaDe(b),
  climaSel: b => elegirClimaDe(b.dataset.v),
  v3d: () => abrirV3(),
  v3cerrar: () => cerrarV3(),
  v3max: () => maxV3(),
  v3inicio: () => { if (window.Vista3D) window.Vista3D.vistaInicial(); },
  v3exag: b => { V3.exag = +b.dataset.v; b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); if (window.Vista3D && window.Vista3D.abierta()) infoV3(window.Vista3D.exageracion(V3.exag)); },
  v3base: b => { S.base = b.dataset.v; guardarUI(); aplicarBase(); b.parentElement.querySelectorAll('[data-act=v3base]').forEach(x => x.classList.toggle('on', x === b)); if (window.Vista3D) window.Vista3D.textura(S.base === 'color' ? 'color' : 'mono', V3.lluvia); },
  v3lluvia: b => { V3.lluvia = !V3.lluvia; b.classList.toggle('on', V3.lluvia); if (window.Vista3D) window.Vista3D.textura(S.base === 'color' ? 'color' : 'mono', V3.lluvia); },
  version: b => abrirPop(b, `<div class="op-g"><span class="eti">Pluvia v${VERSION}${verRemota ? ` · disponible v${esc(verRemota)}` : ''}</span>${verRemota ? op('actualizar', '', `Actualizar a v${esc(verRemota)}`, esc(notasRemotas) || 'carga la versión nueva') : ''}${op('vercheck', '', 'Buscar actualizaciones', 'comprueba si hay una versión nueva')}${op('actualizar', '', 'Recargar la página', 'tus registros se conservan')}</div>`),
  vercheck: () => { cerrarPop(); buscarVersion(true); },
  actualizar: () => { cerrarPop(); actualizarApp(); }
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const f = A[b.dataset.act]; if (!f) return;
  const esAnclaPop = ['alertas', 'climaDe', 'pcal', 'campos', 'serie', 'capas', 'exportar', 'fcal', 'usuario'].includes(b.dataset.act);
  if (esAnclaPop && popAnchor === b && !$('#pop').hidden) { cerrarPop(); return; }
  e.preventDefault(); f(b, e);
});
document.addEventListener('submit', e => { if (e.target.id === 'fForm') { e.preventDefault(); guardarRegistro(); } });
document.addEventListener('input', e => { if (e.target.id === 'fMM') S.fMM = e.target.value; if (e.target.id === 'fObs') S.fObs = e.target.value; });
document.addEventListener('change', e => {
  if (e.target.id === 'fNom') { const p = DB.pluvios.find(x => x.id === S.sel); const n = e.target.value.trim(); if (p && n) { p.nombre = n.slice(0, 40); guardar(); renderMapa(); renderEstad(false); } }
  if (e.target.id === 'fArchivo') { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) importarArchivos(fs); }
});

/* arrastrar y soltar KML sobre el mapa */
(() => {
  const w = $('#mapaWrap'), z = $('#soltar'); let n = 0;
  const tieneArchivos = e => [...(e.dataTransfer?.types || [])].includes('Files');
  w.addEventListener('dragenter', e => { if (!tieneArchivos(e)) return; e.preventDefault(); n++; z.hidden = false; });
  w.addEventListener('dragover', e => { if (tieneArchivos(e)) e.preventDefault(); });
  w.addEventListener('dragleave', () => { n = Math.max(0, n - 1); if (!n) z.hidden = true; });
  w.addEventListener('drop', e => { if (!tieneArchivos(e)) return; e.preventDefault(); n = 0; z.hidden = true; importarArchivos([...e.dataTransfer.files]); });
})();

/* gráfico: interacción */
(() => {
  const s = $('#graf');
  s.addEventListener('pointermove', tipGraf);
  s.addEventListener('pointerleave', () => { $('#gTip').hidden = true; s.querySelectorAll('.bar.hv').forEach(b => b.classList.remove('hv')); });
  s.addEventListener('click', clicGraf);
})();

/* ================= vista 3D ================= */
const V3 = { abierta: false, exag: 25, lluvia: true };
const cargados = {};
const script = src => cargados[src] || (cargados[src] = new Promise((res, rej) => { const e = document.createElement('script'); e.src = src; e.onload = res; e.onerror = () => { delete cargados[src]; rej(new Error('No se pudo cargar ' + src)); }; document.head.appendChild(e); }));
async function motor3D() {
  await script('https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js');
  await script('https://cdn.jsdelivr.net/npm/three@0.147.0/examples/js/controls/OrbitControls.js');
  await script('vista3d.js?v=' + VERSION);
}
function datos3D() {
  const cs = camposVis(), [a, b] = rangoS();
  const pts = cs.flatMap(c => c.lotes.flatMap(l => l.ring).concat(c.perimetro ? c.perimetro.flat() : []).concat(pluvs(c).map(p => [p.lng, p.lat])));
  let bb = pts.length ? turf.bbox(turf.multiPoint(pts)) : [-61, -35.6, -60.9, -35.5];
  const mx = (bb[2] - bb[0]) * .08 + .004, my = (bb[3] - bb[1]) * .08 + .004;
  bb = [bb[0] - mx, bb[1] - my, bb[2] + mx, bb[3] + my];
  return {
    bbox: bb,
    lotes: cs.flatMap(c => c.lotes.map(l => ({ ring: l.ring, num: S.ver.nombres ? numeroLote(l.nombre) : '', centro: centroVisual(l) }))),
    pluvios: cs.flatMap(c => pluvs(c).map(p => { const mm = sumP(p.id, a, b); return { lat: p.lat, lng: p.lng, nombre: p.nombre, radio: radioDe(p), mm, mmTxt: fmm(mm) }; })),
    rgb: v => rgbT(tMM(v)).map(Math.round), t: v => tMM(v)
  };
}
function htmlV3() {
  const nom = esTodos() ? 'Todos los campos' : (campo() ? campo().nombre : '');
  const ch = (act, v, txt, on) => `<button type="button" data-act="${act}" data-v="${v}" class="${on ? 'on' : ''}">${txt}</button>`;
  return `<div class="v3d-lienzo" id="v3dLienzo"></div>
  <div class="v3d-panel glass">
    <div class="v3d-tit"><b>Relieve 3D</b><span>${esc(nom)} · ${esc(etiquetaPeriodo())}</span></div>
    <div class="fld"><span class="eti">Exageración del relieve</span><div class="chips">${[10, 25, 50, 100].map(x => ch('v3exag', x, '×' + x, V3.exag === x)).join('')}</div></div>
    <div class="fld"><span class="eti">Superficie</span><div class="chips">${ch('v3base', 'mono', 'Monocromo', S.base !== 'color')}${ch('v3base', 'color', 'Color', S.base === 'color')}${ch('v3lluvia', '', 'Lluvia', V3.lluvia)}</div></div>
  </div>
  <div class="v3d-acc"><button class="btn-t tip-b" id="v3max" data-act="v3max" data-tip="Maximizar" aria-label="Maximizar"><svg><use href="#i-max"/></svg></button><button class="btn-t tip-b" data-act="v3inicio" data-tip="Vista inicial" aria-label="Vista inicial"><svg><use href="#i-ref"/></svg></button><button class="btn-t tip-b" data-act="v3cerrar" data-tip="Volver al mapa" aria-label="Volver al mapa"><svg><use href="#i-x"/></svg></button></div>
  <div class="v3d-info glass" id="v3dInfo"><span class="v3d-gira">Arrastrá para girar · rueda o pellizco para acercar</span></div>
  <div class="v3d-estado" id="v3dEstado"><svg><use href="#i-cubo"/></svg><span>Preparando la vista 3D…</span></div>`;
}
function infoV3(i) {
  const el = $('#v3dInfo'); if (!el || !i) return;
  const des = i.sinRelieve ? 'Sin datos de relieve para esta zona' : `Desnivel ${nf1.format(Math.round(i.desnivel * 10) / 10)} m · de ${nf0.format(i.hmin)} a ${nf0.format(i.hmax)} m`;
  el.innerHTML = `<b>${des}</b><span>Relieve SRTM ~30 m · exageración ×${i.exag}${i.sinFoto ? ' · sin foto satelital' : ''}</span><span class="v3d-gira">Arrastrá para girar · rueda o pellizco para acercar</span>`;
}
async function abrirV3() {
  if (!camposVis().length) { toast('Primero importá el KML del campo', 'err'); return; }
  cerrarPop(); salirHerr(); if (S.sel) { S.sel = null; renderFicha(); }
  const box = $('#v3d'); box.innerHTML = htmlV3(); box.hidden = false; V3.abierta = true;
  document.body.classList.add('en-3d');
  const est = t => { const e = $('#v3dEstado'); if (!e) return; e.hidden = !t; if (t) e.lastElementChild.textContent = t; };
  try {
    est('Cargando el motor 3D…');
    await motor3D();
    if (!V3.abierta) return;
    const i = await window.Vista3D.abrir($('#v3dLienzo'), datos3D(), { exag: V3.exag, base: S.base === 'color' ? 'color' : 'mono', lluvia: V3.lluvia, aviso: est });
    if (i) infoV3(i);
  } catch (e) {
    est('No se pudo armar la vista 3D. Revisá la conexión e intentá de nuevo.');
  }
}
function estadoMax() {
  const box = $('#v3d'), b = $('#v3max'), on = document.fullscreenElement === box || box.classList.contains('v3d-max');
  if (b) { b.dataset.tip = on ? 'Salir de pantalla completa' : 'Maximizar'; b.setAttribute('aria-label', b.dataset.tip); b.firstElementChild.firstElementChild.setAttribute('href', on ? '#i-min' : '#i-max'); }
}
function maxV3() {
  const box = $('#v3d');
  if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
  if (box.classList.contains('v3d-max')) { box.classList.remove('v3d-max'); document.body.classList.remove('v3-max'); estadoMax(); return; }
  const usarVentana = () => { box.classList.add('v3d-max'); document.body.classList.add('v3-max'); estadoMax(); };
  if (box.requestFullscreen) box.requestFullscreen({ navigationUI: 'hide' }).then(estadoMax).catch(usarVentana);
  else usarVentana();
}
document.addEventListener('fullscreenchange', estadoMax);
function cerrarV3() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('#v3d').classList.remove('v3d-max'); document.body.classList.remove('v3-max');
  V3.abierta = false; if (window.Vista3D) window.Vista3D.cerrar();
  const box = $('#v3d'); box.hidden = true; box.innerHTML = ''; document.body.classList.remove('en-3d');
}

/* ================= traslado desde GitHub Pages a pluvia.acopia.app =================
   La versión de GitHub abre la web nueva; ahí se inicia sesión y los datos pasan de una ventana
   a la otra con postMessage, solo entre esos dos orígenes. El servidor no acepta pedidos de otros sitios. */
const DESTINO = 'https://pluvia.acopia.app/dashboard';
const ORIGEN_DEST = new URL(DESTINO).origin;
const ORIGEN_GH = ls.get('pluvia.origenGithub') || 'https://rmc4bral.github.io';
const enGithub = () => location.hostname.endsWith('github.io') || ls.get('pluvia.forzarMigrar') === '1';
function sinDemo(db) {
  const d = norm(JSON.parse(JSON.stringify(db)));
  const ids = new Set(d.campos.filter(c => c.demo).map(c => c.id)), pids = new Set(d.pluvios.filter(p => ids.has(p.campoId)).map(p => p.id));
  d.campos = d.campos.filter(c => !ids.has(c.id)); d.pluvios = d.pluvios.filter(p => !pids.has(p.id)); d.registros = d.registros.filter(r => !pids.has(r.pluvioId));
  return d;
}
function migrar() {
  const datos = sinDemo(DB);
  if (!datos.campos.length) { location.href = DESTINO; return; }
  const w = window.open(DESTINO + '#recibir', 'pluvia_destino');
  if (!w) { toast('El navegador bloqueó la ventana nueva. Permití ventanas emergentes para este sitio.', 'err'); return; }
  toast('Iniciá sesión en la ventana nueva para recibir tus datos');
  const alMensaje = ev => {
    if (ev.origin !== ORIGEN_DEST || ev.source !== w) return;
    const d = ev.data || {};
    if (d.tipo === 'pluvia-listo') w.postMessage({ tipo: 'pluvia-datos', datos }, ORIGEN_DEST);
    if (d.tipo === 'pluvia-recibido') { window.removeEventListener('message', alMensaje); ls.set('pluvia.migrado', String(Date.now())); toast('Listo: tus datos ya están en pluvia.acopia.app', 'ok'); }
  };
  window.addEventListener('message', alMensaje);
}
function avisoGithub() {
  if (!enGithub()) return;
  const ya = ls.get('pluvia.migrado');
  const b = document.createElement('button');
  b.className = 'nueva migra'; b.dataset.act = 'migrar';
  b.innerHTML = `<svg><use href="#i-upload"/></svg><span>${ya ? 'Abrir' : 'Pasar mis datos a'}<i> pluvia.acopia.app</i></span>`;
  b.title = ya ? 'Tus datos ya se enviaron. Abrí la web nueva.' : 'Pluvia ahora está en pluvia.acopia.app: enviá lo que cargaste en este equipo';
  $('.top-der').prepend(b);
  if (!ya) setTimeout(() => toast('Pluvia ahora está en pluvia.acopia.app. Tocá «Pasar mis datos» para llevar lo que cargaste.'), 1800);
}
function unirEntrantes(ent) {
  if (DB.campos.every(c => c.demo)) quitarDemo();
  ent.campos.slice().forEach(ec => {
    const bc = DB.campos.find(c => c.id !== ec.id && c.nombre.toLowerCase() === ec.nombre.toLowerCase());
    if (!bc) return;
    ent.pluvios.forEach(p => { if (p.campoId === ec.id) p.campoId = bc.id; });
    ent.campos = ent.campos.filter(c => c !== ec);
  });
  const rev = DB.rev; DB = fusionar(DB, ent); DB.rev = rev; regVer++; geoVer++;
}
function recibirDeGithub() {
  if (location.hash !== '#recibir') return;
  seguro(() => history.replaceState(null, '', location.pathname));
  if (!window.opener || !servidor || !USUARIO) return;
  const alMensaje = async ev => {
    if (ev.origin !== ORIGEN_GH || ev.source !== window.opener) return;
    const d = ev.data || {}; if (d.tipo !== 'pluvia-datos') return;
    window.removeEventListener('message', alMensaje);
    const ent = sinDemo(d.datos || {});
    if (!ent.campos.length) return;
    if (!await confirmar('Recibir tus datos', `Llegan ${pl(ent.campos.length, 'campo', 'campos')}, ${pl(ent.pluvios.length, 'pluviómetro', 'pluviómetros')} y ${pl(ent.registros.length, 'registro', 'registros')} desde el link anterior. Los campos con el mismo nombre se unen en uno solo.`, 'Recibir', false)) return;
    unirEntrantes(ent); guardar(); refrescar(); ajustar();
    try { window.opener.postMessage({ tipo: 'pluvia-recibido' }, ORIGEN_GH); } catch (e) { /* ventana cerrada */ }
    toast('Datos recibidos y guardados en el servidor', 'ok');
  };
  window.addEventListener('message', alMensaje);
  window.opener.postMessage({ tipo: 'pluvia-listo' }, ORIGEN_GH);
}

/* ================= aviso de versión nueva ================= */
let verRemota = null, notasRemotas = '';
const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
async function buscarVersion(manual) {
  if (!location.protocol.startsWith('http')) { if (manual) toast('Abrí la app desde su dirección web para buscar actualizaciones', 'err'); return; }
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('version');
    const j = await r.json(), v = String(j.version || '');
    if (v && cmpVer(v, VERSION) > 0) {
      const nueva = verRemota !== v;
      verRemota = v; notasRemotas = String(j.notas || '');
      const b = $('#nuevaVer'); b.hidden = false; b.querySelector('b').textContent = 'v' + v;
      $('#refBtn').hidden = true;
      b.title = notasRemotas ? `Novedades: ${notasRemotas}` : 'Hay una nueva versión disponible';
      if (nueva || manual) toast(`Hay una nueva versión disponible (v${v}). Tocá «Actualizar» arriba.`);
    } else if (manual) toast(`Tenés la última versión (v${VERSION})`, 'ok');
  } catch (e) { if (manual) toast('No se pudo comprobar si hay una versión nueva', 'err'); }
}
function actualizarApp() {
  toast('Actualizando…');
  if (servidor && tGuardarActivo()) { clearTimeout(tGuardar); tGuardarFin = 0; subir(0); }
  ls.set(LS_DATOS, JSON.stringify(DB));
  setTimeout(() => location.replace(location.pathname + '?v=' + encodeURIComponent((verRemota || VERSION) + '-' + Date.now().toString(36)) + location.hash), 400);
}
setInterval(() => buscarVersion(false), 5 * 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) buscarVersion(false); });

/* ================= ciclo de render ================= */
function refrescar() {
  if (!esTodos() && !DB.campos.some(c => c.id === S.campoId) && DB.campos.length) S.campoId = DB.campos[0].id;
  renderMapa(); renderOverlays(); renderLeyenda(); renderFicha(); renderEstad();
  if (V3.abierta && window.Vista3D && window.Vista3D.abierta()) { window.Vista3D.actualizar(datos3D()); const t = $('.v3d-tit span'); if (t) t.textContent = `${esTodos() ? 'Todos los campos' : (campo() ? campo().nombre : '')} · ${etiquetaPeriodo()}`; }
}

/* ================= Pluvia · alertas meteorológicas y notificaciones · rodma.dev
 *
 * Fuentes:
 *  1. SMN — alertas oficiales y avisos a muy corto plazo (feed CAP, CC BY 4.0), leídos por api.php
 *     y filtrados por el polígono de cada alerta contra las coordenadas de los campos y del equipo.
 *  2. Consenso de 4 modelos globales vía Open-Meteo: ECMWF (Europa), GFS (NOAA, EE. UU.),
 *     ICON (DWD, Alemania) y GEM (Canadá). Se avisa cuando al menos 2 superan el umbral.
 *
 * Umbrales basados en el Sistema de Alerta Temprana del SMN para la región pampeana.
 */

const UMBRALES = {
  rafagas: { nombre: 'Ráfagas', unidad: 'km/h', niveles: [65, 90, 120] },
  viento: { nombre: 'Viento fuerte', unidad: 'km/h', niveles: [50, 75, 100] },
  lluvia: { nombre: 'Lluvias intensas', unidad: 'mm en 12 h', niveles: [30, 60, 100] },
  tormenta: { nombre: 'Tormentas eléctricas', unidad: '', niveles: [] },
  granizo: { nombre: 'Granizo', unidad: '', niveles: [] },
  helada: { nombre: 'Helada', unidad: '°C', niveles: [0, -3, -6] },
  calor: { nombre: 'Calor extremo', unidad: '°C', niveles: [38, 40, 42] }
};
const NIVELES = ['', 'amarillo', 'naranja', 'rojo'];
const MODELOS = [['ecmwf_ifs025', 'ECMWF'], ['gfs_seamless', 'GFS'], ['icon_seamless', 'ICON'], ['gem_seamless', 'GEM']];
const AL = { lista: [], smnOk: null, ts: 0, cargando: false, error: '' };
const LS_AVISADAS = 'pluvia.alertasAvisadas';
const CADA_ALERTAS = 10 * 60e3;

/* ---------- puntos a vigilar: cada campo (centro de sus lotes) y este equipo ---------- */
function puntosAlerta() {
  const pts = DB.campos.filter(c => c.lotes.length || pluvs(c).length).map(c => ({ id: c.id, nombre: c.nombre, ...centroCampos([c]) }));
  if (YO.pos) pts.push({ id: 'yo', nombre: YO.lugar ? `este equipo (${YO.lugar})` : 'este equipo', lat: YO.pos.lat, lng: YO.pos.lng });
  return pts;
}

/* ---------- modelos: nivel por fenómeno y modelo, luego consenso ---------- */
function nivelDe(v, niveles, abajo) {
  let n = 0;
  niveles.forEach((u, i) => { if (abajo ? v <= u : v >= u) n = i + 1; });
  return n;
}
function evaluarModelo(h, suf, desde, hasta) {
  const g = k => h[k + suf] || h[k] || [];
  const t = h.time, gus = g('wind_gusts_10m'), vie = g('wind_speed_10m'), pr = g('precipitation'), wc = g('weather_code'), te = g('temperature_2m');
  const r = {};
  const marcar = (k, nivel, valor, i) => { if (nivel > 0 && (!r[k] || nivel > r[k].nivel || (nivel === r[k].nivel && (k === 'helada' ? valor < r[k].valor : valor > r[k].valor)))) r[k] = { nivel, valor, hora: r[k] && r[k].nivel === nivel ? r[k].hora : t[i] }; };
  for (let i = desde; i < hasta; i++) {
    if (gus[i] != null) marcar('rafagas', nivelDe(gus[i], UMBRALES.rafagas.niveles), gus[i], i);
    if (vie[i] != null) marcar('viento', nivelDe(vie[i], UMBRALES.viento.niveles), vie[i], i);
    if (te[i] != null) { marcar('helada', nivelDe(te[i], UMBRALES.helada.niveles, true), te[i], i); marcar('calor', nivelDe(te[i], UMBRALES.calor.niveles), te[i], i); }
    if (wc[i] === 95) marcar('tormenta', gus[i] >= 90 ? 2 : 1, wc[i], i);
    if (wc[i] === 96 || wc[i] === 99) { marcar('granizo', wc[i] === 99 ? 3 : 2, wc[i], i); marcar('tormenta', 2, wc[i], i); }
    let s12 = 0, s24 = 0;
    for (let j = i; j < Math.min(i + 24, pr.length); j++) { const v = pr[j] || 0; if (j < i + 12) s12 += v; s24 += v; }
    const nl = s24 >= UMBRALES.lluvia.niveles[2] ? 3 : nivelDe(s12, UMBRALES.lluvia.niveles.slice(0, 2));
    marcar('lluvia', nl, nl === 3 ? s24 : s12, i);
  }
  return r;
}
function consenso(porModelo) {
  const disp = porModelo.filter(Boolean), min = Math.min(2, disp.length);
  const out = [];
  Object.keys(UMBRALES).forEach(k => {
    for (let n = 3; n >= 1; n--) {
      const de = MODELOS.filter((_, i) => porModelo[i] && porModelo[i][k] && porModelo[i][k].nivel >= n);
      if (de.length >= min && min > 0) {
        const vals = MODELOS.map((_, i) => porModelo[i] && porModelo[i][k]).filter(x => x && x.nivel >= n);
        const horas = vals.map(x => x.hora).sort();
        const valores = vals.map(x => x.valor).sort((a, b) => a - b);
        out.push({ k, nivel: n, cuantos: de.length, total: disp.length, modelos: de.map(m => m[1]), valor: valores[Math.floor(valores.length / 2)], hora: horas[0] });
        break;
      }
    }
  });
  return out;
}
async function alertasModelos(pts) {
  if (!pts.length) return [];
  const vars = 'wind_gusts_10m,wind_speed_10m,precipitation,weather_code,temperature_2m';
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${pts.map(p => p.lat.toFixed(4)).join(',')}&longitude=${pts.map(p => p.lng.toFixed(4)).join(',')}&hourly=${vars}&models=${MODELOS.map(m => m[0]).join(',')}&forecast_hours=48&past_hours=0&timezone=auto&wind_speed_unit=kmh`;
  const r = await fetch(u, { cache: 'no-store' });
  if (!r.ok) throw new Error('modelos');
  let j = await r.json(); if (!Array.isArray(j)) j = [j];
  const res = [];
  j.forEach((loc, pi) => {
    const p = pts[pi], h = loc && loc.hourly; if (!p || !h || !h.time) return;
    const ahora = Date.now(), i0 = Math.max(0, h.time.findIndex(t => new Date(t).getTime() >= ahora - 3600e3));
    const porModelo = MODELOS.map(([m]) => {
      const tiene = Object.keys(h).some(k => k.endsWith('_' + m) && (h[k] || []).some(v => v != null));
      return tiene ? evaluarModelo(h, '_' + m, i0, Math.min(h.time.length, i0 + 48)) : null;
    });
    if (!porModelo.some(Boolean) && h.wind_gusts_10m) porModelo[0] = evaluarModelo(h, '', i0, Math.min(h.time.length, i0 + 48));
    consenso(porModelo).forEach(c => res.push({
      id: `mod|${p.id}|${c.k}|${c.nivel}|${String(c.hora).slice(0, 10)}`, fuente: 'modelos', tipo: c.k, evento: UMBRALES[c.k].nombre, nivel: NIVELES[c.nivel],
      puntos: [p.id], lugar: p.nombre, lat: p.lat, lng: p.lng, desde: c.hora, valor: c.valor, cuantos: c.cuantos, total: c.total, modelos: c.modelos
    }));
  });
  return res;
}

/* ---------- SMN oficial, vía el servidor ---------- */
async function alertasSMN(pts) {
  if (!servidor || !pts.length) { AL.smnOk = null; return []; }
  try {
    const r = await api('alertas', { puntos: pts.map(p => ({ id: p.id, lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) })) });
    if (!r.ok) throw new Error();
    const j = await r.json(); AL.smnOk = !!j.disponible;
    return (j.alertas || []).map(a => { const p0 = pts.find(p => p.id === a.puntos[0]) || {}; return { ...a, id: 'smn|' + a.id, fuente: 'smn', lugar: a.puntos.map(id => (pts.find(p => p.id === id) || {}).nombre).filter(Boolean).join(', '), lat: p0.lat, lng: p0.lng }; });
  } catch (e) { AL.smnOk = false; return []; }
}

/* ---------- ciclo de revisión ---------- */
const PESO = { rojo: 3, naranja: 2, amarillo: 1, info: 0 };
async function revisarAlertas() {
  if (AL.cargando || !DB) return; AL.cargando = true;
  const pts = puntosAlerta();
  try {
    const [smn, mod] = await Promise.all([alertasSMN(pts), alertasModelos(pts).catch(() => { AL.error = 'modelos'; return []; })]);
    AL.lista = [...smn, ...mod].sort((a, b) => (PESO[b.nivel] || 0) - (PESO[a.nivel] || 0) || (a.fuente === 'smn' ? -1 : 1));
    AL.ts = Date.now();
    pintarCampana(); avisar();
    if (!$('#pop').hidden && popAnchor && popAnchor.id === 'alertBtn') panelAlertas(popAnchor, true);
  } finally { AL.cargando = false; }
}

/* ---------- campana en la barra superior ---------- */
function pintarCampana() {
  let b = $('#alertBtn');
  if (!b) {
    b = document.createElement('button');
    b.id = 'alertBtn'; b.className = 'btn-t alerta-btn tip-b'; b.dataset.act = 'alertas'; b.setAttribute('aria-label', 'Alertas meteorológicas');
    const top = $('.top-der'); top.insertBefore(b, top.firstChild);
  }
  const act = AL.lista.filter(a => a.nivel !== 'info'), max = act.reduce((m, a) => Math.max(m, PESO[a.nivel] || 0), 0);
  b.className = 'btn-t alerta-btn tip-b' + (max ? ' n-' + NIVELES[max] : '');
  b.dataset.tip = act.length ? `${act.length} alerta${act.length > 1 ? 's' : ''} meteorológica${act.length > 1 ? 's' : ''}` : 'Sin alertas meteorológicas';
  b.innerHTML = `<svg><use href="#i-bell"/></svg>${act.length ? `<i class="al-n num">${act.length}</i>` : ''}`;
}
const fHora = t => { if (!t) return ''; const d = new Date(t); if (isNaN(d)) return ''; const hoy = new Date(); const dd = d.toDateString() === hoy.toDateString() ? 'hoy' : d.toDateString() === new Date(hoy.getTime() + 864e5).toDateString() ? 'mañana' : cap(D3[d.getDay()]) + ' ' + d.getDate(); return `${dd} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const linkWindy = (lat, lng) => `https://www.windy.com/?${lat.toFixed(3)},${lng.toFixed(3)},9`;
function itemAlerta(a) {
  const u = UMBRALES[a.tipo];
  const valor = a.fuente === 'modelos' && u && u.unidad ? ` · ${Math.round(a.valor)} ${u.unidad}` : '';
  const cuando = a.fuente === 'smn' ? (a.hasta ? `hasta ${fHora(a.hasta)}` : '') : `desde ${fHora(a.desde)}`;
  const fuente = a.fuente === 'smn' ? (a.tipo === 'acp' ? 'SMN · aviso a muy corto plazo' : 'SMN · alerta oficial') : `Modelos: ${a.cuantos} de ${a.total} (${a.modelos.join(', ')})`;
  const det = a.fuente === 'smn' ? esc(a.descripcion || a.titular || '').slice(0, 260) : '';
  return `<div class="al-it n-${a.nivel}"><i class="al-bar"></i><div><b>${esc(a.evento ? cap(a.evento.toLowerCase()) : 'Alerta')} <em>${esc(a.nivel === 'info' ? 'informativa' : a.nivel)}</em></b><small>${esc(a.lugar || '')}${valor} · ${esc(cuando)}</small>${det ? `<p>${det}${(a.descripcion || '').length > 260 ? '…' : ''}</p>` : ''}<span class="al-pie"><span>${esc(fuente)}</span>${a.lat != null ? `<a href="${linkWindy(a.lat, a.lng)}" target="_blank" rel="noopener">Windy</a>` : ''}${a.fuente === 'smn' ? '<a href="https://www.smn.gob.ar/alertas" target="_blank" rel="noopener">SMN</a>' : ''}</span></div></div>`;
}
function estadoNotif() {
  if (!('Notification' in window)) return { txt: 'Este navegador no admite notificaciones', act: '' };
  if (Notification.permission === 'granted') return { txt: 'Notificaciones activadas', act: '' };
  if (Notification.permission === 'denied') return { txt: 'Notificaciones bloqueadas en el navegador', act: '' };
  return { txt: 'Recibí un aviso cuando haya una alerta', act: '<button class="btn-s" data-act="alertaNotif">Activar notificaciones</button>' };
}
function panelAlertas(b, refrescando) {
  const n = estadoNotif(), act = AL.lista;
  const cab = `<div class="al-cab"><span class="eti">Alertas · próximas 48 h</span><small>${AL.ts ? `Revisado ${fHora(AL.ts)}` : 'Revisando…'}${AL.smnOk === false ? ' · SMN sin respuesta' : ''}</small></div>`;
  const lista = act.length ? `<div class="al-lista">${act.map(itemAlerta).join('')}</div>` : `<p class="al-vacia">${AL.ts ? 'Sin alertas para tus campos ni para este equipo.' : 'Buscando alertas…'}</p>`;
  const pie = `<div class="al-not"><svg><use href="#i-bell"/></svg><span>${n.txt}</span>${n.act}</div>`;
  const html = `<div class="al-pan">${cab}${lista}${pie}</div>`;
  if (refrescando) { $('#pop').innerHTML = html; posPop(); } else abrirPop(b, html);
}

/* ---------- notificaciones ---------- */
let swReg = null;
function registrarSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => { });
}
function avisadas() { try { const o = JSON.parse(localStorage.getItem(LS_AVISADAS) || '{}'); const lim = Date.now() - 3 * 864e5; Object.keys(o).forEach(k => { if (o[k] < lim) delete o[k]; }); return o; } catch (e) { return {}; } }
async function notificar(titulo, cuerpo, tag) {
  const op = { body: cuerpo, tag, icon: 'icono-180.png', badge: 'icono-64.png', renotify: false, data: { url: location.href } };
  try { const r = swReg || (navigator.serviceWorker && await navigator.serviceWorker.getRegistration()); if (r && r.showNotification) { await r.showNotification(titulo, op); return true; } } catch (e) { /* sigue con la API directa */ }
  try { new Notification(titulo, op); return true; } catch (e) { return false; }
}
async function avisar() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const ya = avisadas();
  for (const a of AL.lista) {
    if (!PESO[a.nivel]) continue;
    const k = a.id + '|' + a.nivel;
    if (ya[k]) continue;
    const titulo = `Alerta ${a.nivel} · ${a.evento ? cap(a.evento.toLowerCase()) : 'clima'}`;
    const cuerpo = `${a.lugar ? cap(a.lugar) : ''}${a.fuente === 'smn' ? (a.hasta ? ` · hasta ${fHora(a.hasta)}` : '') + ' · SMN' : ` · desde ${fHora(a.desde)} · ${a.cuantos} de ${a.total} modelos`}`;
    if (await notificar(titulo, cuerpo, k)) ya[k] = Date.now();
  }
  try { localStorage.setItem(LS_AVISADAS, JSON.stringify(ya)); } catch (e) { /* sin almacenamiento */ }
}
async function pedirNotif() {
  if (!('Notification' in window)) return 'no';
  if (Notification.permission !== 'default') return Notification.permission;
  let p = 'default';
  try { p = await Notification.requestPermission(); } catch (e) { /* navegador antiguo */ }
  if (p === 'granted') { toast('Notificaciones de alertas activadas', 'ok'); avisar(); }
  return p;
}
/* en el celular: pide la ubicación al abrir y las notificaciones con el primer toque (los navegadores lo exigen) */
const esCelular = () => window.matchMedia('(pointer:coarse)').matches || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
function permisosCelular() {
  if (!esCelular()) return;
  if (navigator.geolocation && YO.estado !== 'ok' && YO.estado !== 'denegado') buscarYo();
  if ('Notification' in window && Notification.permission === 'default') {
    const una = () => { document.removeEventListener('pointerup', una, true); pedirNotif(); };
    document.addEventListener('pointerup', una, true);
  }
}

Object.assign(A, {
  alertas: b => panelAlertas(b),
  alertaNotif: async () => { await pedirNotif(); if (popAnchor) panelAlertas(popAnchor, true); }
});

function iniciarAlertas() {
  registrarSW(); pintarCampana(); permisosCelular();
  setTimeout(revisarAlertas, 1500);
  setInterval(revisarAlertas, CADA_ALERTAS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - AL.ts > CADA_ALERTAS) revisarAlertas(); });
}
window.__alertas = { AL, revisarAlertas, consenso, evaluarModelo, UMBRALES };

async function iniciar() {
  if (!window.L || !window.turf) {
    document.body.insertAdjacentHTML('afterbegin', '<p style="padding:16px;color:#ff6b6b">No se pudieron cargar las librerías del mapa. Revisá la conexión a internet y recargá.</p>');
    return;
  }
  if (/[?&]v=/.test(location.search)) seguro(() => history.replaceState(null, '', location.pathname + location.hash));
  iniciarMapa();
  await cargar();
  const ui = seguro(() => JSON.parse(ls.get(LS_UI) || '{}')) || {};
  S.campoId = (ui.campoId === TODOS && DB.campos.length > 1) || DB.campos.some(c => c.id === ui.campoId) ? ui.campoId : DB.campos[0]?.id || null;
  if (ui.base === 'color') S.base = 'color';
  if (ui.ver && typeof ui.ver === 'object') ['lotes', 'nombres', 'kml'].forEach(k => { if (typeof ui.ver[k] === 'boolean') S.ver[k] = ui.ver[k]; });
  if (['dia', 'semana', 'mes', 'anio'].includes(ui.tipo)) S.periodo.tipo = ui.tipo;
  if (ui.uiv >= 5 && ['isoyetas', 'radio', 'sectores', 'lotes', 'contorno'].includes(ui.capa)) S.capa = ui.capa;
  if (['none', 'goes', 'imerg'].includes(ui.sat)) S.sat = ui.sat;
  if (['prev', 'anio', 'no'].includes(ui.cmp)) S.cmp = ui.cmp;
  if (ui.clima && (ui.clima === 'gps' || DB.campos.some(c => c.id === ui.clima))) S.climaFuente = ui.clima;
  $('#verBtn span').textContent = 'v' + VERSION; $('#refBtn').dataset.tip = `Actualizar página · v${VERSION}`; $('#pieVer').textContent = 'Pluvia v' + VERSION;
  refrescar(); ajustar(); capaSatelite(); clima();
  setTimeout(() => buscarVersion(false), 2500);
  avisoGithub(); recibirDeGithub(); botonUsuario(); iniciarYo();
  iniciarAlertas();
  new ResizeObserver(() => dibujarGraf(false)).observe($('#graf'));
  window.__pluvia = { V3, VERSION, buscarVersion, DB: () => DB, S, mapa: () => map, sectores, campo, camposVis, promC, promG, rangoS, leerKML, aplicarKML, refrescar };
}
iniciar();
})();
