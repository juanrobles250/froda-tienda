// Las fotos de las prendas de la tienda de prueba: se achican como lo haría el teléfono del equipo y se guardan por el mismo camino.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import sharp from 'sharp';
import type { DepositoFotos } from '../app/aplicacion/puertos.ts';
import type { PanelDePrendas } from '../app/aplicacion/puertos-panel.ts';
import { recibirFoto } from '../app/aplicacion/recibir-foto.ts';
import { anchosPara, CALIDADES, topeDe } from '../app/dominio/foto.ts';
import { achicar, type Achicada } from './achicar.ts';
import { archivoDe } from './carpeta-de-fotos.ts';
import type { FotoSembrada, PrendaSembrada } from './prendas.ts';

const LISTAS = 'node_modules/.cache/froda-fotos';

/** `carpeta` es la que dice `carpetaDeFotos`. */
export function ponerFotosDe(carpeta: string, panel: PanelDePrendas, fotos: DepositoFotos) {
  const lista = async ([cual, , , , recorte]: FotoSembrada): Promise<Achicada> => {
    const archivo = archivoDe(carpeta, cual);
    // Achicar una foto tarda; la próxima siembra la toma ya lista, salvo que cambie la foto, el recorte o las medidas.
    const guardada = join(LISTAS, createHash('sha256').update(JSON.stringify([archivo, statSync(archivo).mtimeMs, CALIDADES, anchosPara(1440).map((a) => [a, topeDe(a)]), ...(recorte ? [recorte] : [])])).digest('hex').slice(0, 20));
    if (existsSync(guardada)) return deserialize(readFileSync(guardada)) as Achicada;
    let entera = sharp(archivo).rotate().toColorspace('srgb');
    if (recorte) {
      const { autoOrient: { width, height } } = await sharp(archivo).metadata();
      const [izquierda, arriba, tamano] = recorte.map((n) => n / 100) as [number, number, number];
      const parte = await entera.raw().toBuffer({ resolveWithObject: true });
      entera = sharp(parte.data, { raw: { width: parte.info.width, height: parte.info.height, channels: parte.info.channels } })
        .extract({ left: Math.round(izquierda * width), top: Math.round(arriba * height), width: Math.floor(tamano * width), height: Math.floor(tamano * height) });
    }
    const hechas = await achicar(entera);
    mkdirSync(LISTAS, { recursive: true });
    writeFileSync(guardada, serialize(hechas));
    return hechas;
  };

  return async (id: string, p: PrendaSembrada): Promise<void> => {
    const listas = await Promise.all(p.fotos.map(async (f) => ({ f, ...(await lista(f)) })));
    for (const { f: [cual, plano, focoX, focoY], tamanos, previa } of listas) {
      const r = await recibirFoto({ panel, fotos }, id, randomUUID().replaceAll('-', ''), tamanos, previa, { alternativo: '', plano });
      if ('problema' in r) throw new Error(`Foto ${cual}: ${r.problema}`);
      await panel.cambiarFoto({ id: r.foto.id!, alternativo: '', plano, focoX, focoY });
    }
  };
}
