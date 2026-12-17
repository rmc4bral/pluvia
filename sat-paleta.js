/* Pluvia · paleta del satélite infrarrojo (compartida por la página de inicio y el panel) · rodma.dev */
(() => {
'use strict';
/* ---- de la imagen de origen a un valor de frío (0 cielo despejado/cálido … 1 tope de tormenta muy frío) ----
   NOAA entrega el infrarrojo ya coloreado: se reconoce su escala (azul oscuro → lavanda → blanco → verde → amarillo
   → naranja → marrón) y se lleva a un valor continuo. Si llega en grises (NASA), el gris es directamente el valor. */
const ESC_ORIGEN = [[0, [22, 26, 84]], [.1, [40, 52, 140]], [.22, [100, 108, 196]], [.34, [160, 162, 222]], [.45, [226, 226, 242]],
  [.55, [64, 196, 70]], [.64, [190, 220, 70]], [.72, [232, 186, 104]], [.82, [218, 118, 52]], [.92, [148, 58, 30]], [1, [64, 22, 14]]];
const FRIO = (() => {
  // tabla de 32×32×32 colores → valor de frío (0-255), por cercanía a la escala de origen
  const t = new Uint8Array(32768), segs = ESC_ORIGEN.slice(1).map((b, k) => [ESC_ORIGEN[k], b]);
  for (let r = 0; r < 32; r++) for (let g = 0; g < 32; g++) for (let b = 0; b < 32; b++) {
    const c = [r * 8 + 4, g * 8 + 4, b * 8 + 4];
    if (Math.abs(c[0] - c[1]) < 14 && Math.abs(c[1] - c[2]) < 14) { t[(r << 10) | (g << 5) | b] = Math.round((c[0] + c[1] + c[2]) / 3); continue; }   // gris
    let mejor = 1e9, v = 0;
    for (const [[va, ca], [vb, cb]] of segs) {
      const d = cb.map((x, k) => x - ca[k]), w = c.map((x, k) => x - ca[k]), L2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      const u = Math.max(0, Math.min(1, (w[0] * d[0] + w[1] * d[1] + w[2] * d[2]) / L2)), e = w.map((x, k) => x - u * d[k]), dist = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
      if (dist < mejor) { mejor = dist; v = va + (vb - va) * u; }
    }
    t[(r << 10) | (g << 5) | b] = Math.round(v * 255);
  }
  return t;
})();
/* paletas de salida (valor de frío → color y transparencia):
   Satélite: nubes en grises translúcidos y topes de tormenta de cian a magenta. Nubes: solo nubes blancas. */
const PALETAS = {
  // estilo del infrarrojo realzado del SMN, con tonos levemente propios: nubes en grises a blanco y topes fríos
  // de celeste a azul, verde, amarillo, naranja, rojo y bordó; lo despejado queda transparente sobre el mapa oscuro
  sat: [[0, [0, 0, 0, 0]], [.16, [0, 0, 0, 0]], [.24, [96, 100, 106, 60]], [.34, [150, 154, 160, 140]], [.44, [205, 208, 212, 200]], [.5, [238, 240, 242, 225]],
    [.53, [128, 222, 250, 235]], [.57, [44, 128, 228, 240]], [.61, [22, 48, 160, 240]], [.65, [36, 186, 74, 245]], [.71, [178, 226, 52, 245]],
    [.76, [250, 214, 40, 250]], [.81, [246, 138, 28, 250]], [.87, [226, 46, 34, 250]], [.93, [138, 14, 26, 252]], [1, [214, 214, 218, 255]]],
  nubes: [[0, [0, 0, 0, 0]], [.16, [0, 0, 0, 0]], [.26, [200, 208, 220, 60]], [.4, [226, 232, 240, 150]], [.55, [244, 247, 252, 210]], [1, [255, 255, 255, 245]]]
};
const LUT_SAL = {};
Object.entries(PALETAS).forEach(([k, esc0]) => {
  const l = new Uint8ClampedArray(256 * 4);
  for (let v = 0; v < 256; v++) {
    const f = v / 255; let i = 1; while (i < esc0.length - 1 && f > esc0[i][0]) i++;
    const [a, ca] = esc0[i - 1], [b, cb] = esc0[i], t = Math.max(0, Math.min(1, (f - a) / ((b - a) || 1)));
    l.set(ca.map((x, n) => x + (cb[n] - x) * t), v * 4);
  }
  LUT_SAL[k] = l;
});
const ESC_LEY = { sat: 'linear-gradient(90deg,#606468,#cdd0d4 18%,#80def8 30%,#2c80e4 38%,#163090 45%,#24ba4a 53%,#b2e234 61%,#fad628 69%,#f68a1c 77%,#e22e22 85%,#8a0e1a 93%,#d6d6da)', nubes: 'linear-gradient(90deg,rgba(200,208,220,.25),#e2e8f0 50%,#fff)' };
/* realce sobre un lienzo con la paleta del modo (satélite o nubes) */
function realceLienzo(x, w, h, modo = 'sat') {
  try {
    const d = x.getImageData(0, 0, w, h), p = d.data, lut = LUT_SAL[modo] || LUT_SAL.sat;
    for (let i = 0; i < p.length; i += 4) {
      if (!p[i + 3]) continue;
      const k = FRIO[((p[i] >> 3) << 10) | ((p[i + 1] >> 3) << 5) | (p[i + 2] >> 3)] * 4;
      p[i] = lut[k]; p[i + 1] = lut[k + 1]; p[i + 2] = lut[k + 2]; p[i + 3] = lut[k + 3];
    }
    x.putImageData(d, 0, 0);
  } catch (e) { /* se muestra tal cual */ }
}
/* cada cuadro de la secuencia llega del servidor (mismo sitio) y se realza acá */
window.PluviaSat = { LUT_SAL, ESC_LEY, realceLienzo, FRIO };
})();
