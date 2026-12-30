// R31 · La cámara de verdad del navegador, mirando un video con dos etiquetas. Chrome lo usa en lugar de la cámara.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import encodeQR from 'qr';
import sharp from 'sharp';
import { codigosDe, comoEquipo, expect, ir, prendaNueva, test } from './tienda.ts';

/** Una etiqueta en la mano: chica, un poco torcida y con luz despareja. */
async function cuadro(texto: string | null): Promise<Buffer> {
  const filas = texto ? encodeQR(texto, 'raw', { ecc: 'medium', border: 2 }) : [];
  const d = filas.flatMap((f, y) => f.map((x, i) => (x ? `M${i} ${y}h1v1h-1z` : ''))).join('');
  const lado = 260 / (filas.length || 1);
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><defs><linearGradient id="l"><stop stop-color="#cfc4b2"/><stop offset="1" stop-color="#8d7f6c"/></linearGradient></defs><rect width="1280" height="720" fill="url(#l)"/>
    ${texto ? `<g transform="translate(500 210) rotate(9)"><rect x="-14" y="-14" width="520" height="312" rx="12" fill="#f4f0ea"/><path transform="scale(${lado})" d="${d}" fill="#26211d" shape-rendering="crispEdges"/></g>` : ''}</svg>`)).blur(0.8).jpeg({ quality: 82 }).toBuffer();
}
const carpeta = resolve('resultados/camara'), video = join(carpeta, `etiquetas-${process.pid}.mjpeg`);
/** Treinta cuadros por segundo: algo más de un segundo y medio de cada etiqueta, y lo mismo sin ninguna. Vuelve a empezar solo. */
async function filmar(...textos: string[]) {
  mkdirSync(carpeta, { recursive: true });
  const nada = await cuadro(null), con = await Promise.all(textos.map(cuadro));
  writeFileSync(video, Buffer.concat(con.flatMap((c) => [c, nada]).flatMap((c) => Array.from({ length: 50 }, () => c))));
}

test.use({ semilla: 'gestion', permissions: ['camera'], launchOptions: { args: ['--font-render-hinting=none', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] } });

test('R31 · con la cámara se leen una tras otra, cada una se suma una vez, y al cerrar la cámara se apaga', async ({ page, context, tienda }) => {
  const [una, otra] = [await prendaNueva(tienda, 'Blusa con cámara'), await prendaNueva(tienda, 'Cinto con cámara')];
  // La de la tienda publicada lleva la dirección; mientras tanto, el código solo. Se leen las dos.
  await filmar(`HTTPS://TIENDA.TEST/E/${(await codigosDe(tienda, una.id))[0]}`, (await codigosDe(tienda, otra.id))[0]!);
  await comoEquipo(context, tienda);
  await ir(page, '/panel/vender');
  await page.evaluate(() => {
    const abrir = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => { const s = await abrir(c); (window as { suya?: MediaStream }).suya = s; return s; };
  });
  await page.getByRole('button', { name: 'Escanear una etiqueta' }).click();
  const hoja = page.getByRole('dialog', { name: 'Escanear una etiqueta' }), dice = hoja.locator('.escanear-dice');
  await expect(dice).toHaveText('Sumamos Blusa con cámara, rosa, talle M.', { timeout: 20_000 });
  await expect(dice).toHaveText('Sumamos Cinto con cámara, rosa, talle M.');
  // El video vuelve a mostrar la primera: hay una sola, así que no se suma otra vez.
  await expect(dice).toHaveText('Ya está en la cuenta: Blusa con cámara, rosa, talle M.');
  await hoja.getByRole('button', { name: 'Listo, 2 prendas en la cuenta' }).click();
  await expect(hoja).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as { suya?: MediaStream }).suya!.getTracks().map((t) => t.readyState))).toEqual(['ended']);
  await expect(page.locator('.vender-resumen')).toContainText('2 prendas');
});
