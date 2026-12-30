import { randomBytes } from 'node:crypto';
import { renderToReadableStream } from 'react-dom/server';
import { isRouteErrorResponse, ServerRouter, type EntryContext } from 'react-router';
import { anotar } from './infraestructura/anotar.server.ts';
import { servicios } from './infraestructura/servicios.server.ts';

export { anotar };

/** Primero la foto y las letras, después los programas: con mala señal la prenda se ve antes. React Router no tiene una opción para esto. */
function programasDespues(): TransformStream<Uint8Array, Uint8Array> {
  const [leer, escribir] = [new TextDecoder(), new TextEncoder()];
  return new TransformStream({
    transform(parte, c) { c.enqueue(escribir.encode(leer.decode(parte, { stream: true }).replaceAll('rel="modulepreload"', 'rel="modulepreload" fetchpriority="low"'))); },
  });
}

export default async function responder(request: Request, estado: number, cabeceras: Headers, contexto: EntryContext): Promise<Response> {
  // Cada página lleva una clave nueva: el navegador solo corre los programas que la tienen.
  const nonce = randomBytes(16).toString('base64');
  let codigo = estado;
  const cuerpo = await renderToReadableStream(<ServerRouter context={contexto} url={request.url} nonce={nonce} />, {
    nonce, signal: request.signal,
    onError(e) { if (!request.signal.aborted) { codigo = 500; anotar('al armar la página', e); } },
  });
  cabeceras.set('Content-Type', 'text/html; charset=utf-8');
  cabeceras.set('Content-Security-Policy', [
    "default-src 'none'", `script-src 'self' 'nonce-${nonce}'`, "style-src 'self'", "style-src-attr 'unsafe-inline'", "img-src 'self' blob: data:", "font-src 'self'",
    "connect-src 'self'", "manifest-src 'self'", "form-action 'self'", "frame-ancestors 'none'", "base-uri 'none'",
  ].join('; '));
  return new Response(cuerpo.pipeThrough(programasDespues()), { status: codigo, headers: cabeceras });
}

/** Un pedido mal armado, como los que mandan los robots, no es una falla de la tienda: no se anota. */
export function handleError(error: unknown, { request }: { request: Request }) {
  if (isRouteErrorResponse(error) && error.status < 500) return;
  if (!request.signal.aborted) anotar(new URL(request.url).pathname, error);
}

/** Lo llama el servidor cada tanto: vence reservas y manda los mails pendientes. */
export async function mantener(sitio: string): Promise<void> { await (await servicios()).mantenimiento(sitio); }
/** Una vez por día, en la tienda publicada: lo mismo y la copia de seguridad. La copia se hace aunque lo otro falle, que es cuando más falta puede hacer. */
export async function tareaDelDia(sitio: string): Promise<void> {
  let bien = true;
  try { await mantener(sitio); } catch (e) { bien = false; anotar('mantenimiento', e); }
  await (await servicios()).copiaDelDia?.();
  if (!bien) throw new Error('La copia se guardó, pero falló el mantenimiento.');
}
