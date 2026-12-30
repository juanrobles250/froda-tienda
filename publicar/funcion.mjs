// La tienda publicada, como la corre Vercel: una función que atiende todo lo que no es un archivo fijo. La empaqueta publicar/armar.mjs.
import { createHash, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { waitUntil } from '@vercel/functions';
import { createRequestHandler } from 'react-router';
import * as build from '../build-publica/server/index.js';
import { crearAtencion, siFalla } from '../servidor/atender.mjs';

const { anotar, mantener, tareaDelDia } = build.entry.module;
/** La única dirección de la tienda. Cada publicación tiene además una propia: por esas no se entra, para que ningún enlace lleve a una versión vieja. */
const DIRECCION = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.TIENDA_DIRECCION;
if (!DIRECCION) throw new Error('Falta la dirección de la tienda: VERCEL_PROJECT_PRODUCTION_URL o TIENDA_DIRECCION.');
const sitio = `https://${DIRECCION}`;
/** Vercel no deja pasar más de 4,5 MB por pedido. Una foto del panel llega ya achicada y no pasa de 2. */
const atender = crearAtencion(createRequestHandler(build, 'production'), { maximo: 4_400_000 });

const TAREA = '/tareas/del-dia';
const huella = (t) => createHash('sha256').update(String(t ?? '')).digest();
/** La tarea la llama solo Vercel, con una clave que conocen los dos. */
const esVercel = (req) => !!process.env.CRON_SECRET && timingSafeEqual(huella(req.headers.authorization), huella(`Bearer ${process.env.CRON_SECRET}`));

/** Vence las reservas mientras hay visitas. No hace falta que corra seguido: una reserva vencida deja de contar sola, esto la deja anotada. */
const CADA = 5 * 60_000;
let ultima = 0;
function mantenerDespues(res) {
  if (Date.now() - ultima < CADA) return;
  ultima = Date.now();
  // Después de contestar: nadie espera por esto.
  waitUntil(once(res, 'close').then(() => mantener(sitio)).catch((e) => anotar('mantenimiento', e)));
}

export default async function tienda(req, res) {
  try {
    const ruta = (req.url ?? '/').split('?')[0];
    if (ruta === TAREA) {
      if (!esVercel(req)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('No está'); return; }
      await tareaDelDia(sitio);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Hecho.');
      return;
    }
    if (req.headers.host !== DIRECCION) {
      if (req.method === 'GET' || req.method === 'HEAD') res.writeHead(308, { Location: `${sitio}${req.url?.startsWith('/') && !req.url.startsWith('//') ? req.url : '/'}`, 'Cache-Control': 'no-store' }).end();
      else res.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Esta dirección no es de la tienda.');
      return;
    }
    // Lo pide una página que quedó abierta desde antes de publicar esta versión. Con un «no está», se carga de nuevo sola.
    if (ruta.startsWith('/assets/')) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('No está'); return; }
    mantenerDespues(res);
    // Vercel escribe `x-real-ip` encima de lo que mande la visita: no se puede inventar.
    await atender(req, res, { sitio, conexion: String(req.headers['x-real-ip'] ?? '') });
  } catch (e) { siFalla(e, req, res, anotar); }
}
