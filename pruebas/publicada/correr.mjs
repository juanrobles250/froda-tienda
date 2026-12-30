// Hace de Vercel en esta computadora: atiende con lo que hay en `.vercel/output`, siguiendo su `config.json`. Lo abre vercel.ts.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const SALIDA = '.vercel/output', TOPE = 4.5 * 1024 * 1024;
const TIPOS = { '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
const { routes, version } = JSON.parse(readFileSync(join(SALIDA, 'config.json'), 'utf8'));
if (version !== 3) throw new Error('Vercel espera la versión 3.');
// Las rutas van en tramos: primero se busca el archivo, y lo que dice `hit` se aplica solo si estaba.
const tramos = { '': [] };
let tramo = '';
for (const r of routes) if (r.handle) tramos[tramo = r.handle] = []; else tramos[tramo].push(r);

// Lo que la función deja para después de contestar.
const pendientes = new Set();
globalThis[Symbol.for('@vercel/request-context')] = { get: () => ({ headers: {}, waitUntil: (p) => { pendientes.add(p); p.finally(() => pendientes.delete(p)); } }) };
const funciones = new Map();
async function funcion(nombre) {
  if (!funciones.has(nombre)) {
    const carpeta = join(SALIDA, 'functions', `${nombre}.func`), c = JSON.parse(readFileSync(join(carpeta, '.vc-config.json'), 'utf8'));
    funciones.set(nombre, (await import(pathToFileURL(join(carpeta, c.handler)).href)).default);
  }
  return funciones.get(nombre);
}

const servidor = createServer(async (req, res) => {
  const ruta = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const archivo = join(SALIDA, 'static', ruta);
  if (!ruta.includes('..') && existsSync(archivo) && statSync(archivo).isFile()) {
    const cabeceras = { 'Content-Type': TIPOS[extname(archivo)] ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=0, must-revalidate' };
    for (const r of tramos.hit ?? []) if (new RegExp(`^${r.src}$`).test(ruta)) Object.assign(cabeceras, r.headers);
    res.writeHead(200, cabeceras).end(req.method === 'HEAD' ? undefined : readFileSync(archivo));
    return;
  }
  const destino = (tramos.filesystem ?? []).find((r) => new RegExp(`^${r.src}$`).test(ruta))?.dest;
  if (!destino) { res.writeHead(404).end(); return; }
  if (Number(req.headers['content-length'] ?? 0) > TOPE) { res.writeHead(413).end('FUNCTION_PAYLOAD_TOO_LARGE'); return; }
  // La dirección de quien entra la pone Vercel encima de lo que venga. En las pruebas, `x-prueba-desde` hace de cuenta que llega de otro lado.
  const desde = req.headers['x-prueba-desde'] ?? '190.2.0.1';
  Object.assign(req.headers, { 'x-forwarded-for': desde, 'x-real-ip': desde, 'x-forwarded-host': req.headers.host, 'x-forwarded-proto': 'https' });
  // Vercel atiende por https y acá no hay certificado: el navegador dice http donde en internet dice https.
  if (req.headers.origin === `http://${req.headers.host}`) req.headers.origin = `https://${req.headers.host}`;
  try { await (await funcion(destino.slice(1)))(req, res); } catch (e) { console.error('La función se cayó:', e); if (!res.headersSent) res.writeHead(500).end('FUNCTION_INVOCATION_FAILED'); else res.destroy(); }
});
servidor.listen(Number(process.env.PUERTO ?? 0), '127.0.0.1', () => process.send?.({ puerto: servidor.address().port }));
process.on('message', async (m) => { if (m === 'esperar') { await Promise.allSettled([...pendientes]); process.send({ listo: true }); } });
process.on('disconnect', () => process.exit(0));
