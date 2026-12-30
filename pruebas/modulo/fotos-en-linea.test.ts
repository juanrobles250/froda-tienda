// El depósito de fotos de la tienda publicada (E9), contra una imitación del de Supabase.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fotosEnLinea } from '../../app/infraestructura/fotos-en-linea.server.ts';
import { depositoDeFotos, LLAVE_DE_FOTOS as LLAVE, type Deposito } from '../deposito-de-prueba.ts';

const NOMBRE = `${'a1'.repeat(16)}-720.webp`, OTRO = `${'b2'.repeat(16)}-320.jpg`;
let d: Deposito, url: string;
beforeAll(async () => { d = await depositoDeFotos(); ({ url } = d); });
afterAll(() => d.cerrar());

describe('RNF6 · las fotos en internet', () => {
  const bytes = new Uint8Array([1, 2, 3, 250, 0, 7]);
  it('guarda, lee lo mismo que guardó y borra; repetir por un corte no falla ni duplica', async () => {
    const f = fotosEnLinea({ url, llave: LLAVE });
    await f.guardar(NOMBRE, bytes); await f.guardar(NOMBRE, bytes); await f.guardar(OTRO, bytes);
    expect([...d.guardadas].map(([n, x]) => [n, x.tipo])).toEqual([[NOMBRE, 'image/webp'], [OTRO, 'image/jpeg']]);
    expect(await f.leer(NOMBRE)).toEqual(bytes);
    await f.borrar([NOMBRE, OTRO]); await f.borrar([]);
    expect(await f.leer(NOMBRE)).toBeNull(); expect(d.guardadas.size).toBe(0);
  });

  it('nadie llega a otra cosa del depósito con un nombre armado', async () => {
    const f = fotosEnLinea({ url, llave: LLAVE }); const antes = d.pedidos.length;
    for (const malo of ['../secretos/clave.jpg', 'a.webp', `${NOMBRE}?x=1`, `${'a'.repeat(32)}-720.svg`, '']) {
      expect(await f.leer(malo)).toBeNull();
      await expect(f.guardar(malo, bytes)).rejects.toThrow('Nombre de foto no válido');
      await expect(f.borrar([malo])).rejects.toThrow('Nombre de foto no válido');
    }
    expect(d.pedidos.length).toBe(antes);
  });

  it('una que no está se distingue de un depósito que no anda o de una llave mala', async () => {
    const f = fotosEnLinea({ url, llave: LLAVE });
    expect(await f.leer(NOMBRE)).toBeNull();
    await expect(fotosEnLinea({ url, llave: 'otra' }).leer(NOMBRE)).rejects.toThrow('403');
    d.roto = true;
    try {
      await expect(f.leer(NOMBRE)).rejects.toThrow('503'); await expect(f.guardar(NOMBRE, bytes)).rejects.toThrow('No se pudo guardar la foto'); await expect(f.borrar([NOMBRE])).rejects.toThrow('No se pudo borrar');
    } finally { d.roto = false; }
  });

  it('la llave va como la pide Supabase: las nuevas solo en su cabecera, las de antes también como permiso', async () => {
    const f = fotosEnLinea({ url, llave: LLAVE }); await f.leer(NOMBRE);
    expect(d.pedidos.at(-1)!.cabeceras.authorization).toBeUndefined();
    await fotosEnLinea({ url, llave: 'eyJ.vieja' }).leer(NOMBRE).catch(() => null);
    expect(d.pedidos.at(-1)!.cabeceras.authorization).toBe('Bearer eyJ.vieja');
  });
});
