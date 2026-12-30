// De dónde salen las fotos de la tienda de prueba. Las de FRODA están en la computadora de quien la maneja y no en el repositorio:
// en cualquier otra, como la de GitHub, se dibujan unas inventadas con los mismos nombres.
// No se parecen a las de verdad, pero tienen sus proporciones y pesan parecido: lo que se prueba es el camino que hace la foto.
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import inventado from './inventado.json' with { type: 'json' };
import type { FotoSembrada, PrendaSembrada } from './prendas.ts';
import datos from './prendas.json' with { type: 'json' };

export const INVENTADAS = 'node_modules/.cache/froda-fotos-inventadas';
/** Las zonas que midió el manual fotográfico en la sesión: camisa blanca, chaleco marfil y satén negro. */
export const CONTROL: [foto: number, color: string, que: string][] = [[25, '#D6D8DC', 'camisa blanca'], [38, '#DADBD9', 'chaleco marfil'], [4, '#16171A', 'satén negro']];
const COLORES: Record<string, string> = { Marfil: '#E0D9CB', Blanco: '#DCDDDF', Crudo: '#D9CDB8', Beige: '#C9B394', Negro: '#1A1B1E', Marrón: '#5B3D2E', Suela: '#8A5A3A', Bordó: '#6E1F36', Verde: '#4C5B45', 'Azul marino': '#1F2A44', 'Rosa pálido': '#E3C4C2' };

/** Las que tienen número son de la sesión, y las que tienen fecha y hora, de Lina. */
export const archivoDe = (carpeta: string, foto: FotoSembrada[0]) => (typeof foto === 'number' ? join(carpeta, '05-sesion-de-fotos', `Froda-${foto}.jpg`) : join(carpeta, 'Lina/estilo-sesion', `${foto}.jpg`));

/** Una pared con la luz de costado y una prenda con pliegues. Sale siempre igual, para que una prueba dé siempre lo mismo. */
async function dibujar(archivo: string, foto: FotoSembrada[0], color: string): Promise<void> {
  const [ancho, alto] = typeof foto === 'number' ? [1800, 2700] : [1800, 2400];
  const h = (300 * alto) / ancho;
  let azar = Number(String(foto).replace(/\D/g, '').slice(-7));
  const siguiente = () => (azar = (azar * 48_271 + 11) % 2_147_483_647) / 2_147_483_647;
  const pliegues = Array.from({ length: 16 }, () => { const x = 92 + siguiente() * 116; return `<path d="M${x} 190Q${x + siguiente() * 20 - 10} ${h - 130} ${x * 1.2 - 30} ${h - 62}" stroke="${siguiente() < 0.5 ? '#000' : '#FFF'}" stroke-opacity=".16" stroke-width="${1 + siguiente() * 4}" fill="none"/>`; });
  const prenda = `M112 78q38 26 76 0l34 34-20 26-6 52 36 ${h - 250}H68l36-${h - 250}-6-52-20-26z`;
  const dibujo = `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}" viewBox="0 0 300 ${h}"><defs><linearGradient id="luz"><stop stop-color="#EFE9DD"/><stop offset="1" stop-color="#C6B9A5"/></linearGradient><clipPath id="p"><path d="${prenda}"/></clipPath></defs>
    <rect width="300" height="${h}" fill="url(#luz)"/><rect y="${h - 48}" width="300" height="48" fill="#AC9073"/>
    <path d="${prenda}" fill="${color}"/><g clip-path="url(#p)">${pliegues.join('')}</g></svg>`;
  const [w, a] = [ancho / 3, alto / 3];
  const trama = await sharp(Uint8Array.from({ length: w * a }, () => 96 + siguiente() * 64), { raw: { width: w, height: a, channels: 1 } }).resize(ancho, alto).toColorspace('srgb').raw().toBuffer({ resolveWithObject: true });
  mkdirSync(dirname(archivo), { recursive: true });
  await sharp(Buffer.from(dibujo)).composite([{ input: trama.data, raw: trama.info, blend: 'soft-light' }]).removeAlpha().jpeg({ quality: 92 }).withIccProfile('srgb').toFile(archivo);
}

/** La carpeta de FRODA, si está. Si no, la de las inventadas, con las que hagan falta. */
export async function carpetaDeFotos(pedida = process.env.FOTOS_FRODA, conDatos = false): Promise<string> {
  const deFroda = pedida ?? join(homedir(), 'OneDrive/Desktop/Froda');
  if (existsSync(deFroda)) return deFroda;
  if (pedida) throw new Error(`No encuentro la carpeta de Froda en ${pedida}.`);
  console.log('Las fotos de FRODA no están en esta computadora: van unas inventadas.');
  const prendas = [...datos.prendas, ...(conDatos ? [...inventado.prendas, ...inventado.deAntes] : [])] as PrendaSembrada[];
  const faltan = new Map(prendas.flatMap((p) => (p.fotos ?? []).map(([foto]) => [foto, p.color] as const)).filter(([foto]) => !existsSync(archivoDe(INVENTADAS, foto))));
  await Promise.all([...faltan].map(([foto, color]) => dibujar(archivoDe(INVENTADAS, foto), foto, CONTROL.find(([n]) => n === foto)?.[1] ?? COLORES[color] ?? '#A8937F')));
  return INVENTADAS;
}
