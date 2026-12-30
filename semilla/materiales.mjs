// Fondos con materia para las escenas de la tienda: satén con pliegues y lino con luz de ventana, como en las historias de la marca.
// Livianos a propósito: la luz va en una imagen chica, que se agranda sin que se note, y la trama en un mosaico que se repite.
// node semilla/materiales.mjs
import { statSync } from 'node:fs';
import sharp from 'sharp';

const DESTINO = new URL('../app/presentacion/materiales/', import.meta.url);
const ruta = (n) => decodeURIComponent(new URL(n, DESTINO).pathname).replace(/^\/([A-Za-z]:)/, '$1');
const COLOR = { bordo: [110, 31, 54], rosa: [236, 84, 138], arena: [237, 228, 211] };

let semilla = 23;
const azar = () => { semilla = (semilla * 1664525 + 1013904223) >>> 0; return semilla / 4294967296 - 0.5; };
/** Ruido suave que empalma consigo mismo por los cuatro lados. */
function ruido(an, al, pasoX, pasoY) {
  const [cx, cy] = [Math.max(1, Math.round(an / pasoX)), Math.max(1, Math.round(al / pasoY))];
  const g = Array.from({ length: cx * cy }, azar);
  const s = (t) => t * t * (3 - 2 * t);
  const v = new Float32Array(an * al);
  for (let y = 0; y < al; y++) for (let x = 0; x < an; x++) {
    const [u, w] = [(x / an) * cx, (y / al) * cy];
    const [i, j] = [Math.floor(u), Math.floor(w)];
    const [a, b] = [s(u - i), s(w - j)];
    const p = (m, n) => g[((j + n) % cy) * cx + ((i + m) % cx)];
    v[y * an + x] = (p(0, 0) * (1 - a) + p(1, 0) * a) * (1 - b) + (p(0, 1) * (1 - a) + p(1, 1) * a) * b;
  }
  const d = Math.sqrt(v.reduce((t, n) => t + n * n, 0) / v.length);
  return v.map((n) => n / d);
}

const guardar = async (nombre, imagen, opciones) => { await imagen.webp({ effort: 6, ...opciones }).toFile(ruta(`${nombre}.webp`)); console.log(nombre, `${(statSync(ruta(`${nombre}.webp`)).size / 1024).toFixed(1)} KB`); };
async function pintar(nombre, color, an, al, factor, calidad) {
  const px = Buffer.alloc(an * al * 3);
  for (let y = 0; y < al; y++) for (let x = 0; x < an; x++) {
    const f = Math.max(0.05, factor(x, y));
    for (let c = 0; c < 3; c++) px[(y * an + x) * 3 + c] = Math.min(255, Math.max(0, Math.round(COLOR[color][c] * f ** (color === 'arena' ? [0.8, 1, 1.15][c] : 1) + azar() * 1.4)));
  }
  await guardar(nombre, sharp(px, { raw: { width: an, height: al, channels: 3 } }), { quality: calidad });
}

// Medidas de las piezas de 1080 px de la marca, achicadas: un punto de estas imágenes son `E` de aquellas.
const E = 5; const [AN, AL] = [800, 380];
const vineta = (x, y) => ((x - AN / 2) / AN) ** 2 * 1.3 + ((y - AL * 0.42) / AL) ** 2;

// Satén
const onda = (x, y) => { const xx = x + 70 * Math.sin(y / 610 + 0.6) + 34 * Math.sin(y / 270 + x / 420); return Math.sin(xx / 96) + 0.55 * Math.sin(xx / 51 + 1.3 + y / 900) + 0.35 * Math.sin(xx / 170 + 2); };
await pintar('saten', 'bordo', AN, AL, (x, y) => {
  const [X, Y] = [x * E, y * E]; const p = (onda(X + 1, Y) - onda(X - 1, Y)) * 30;
  return 0.92 + 0.22 * Math.tanh(p) + 0.42 * Math.exp(-(((p - 0.55) / 0.33) ** 2)) - 0.55 * vineta(x, y);
}, 62);

// Lino: la luz de una ventana de seis paños, con la sombra de una rama.
async function ventana(cx, cy, esc) {
  const [pw, ph, g] = [300 * esc, 330 * esc, 34 * esc]; const panos = []; const hojas = [];
  for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
    const [x0, y0] = [(i - 1) * (pw + g), (j - 1.5) * (ph + g)];
    panos.push([[x0, y0], [x0 + pw, y0], [x0 + pw, y0 + ph], [x0, y0 + ph]].map(([x, y]) => `${(cx + x - 0.34 * y) / E},${(cy + y + 0.3 * x) / E}`).join(' '));
  }
  for (const [bx, by, ang, n] of [[cx - 420 * esc, cy + 300 * esc, -0.75, 8], [cx + 380 * esc, cy + 120 * esc, -2.3, 6]]) for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
    const [px, py, a, L] = [bx + Math.cos(ang) * k * 112 * esc, by + Math.sin(ang) * k * 112 * esc, ang + s * 0.95, (165 - 9 * k) * esc];
    hojas.push(`<ellipse cx="${L / 2 / E}" cy="0" rx="${L / 2 / E}" ry="${(24 * esc) / E}" transform="translate(${px / E} ${py / E}) rotate(${(a * 180) / Math.PI})"/>`);
  }
  const mapa = async (dentro, b) => (await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${AN}" height="${AL}"><rect width="100%" height="100%"/><g fill="#fff">${dentro}</g></svg>`)).blur(b).greyscale().raw().toBuffer({ resolveWithObject: true }));
  const [l, h] = await Promise.all([mapa(panos.map((p) => `<polygon points="${p}"/>`).join(''), 3.2), mapa(hojas.join(''), 2.4)]);
  const [cl, ch] = [l.info.channels, h.info.channels];
  return (x, y) => (l.data[(y * AN + x) * cl] / 255) * (1 - (0.62 * h.data[(y * AN + x) * ch]) / 255);
}
const luz = await ventana(2130, 700, 1.3);
for (const [color, amb, sol, oscuro] of [['rosa', 1, 0.09, 0.12], ['arena', 0.97, 0.06, 0.14]]) await pintar(`lino-${color}`, color, AN, AL, (x, y) => amb - oscuro * vineta(x, y) + sol * luz(x, y), 55);

// La trama: hilos a lo ancho y a lo largo, claros y oscuros, sin color propio.
const T = 200;
const [h1, h2, h3, h4, nudos, donde] = [ruido(T, T, 25, 2), ruido(T, T, 2, 25), ruido(T, T, 100, 2), ruido(T, T, 2, 100), ruido(T, T, 50, 2.5), ruido(T, T, 40, 40)];
const px = Buffer.alloc(T * T * 4);
for (let i = 0; i < T * T; i++) { const v = 0.42 * (h1[i] + h2[i]) + 0.3 * (h3[i] + h4[i]) + (donde[i] > 0.8 ? 0.2 * nudos[i] : 0); const a = Math.min(255, Math.round((Math.abs(v) * 96) / 48) * 48); px.fill(v > 0 ? 255 : 0, i * 4, i * 4 + 3); px[i * 4 + 3] = a; }
await guardar('trama', sharp(px, { raw: { width: T, height: T, channels: 4 } }), { lossless: true });
