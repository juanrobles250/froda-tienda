// De un pedido por la red a la tienda, y la respuesta de vuelta. Lo usan la tienda de esta computadora (iniciar.mjs) y la publicada (publicar/funcion.mjs).
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** `maximo` es lo más que puede pesar lo que mandan. `comprimir` devuelve cómo se achica la respuesta, o `null` si de eso se ocupa otro. */
export const crearAtencion = (manejar, { maximo, comprimir = () => null }) => async (req, res, { sitio, conexion }) => {
  const url = new URL(`${sitio}${req.url.startsWith('/') ? req.url : '/'}`);
  const headers = new Headers();
  // De dónde viene lo dice quien recibe el pedido, no quien lo manda.
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && k !== 'x-conexion') headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  headers.set('x-conexion', conexion);
  const cancelar = new AbortController();
  res.on('close', () => { if (!res.writableFinished) cancelar.abort(); });
  const init = { method: req.method, headers, signal: cancelar.signal };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (Number(req.headers['content-length'] ?? 0) > maximo) { res.writeHead(413).end(); return; }
    let leidos = 0;
    const tope = new Transform({ transform(t, _, listo) { leidos += t.length; listo(leidos > maximo ? new Error('demasiado grande') : null, t); } });
    req.on('error', (e) => tope.destroy(e));
    init.body = Readable.toWeb(req.pipe(tope)); init.duplex = 'half';
  }
  const r = await manejar(new Request(url, init));
  if (cancelar.signal.aborted) { await r.body?.cancel(); return; } // Se fue antes: ya no hay a quién contestarle.
  const salida = Object.fromEntries(r.headers);
  const galletas = r.headers.getSetCookie();
  if (galletas.length) salida['set-cookie'] = galletas;
  const achicar = r.body && !salida['content-encoding'] && /^(text\/|application\/(json|xml))/.test(salida['content-type'] ?? '') ? comprimir(req) : null;
  if (achicar) { delete salida['content-length']; salida['content-encoding'] = achicar.nombre; salida.vary = 'Accept-Encoding'; }
  res.writeHead(r.status, salida);
  if (!r.body || req.method === 'HEAD') { res.end(); return; }
  await pipeline(Readable.fromWeb(r.body), ...(achicar ? [achicar.crear()] : []), res);
};

/** Lo que pasa si algo sale mal antes de llegar a la página: se anota, y a quien estaba le queda un aviso que se entiende. */
export function siFalla(e, req, res, anotar) {
  if (e?.code !== 'ERR_STREAM_PREMATURE_CLOSE' && e?.name !== 'AbortError') anotar(`${req.method} ${(req.url ?? '/').split('?')[0]}`, e);
  if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Algo falló. Probá de nuevo.'); else res.destroy();
}
