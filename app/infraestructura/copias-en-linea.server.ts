// Las copias de seguridad de la tienda publicada: van a Vercel Blob, en privado, comprimidas y con fecha de vencimiento.
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { put } from '@vercel/blob';
import type { Copias } from '../aplicacion/copiar.ts';

export const copiasEnLinea: Copias = {
  async guardar(nombre, copia, dias) {
    const bytes = await promisify(gzip)(JSON.stringify(copia), { level: 9 });
    await put(nombre, bytes, { access: 'private', allowOverwrite: true, contentType: 'application/gzip', ttlDays: dias, abortSignal: AbortSignal.timeout(20_000) });
  },
};
