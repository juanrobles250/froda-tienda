// Las fotos que tenía cada prenda en el panel anterior (R41). Son para que el equipo la reconozca: van aparte de las de la tienda, donde no salen nunca.
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import sharp from 'sharp';
import type { DepositoFotos } from '../app/aplicacion/puertos.ts';
import { archivoDe } from '../app/dominio/foto.ts';
import { achicar } from '../semilla/achicar.ts';
import type { DelPanel, Referencia } from './del-panel.ts';

const HASTA = 720; // Se ven chicas en las listas y a un tercio de la pantalla en la ficha.
const A_LA_VEZ = 4;

/** `carpeta` tiene los archivos con el nombre que dice cada prenda, por ejemplo FR-012.jpg. Una que falta o que está dañada no frena el pase: se avisa cuál es. */
export async function guardarReferencias({ productos }: DelPanel, carpeta: string, fotos: DepositoFotos): Promise<{ referencias: Map<string, Referencia>; sinFoto: string[] }> {
  const estan = new Map(readdirSync(carpeta).map((n) => [n.toLowerCase(), join(carpeta, n)]));
  const [referencias, sinFoto] = [new Map<string, Referencia>(), [] as string[]];
  const fila = productos.filter((p) => p.active === 1 && p.photo);
  const una = async (): Promise<void> => {
    for (let p = fila.shift(); p; p = fila.shift()) {
      const archivo = estan.get(basename(p.photo!).toLowerCase());
      try {
        if (!archivo) throw new Error('no está');
        const { ancho, alto, anchos, tamanos } = await achicar(sharp(await readFile(archivo)).rotate().toColorspace('srgb'), HASTA);
        const r: Referencia = { clave: randomUUID().replaceAll('-', ''), formato: 'webp', ancho, alto, anchos };
        await Promise.all(anchos.map((a, i) => fotos.guardar(archivoDe(r, a), tamanos[i]!)));
        referencias.set(p.code, r);
      } catch { sinFoto.push(p.code); }
    }
  };
  await Promise.all(Array.from({ length: A_LA_VEZ }, una));
  return { referencias, sinFoto: sinFoto.sort() };
}
