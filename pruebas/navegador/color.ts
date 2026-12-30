import sharp from 'sharp';

type Punto = [number, number, number];
const ANCHO = 720;
const N = 24;

async function pixeles(foto: string | Buffer) {
  const { data, info } = await sharp(foto).rotate().toColorspace('srgb').removeAlpha().resize({ width: ANCHO }).raw().toBuffer({ resolveWithObject: true });
  return { alto: info.height, media: (x: number, y: number, w: number, h: number): Punto => { const s: Punto = [0, 0, 0]; for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) for (let c = 0; c < 3; c++) s[c]! += data[(j * ANCHO + i) * 3 + c]!; return s.map((v) => v / (w * h)) as Punto; } };
}
const distancia = (a: Punto, b: Punto) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));

/** Cuánto cambió el color, de 0 a 255 por canal: en la zona de control del manual fotográfico y en el peor sector de toda la foto. */
export async function diferencia(antes: string | Buffer, despues: Buffer, control: string): Promise<{ zona: number; peor: number; color: string }> {
  const [a, b] = [await pixeles(antes), await pixeles(despues)];
  const busca = [1, 3, 5].map((i) => parseInt(control.slice(i, i + 2), 16)) as Punto;
  let [mejor, donde] = [Infinity, [0, 0] as [number, number]];
  for (let y = 0; y + N <= a.alto; y += N / 2) for (let x = 0; x + N <= ANCHO; x += N / 2) { const d = distancia(a.media(x, y, N, N), busca); if (d < mejor) { mejor = d; donde = [x, y]; } }
  if (mejor > 4) throw new Error(`No encontré la zona ${control} en el original (la más parecida difiere en ${mejor.toFixed(1)})`);
  let peor = 0;
  const [w, h] = [Math.floor(ANCHO / 12), Math.floor(Math.min(a.alto, b.alto) / 15)];
  for (let j = 0; j < 15; j++) for (let i = 0; i < 12; i++) peor = Math.max(peor, distancia(a.media(i * w, j * h, w, h), b.media(i * w, j * h, w, h)));
  const queda = b.media(...donde, N, N);
  return { zona: distancia(a.media(...donde, N, N), queda), peor, color: queda.map((v) => Math.round(v)).join(',') };
}
export { CONTROL } from '../../semilla/carpeta-de-fotos.ts';
