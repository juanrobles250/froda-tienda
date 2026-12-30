// Achica una foto como lo haría el teléfono del equipo: en varios anchos, cada uno por debajo del peso que le toca.
import sharp, { type Sharp } from 'sharp';
import { anchoDePrevia, anchosPara, CALIDADES, topeDe } from '../app/dominio/foto.ts';

export interface Achicada { ancho: number; alto: number; anchos: number[]; tamanos: Uint8Array[]; previa: Uint8Array }

export async function achicar(entera: Sharp, hasta = 1440): Promise<Achicada> {
  const { data, info } = await entera.resize({ width: hasta, withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  const base = () => sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
  const comprimir = async (ancho: number, tipo: 'webp' | 'jpeg') => {
    for (const quality of CALIDADES) {
      const b = await base().resize({ width: ancho })[tipo]({ quality }).toBuffer();
      if (b.length <= topeDe(ancho) * (tipo === 'jpeg' ? 2 : 1) || quality === CALIDADES.at(-1)) return new Uint8Array(b);
    }
    throw new Error('sin calidad');
  };
  const anchos = anchosPara(info.width), ancho = anchos.at(-1)!;
  return { ancho, alto: Math.round((info.height * ancho) / info.width), anchos, tamanos: await Promise.all(anchos.map((a) => comprimir(a, 'webp'))), previa: await comprimir(anchoDePrevia(anchos), 'jpeg') };
}
