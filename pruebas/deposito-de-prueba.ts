// Imitaciones de los dos depósitos de la tienda publicada: el de fotos (Supabase Storage) y el de copias (Vercel Blob).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export const LLAVE_DE_FOTOS = 'sb_secret_de_prueba', LLAVE_DE_COPIAS = 'vercel_blob_rw_prueba_secreto';
interface Guardada { tipo: string | undefined; bytes: Buffer }
export interface Deposito { url: string; guardadas: Map<string, Guardada>; /** Los depósitos que se crearon, como se pidieron. */ cajas: Set<string>; pedidos: { ruta: string; metodo: string; cabeceras: IncomingMessage['headers'] }[]; /** Deja de andar, como cuando se cae el servicio. */ roto: boolean; cerrar(): Promise<void> }

async function levantar(atender: (d: Deposito, req: IncomingMessage, ruta: string, cuerpo: Buffer, contestar: (estado: number, que: object) => void, res: ServerResponse) => void): Promise<Deposito> {
  const d: Deposito = { url: '', guardadas: new Map(), cajas: new Set(), pedidos: [], roto: false, cerrar: () => new Promise((listo) => { s.close(() => listo()); s.closeAllConnections(); }) };
  const s = createServer(async (req, res) => {
    const partes: Buffer[] = []; for await (const p of req) partes.push(p as Buffer);
    const ruta = decodeURIComponent(req.url!);
    d.pedidos.push({ ruta, metodo: req.method!, cabeceras: req.headers });
    const contestar = (estado: number, que: object) => { res.writeHead(estado, { 'Content-Type': 'application/json' }).end(JSON.stringify(que)); };
    if (d.roto) contestar(503, { message: 'no anda' }); else atender(d, req, ruta, Buffer.concat(partes), contestar, res);
  }).listen(0, '127.0.0.1');
  await new Promise((listo) => s.once('listening', listo));
  d.url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  return d;
}

export const depositoDeFotos = (): Promise<Deposito> => levantar((d, req, ruta, cuerpo, contestar, res) => {
  if (req.headers.apikey !== LLAVE_DE_FOTOS) { contestar(403, { statusCode: '403', error: 'Unauthorized' }); return; }
  if (req.method === 'POST' && ruta === '/storage/v1/bucket') { if (d.cajas.has(cuerpo.toString())) contestar(409, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }); else { d.cajas.add(cuerpo.toString()); contestar(200, { name: 'fotos' }); } return; }
  const nombre = /^\/storage\/v1\/object\/fotos\/([^/]+)$/.exec(ruta)?.[1];
  if (req.method === 'POST' && nombre) {
    if (d.guardadas.has(nombre) && req.headers['x-upsert'] !== 'true') { contestar(400, { statusCode: '409', error: 'Duplicate' }); return; }
    d.guardadas.set(nombre, { tipo: req.headers['content-type'], bytes: cuerpo }); contestar(200, { Key: `fotos/${nombre}` }); return;
  }
  if (req.method === 'GET' && nombre) {
    const f = d.guardadas.get(nombre);
    if (f) res.writeHead(200, { 'Content-Type': f.tipo }).end(f.bytes); else contestar(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
    return;
  }
  if (req.method === 'DELETE' && ruta === '/storage/v1/object/fotos') { for (const n of (JSON.parse(cuerpo.toString()) as { prefixes: string[] }).prefixes) d.guardadas.delete(n); contestar(200, []); return; }
  contestar(404, {});
});

export const depositoDeCopias = (): Promise<Deposito> => levantar((d, req, ruta, cuerpo, contestar) => {
  const nombre = new URL(ruta, 'http://x').searchParams.get('pathname');
  if (req.headers.authorization !== `Bearer ${LLAVE_DE_COPIAS}`) { contestar(403, { error: { code: 'forbidden', message: 'Access denied' } }); return; }
  if (req.method !== 'PUT' || !nombre) { contestar(404, { error: { code: 'not_found', message: 'x' } }); return; }
  if (req.headers['x-vercel-blob-access'] !== 'private') { contestar(400, { error: { code: 'bad_request', message: 'el depósito es privado' } }); return; }
  if (d.guardadas.has(nombre) && req.headers['x-allow-overwrite'] !== '1') { contestar(400, { error: { code: 'bad_request', message: 'This blob already exists' } }); return; }
  d.guardadas.set(nombre, { tipo: req.headers['x-content-type'] as string, bytes: cuerpo });
  contestar(200, { url: `${d.url}/${nombre}`, downloadUrl: `${d.url}/${nombre}?download=1`, pathname: nombre, contentType: 'application/gzip', contentDisposition: 'attachment', etag: 'x' });
});
