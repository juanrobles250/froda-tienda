// Sirve la tienda en esta computadora. Uso: npm start (solo acá) o npm run celular (también en la red Wi-Fi de la casa).
import { createServer } from 'node:http';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { extname, join, relative, sep } from 'node:path';
import { constants, createBrotliCompress, createGzip } from 'node:zlib';
import { createRequestHandler } from 'react-router';
import { crearAtencion, siFalla } from './atender.mjs';

const RAIZ = join(import.meta.dirname, '..');
process.chdir(RAIZ);
if (process.env.TIENDA_MODO === 'publica') { console.error('Esta es la tienda de esta computadora: los datos quedan en una carpeta y tiene cuentas de prueba. La publicada se arma con npm run publicar:armar.'); process.exit(1); }
const enRed = process.argv.includes('--celular');
// La marca la deja el pase de froda-sistema (`pase/ensayar.ts`).
if (enRed && existsSync(join(process.env.TIENDA_DATOS ?? 'datos', 'datos-reales'))) { console.error('Esta tienda tiene datos de clientas de verdad: se mira solo en esta computadora, con npm start.'); process.exit(1); }
const build = await import('../build/server/index.js');
const puerto = Number(process.env.PORT ?? 4180);

const TIPOS = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
const cliente = join(RAIZ, 'build/client');
const archivos = new Map(readdirSync(cliente, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && TIPOS[extname(f.name)]).map((f) => {
  const ruta = join(f.parentPath, f.name);
  const existe = (r) => statSync(r, { throwIfNoEntry: false }) ? readFileSync(r) : null;
  return [`/${relative(cliente, ruta).split(sep).join('/')}`, { tipo: TIPOS[extname(ruta)], crudo: readFileSync(ruta), br: existe(`${ruta}.br`), gzip: existe(`${ruta}.gz`) }];
}));

const elegir = (req) => { const a = String(req.headers['accept-encoding'] ?? ''); return /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : null; };

function estatico(req, res, a, ruta) {
  const codigo = elegir(req);
  const cuerpo = (codigo && a[codigo]) || a.crudo;
  res.writeHead(200, { 'Content-Type': a.tipo, 'Content-Length': cuerpo.length, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': ruta.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600', ...(cuerpo !== a.crudo ? { 'Content-Encoding': codigo } : {}) });
  res.end(req.method === 'HEAD' ? undefined : cuerpo);
}

// La dirección con la que llega cada pedido termina en los enlaces de los mails. Si se aceptara cualquiera,
// alguien podría pedir un cambio de contraseña ajeno y hacer que el enlace apunte a su propio sitio.
const deLaRed = () => Object.values(networkInterfaces()).flat().filter((r) => r?.family === 'IPv4' && !r.internal).map((r) => r.address);
const esPropia = (direccion) => ['localhost', '127.0.0.1', ...(enRed ? deLaRed() : [])].some((h) => direccion === h || direccion === `${h}:${puerto}`);

const atender = crearAtencion(createRequestHandler(build, 'production'), { maximo: 6 * 1024 * 1024, comprimir: (req) => {
  const nombre = elegir(req);
  return nombre && { nombre, crear: () => (nombre === 'br' ? createBrotliCompress({ flush: constants.BROTLI_OPERATION_FLUSH, params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }) : createGzip({ flush: constants.Z_SYNC_FLUSH, level: 6 })) };
} });
async function dinamico(req, res) {
  const direccion = req.headers.host ?? '';
  if (!esPropia(direccion)) { res.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Esta dirección no es de la tienda.'); return; }
  await atender(req, res, { sitio: `http://${direccion}`, conexion: req.socket.remoteAddress ?? '' });
}

const servidor = createServer((req, res) => {
  const ruta = (req.url ?? '/').split('?')[0];
  const a = archivos.get(ruta);
  if (a && (req.method === 'GET' || req.method === 'HEAD')) { estatico(req, res, a, ruta); return; }
  dinamico(req, res).catch((e) => siFalla(e, req, res, build.entry.module.anotar));
});
servidor.requestTimeout = 60_000;
const cortar = (motivo) => { console.error(motivo); process.exit(1); };
servidor.on('error', (e) => cortar(e.code === 'EADDRINUSE' ? `La tienda ya está abierta en http://localhost:${puerto}, u otro programa usa ese puerto.${enRed ? ' Cerrala primero: los datos los abre un solo programa a la vez.' : ''}` : e));
// Primero el puerto y después la base: si la tienda ya está abierta, esta copia se corta sin tocar los datos.
servidor.listen(puerto, enRed ? '0.0.0.0' : '127.0.0.1', async () => {
  const sitio = `http://localhost:${puerto}`;
  const { mantener, anotar } = build.entry.module;
  await mantener(sitio).catch((e) => cortar(e instanceof Error ? e.message : e));
  setInterval(() => mantener(sitio).catch((e) => anotar('mantenimiento', e)), 60_000).unref();
  console.log(`FRODA, tienda de prueba: ${sitio}`);
  // Otros programas suman su propia red, como una VPN: esas direcciones no andan desde cualquier teléfono.
  if (enRed) for (const ip of deLaRed().filter((x) => /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(x))) console.log(`Desde el celular, en la misma red Wi-Fi: http://${ip}:${puerto}`);
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => servidor.close(() => process.exit(0)));
