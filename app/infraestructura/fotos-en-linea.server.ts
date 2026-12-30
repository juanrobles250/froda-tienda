// Las fotos de la tienda publicada, en un depósito privado de Supabase. Salen siempre por la dirección de la tienda.
import type { DepositoFotos } from '../aplicacion/puertos.ts';
import { NOMBRE_DE_FOTO } from '../dominio/foto.ts';

export interface Deposito { /** https://….supabase.co */ url: string; /** La llave del servidor. Nunca sale de ahí. */ llave: string; caja?: string }
const ESPERA = 15_000;

export function fotosEnLinea({ url, llave, caja = 'fotos' }: Deposito): DepositoFotos {
  // Las llaves nuevas (sb_secret_…) van solo en `apikey`; las de antes, en las dos.
  const permiso = { apikey: llave, ...(llave.startsWith('sb_') ? {} : { Authorization: `Bearer ${llave}` }) };
  const pedir = (ruta: string, init: RequestInit = {}) => fetch(`${url}/storage/v1/object/${ruta}`, { ...init, headers: { ...init.headers, ...permiso }, signal: AbortSignal.timeout(ESPERA) });
  const exigir = async (r: Response, que: string) => { if (!r.ok) throw new Error(`No se pudo ${que}: el depósito de fotos contestó ${r.status}`); await r.body?.cancel(); };
  const propia = (n: string) => { if (!NOMBRE_DE_FOTO.test(n)) throw new Error('Nombre de foto no válido'); return n; };
  return {
    async guardar(nombre, bytes) {
      // Si se repite porque se cortó la conexión, es la misma foto: se vuelve a poner.
      const cabeceras = { 'Content-Type': nombre.endsWith('.webp') ? 'image/webp' : 'image/jpeg', 'x-upsert': 'true' };
      await exigir(await pedir(`${caja}/${propia(nombre)}`, { method: 'POST', headers: cabeceras, body: bytes as Uint8Array<ArrayBuffer> }), 'guardar la foto');
    },
    async leer(nombre) {
      if (!NOMBRE_DE_FOTO.test(nombre)) return null;
      const r = await pedir(`${caja}/${nombre}`);
      if (r.ok) return new Uint8Array(await r.arrayBuffer());
      const texto = await r.text();
      // El depósito contesta 400 cuando no la tiene, y dice «not_found» adentro.
      if (r.status === 404 || (r.status === 400 && /not.?found/i.test(texto))) return null;
      throw new Error(`No se pudo leer la foto: el depósito contestó ${r.status}`);
    },
    async borrar(nombres) {
      if (!nombres.length) return;
      await exigir(await pedir(caja, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: nombres.map(propia) }) }), 'borrar las fotos');
    },
  };
}
