// Cómo se cargan las fotos desde el teléfono: cada caso de la guía de calidad (RNF6), con archivos de verdad.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page, Route } from '@playwright/test';
import sharp from 'sharp';
import { PESO_MAXIMO } from '../../app/dominio/foto.ts';
import { CONTROL, diferencia } from './color.ts';
import { comoEquipo, expect, ir, lecturas, original, prendaNueva, test, type Tienda } from './tienda.ts';

let carpeta = '';
test.beforeAll(() => { carpeta = mkdtempSync(join(tmpdir(), 'froda-prueba-archivos-')); });
test.afterAll(() => rmSync(carpeta, { recursive: true, force: true }));
const guardar = (nombre: string, datos: Buffer) => { const r = join(carpeta, nombre); writeFileSync(r, datos); return r; };
const BORDO = '#6E1F36';
const ARENA = '#EDE4D3';
/** Arriba bordó y abajo arena: se nota si quedó dada vuelta. */
const lamina = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: ARENA } }).composite([{ input: { create: { width: w, height: Math.floor(h / 2), channels: 3, background: BORDO } }, top: 0, left: 0 }]).png().toBuffer();
const jpg = async (nombre: string, w: number, h: number) => guardar(nombre, await sharp(await lamina(w, h)).jpeg().toBuffer());

const listas = (p: Page) => p.locator('.panel-fotos button.panel-foto');
const elegir = (p: Page, archivos: string[]) => p.locator('input[type=file]').setInputFiles(archivos);
async function abrir(p: Page, t: Tienda, nombre: string) {
  const prenda = await prendaNueva(t, nombre, { sinFoto: true });
  await comoEquipo(p.context(), t);
  await ir(p, `/panel/prendas/${prenda.id}`);
  return prenda;
}
/** El archivo más grande que quedó guardado de cada foto, tal como lo sirve la tienda. */
async function guardadas(p: Page): Promise<Buffer[]> {
  const urls = await listas(p).locator('img').evaluateAll((l) => l.map((i) => (i as HTMLImageElement).srcset.split(', ').at(-1)!.split(' ')[0]!));
  return Promise.all(urls.map(async (u) => (await p.request.get(u)).body()));
}
const color = async (b: Buffer, donde: 'arriba' | 'abajo') => {
  const { width: w, height: h } = await sharp(b).metadata();
  const { channels } = await sharp(await sharp(b).extract({ left: Math.floor(w * 0.3), top: Math.floor(h * (donde === 'arriba' ? 0.1 : 0.8)), width: 40, height: 40 }).png().toBuffer()).stats();
  return channels.slice(0, 3).map((c) => Math.round(c.mean));
};
const parecido = (a: number[], hex: string) => a.every((v, i) => Math.abs(v - parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)) <= 3);

test('JPG, PNG, WebP y una sacada con el teléfono girado: quedan derechas, en el orden elegido y sin la ubicación', async ({ page, tienda }) => {
  await abrir(page, tienda, 'Formatos');
  const girada = guardar('girada.jpg', await sharp(await sharp(await lamina(1200, 1800)).rotate(270).toBuffer()).jpeg().withExif({ IFD0: { Make: 'Telefono de prueba' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '26/1 49/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '65/1 13/1 0/1' } }).withMetadata({ orientation: 6 }).toBuffer());
  const conGps = await sharp(girada).metadata();
  expect(conGps.orientation).toBe(6);
  expect(conGps.exif!.toString('latin1')).toContain('Telefono');
  const png = guardar('recortada.png', await sharp({ create: { width: 1080, height: 1350, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: { create: { width: 500, height: 600, channels: 3, background: BORDO } }, top: 60, left: 290 }]).png().toBuffer());
  const webp = guardar('b.webp', await sharp(await lamina(1080, 1350)).webp({ quality: 95 }).toBuffer());
  await elegir(page, [await jpg('a.jpg', 1200, 1800), png, webp, girada]);
  await expect(listas(page)).toHaveCount(4, { timeout: 15_000 });

  const [a, recortada, b, derecha] = await guardadas(page) as [Buffer, Buffer, Buffer, Buffer];
  const medidas = await Promise.all([a, recortada, b, derecha].map((x) => sharp(x).metadata()));
  expect(medidas.map((m) => Math.round((m.height / m.width) * 100) / 100)).toEqual([1.5, 1.25, 1.25, 1.5]);
  for (const m of medidas) { expect(m.exif).toBeUndefined(); expect(m.xmp).toBeUndefined(); expect(m.orientation).toBeUndefined(); }
  for (const x of [a, b, derecha]) { expect(parecido(await color(x, 'arriba'), BORDO)).toBe(true); expect(parecido(await color(x, 'abajo'), ARENA)).toBe(true); }
  // Lo transparente queda marfil, no negro.
  expect(parecido(await color(recortada, 'abajo'), '#FBF7EF')).toBe(true);
});

test('una de 48 megapíxeles se achica en el teléfono antes de subir', async ({ page, tienda }) => {
  await abrir(page, tienda, 'Pesada');
  const ruido = await sharp({ create: { width: 1500, height: 2000, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).png({ compressionLevel: 1 }).toBuffer();
  const pesada = guardar('pesada.jpg', await sharp(ruido).resize(6000, 8000, { kernel: 'nearest' }).jpeg({ quality: 92 }).toBuffer());
  const original = (await sharp(pesada).metadata()).size ?? (await import('node:fs')).statSync(pesada).size;
  const t = Date.now();
  await elegir(page, [pesada]);
  await expect(listas(page)).toHaveCount(1, { timeout: 45_000 });
  const [guardada] = await guardadas(page) as [Buffer];
  expect(await sharp(guardada).metadata()).toMatchObject({ width: 1440, height: 1920 });
  test.info().annotations.push({ type: 'medida', description: `48 megapíxeles: de ${(original / 1e6).toFixed(1)} MB a ${(guardada.length / 1e6).toFixed(2)} MB la más grande, en ${((Date.now() - t) / 1000).toFixed(1)} s` });
  expect(original).toBeGreaterThan(15e6);
  expect(guardada.length).toBeLessThan(PESO_MAXIMO);
});

test('chicas, horizontales y rotas: cada una dice qué le pasa y las buenas suben igual', async ({ page, tienda }) => {
  await abrir(page, tienda, 'Problemas');
  await elegir(page, [
    await jpg('buena.jpg', 1080, 1350), await jpg('chica.jpg', 500, 800), guardar('rota.jpg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(4000, 7)])),
    guardar('lista.jpg', Buffer.from('esto es una lista de compras, no una foto')), guardar('iphone.heic', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(3000, 1)])),
    await jpg('borrosa.jpg', 800, 1000), await jpg('apaisada.jpg', 1800, 1200), await jpg('finita.jpg', 1080, 2400),
  ]);
  await expect(listas(page)).toHaveCount(4, { timeout: 20_000 });
  await expect(page.locator('.subiendo progress')).toHaveCount(0);
  const problemas = page.locator('.panel-fotos .error');
  await expect(problemas).toHaveText([/demasiado chica: tiene que tener 600/, /No se puede leer\. Probá con la foto en JPG/, /No se puede leer\. Probá con la foto en JPG/, /No se puede leer\. Probá con la foto en JPG/]);
  await expect(page.getByRole('button', { name: /^Reintentar/ })).toHaveCount(0); // Mandarlas de nuevo no las arregla.
  await expect(page.locator('.panel-nota')).toHaveText([/menos de 1080 píxeles de ancho: se puede ver borrosa/, /Es horizontal y el manual pide verticales/, /Es muy alargada/]);
  for (let quedan = 4; quedan; quedan--) await page.getByRole('button', { name: 'Sacarla' }).first().click();
  await expect(problemas).toHaveCount(0);
  await page.reload();
  await expect(listas(page)).toHaveCount(4);
});

test('si se corta internet a la mitad, se reintenta sin perder ni repetir ninguna', async ({ page, tienda, browserName }) => {
  await abrir(page, tienda, 'Cortes');
  // En el motor de Safari, Playwright no ve el contenido del envío y lo reenvía vacío: ahí las que "llegaron" tampoco se guardan.
  const chrome = browserName === 'chromium';
  const llegaSinRespuesta = async (r: Route) => { expect((await r.fetch()).ok()).toBe(chrome); await r.abort('connectionreset'); };
  let vez = 0;
  await page.route('**/fotos', async (r) => {
    if (r.request().method() !== 'POST') return r.continue();
    vez += 1;
    if (vez === 2) return r.abort('connectionreset'); // No llegó.
    if (vez === 3) return llegaSinRespuesta(r);
    if (vez === 5) { await page.waitForTimeout(1000); return llegaSinRespuesta(r); } // Es la última: nada vuelve a leer la lista.
    return r.continue();
  });
  // Mientras suben, ninguna desaparece ni aparece dos veces: las demás no saltan de lugar.
  const elegidas = await Promise.all([1, 2, 3, 4, 5].map((n) => jpg(`${n}.jpg`, 1080, 1350)));
  const cuantas = await page.locator('.panel-seccion#fotos').evaluateHandle((e) => {
    const vistas = new Set<number>();
    new MutationObserver(() => vistas.add(e.querySelectorAll('.panel-fotos > li').length)).observe(e, { childList: true, subtree: true });
    return vistas;
  });
  await elegir(page, elegidas);
  await expect.poll(() => vez, { timeout: 20_000 }).toBe(5);
  await expect(page.locator('.subiendo progress')).toHaveCount(0);
  await expect(listas(page)).toHaveCount(chrome ? 3 : 2); // La tercera, si llegó, se reconoce sola.
  await expect(page.getByText('Se cortó la conexión.')).toHaveCount(chrome ? 2 : 3);
  await page.getByRole('button', { name: chrome ? 'Reintentar las 2' : 'Reintentar las 3' }).click();
  await expect(listas(page)).toHaveCount(5, { timeout: 15_000 });
  await expect(page.locator('.subiendo')).toHaveCount(0);
  expect(vez).toBe(chrome ? 7 : 8);
  expect(await cuantas.evaluate((v) => [...v])).toEqual([5]);
  await page.reload();
  await expect(listas(page)).toHaveCount(5);
});

test('si se corta justo después de guardar una foto, no se pierde lo que se venía escribiendo', async ({ page, tienda }) => {
  await abrir(page, tienda, 'Corte al final');
  const descripcion = page.getByRole('textbox', { name: /^Descripción/ });
  await descripcion.fill('Lo que venía escribiendo.');
  const lee = await lecturas(page);
  lee.cortar();
  await elegir(page, [await jpg('1.jpg', 1080, 1350)]);
  await expect(page.getByText('Sin conexión: probamos de nuevo en un momento.')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.subiendo')).toHaveCount(1);
  await expect(descripcion).toHaveValue('Lo que venía escribiendo.');
  lee.volver();
  await expect(listas(page)).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('.subiendo')).toHaveCount(0);
  await expect(descripcion).toHaveValue('Lo que venía escribiendo.');
  await expect(page.getByText('Hay cambios sin guardar.')).toBeVisible();
});

test('el orden, la parte que se ve y el borrado se notan igual en la selección y en la ficha', async ({ page, tienda }) => {
  await abrir(page, tienda, 'Orden de fotos');
  await elegir(page, [await jpg('1.jpg', 1080, 1350), await jpg('2.jpg', 1200, 1800), await jpg('3.jpg', 1200, 1800)]);
  await expect(listas(page)).toHaveCount(3, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Publicar', exact: true }).click();
  await expect(page.getByText(/Publicada el/)).toBeVisible();
  await expect(page.getByText('La publicamos: ya se ve en la tienda.')).toBeVisible();
  const claves = () => listas(page).locator('img').evaluateAll((l) => l.map((i) => /fotos\/([a-z0-9]+)-/.exec((i as HTMLImageElement).src)![1]!));
  const [una, dos, tres] = await claves();

  await page.getByRole('button', { name: 'Editar la foto 3' }).click();
  const hoja = page.getByRole('dialog');
  await hoja.getByText('Detalle', { exact: true }).click();
  await hoja.getByLabel('Qué parte se ve').fill('10');
  await hoja.getByRole('button', { name: 'Guardar la foto' }).click();
  await expect(page.locator('.panel-fotos')).toContainText('Detalle');
  await page.getByRole('button', { name: 'Editar la foto 3' }).click();
  await hoja.getByRole('button', { name: 'Poner primera' }).click();
  await expect.poll(claves).toEqual([tres, una, dos]);
  await expect(hoja).toHaveCount(0); // Hasta que termina de bajar.
  await expect(page.locator('.panel-fotos > li').first()).toContainText(/Principal.*Detalle/s);
  await page.getByRole('button', { name: 'Editar la foto 2' }).click();
  await hoja.getByRole('button', { name: 'Quitar la foto' }).click();
  await expect.poll(claves).toEqual([tres, dos]);

  await ir(page, '/prendas');
  const tarjeta = page.locator('.tarjeta').filter({ hasText: 'Orden de fotos' }).locator('img');
  await expect(tarjeta).toHaveAttribute('src', new RegExp(`${tres}-`));
  await expect(tarjeta).toHaveCSS('object-position', '50% 10%');
  await page.getByRole('link', { name: 'Orden de fotos' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Orden de fotos');
  const pista = page.locator('.ficha-foto img, .ficha-fotos img');
  await expect(pista).toHaveCount(2);
  await expect(pista.first()).toHaveAttribute('src', new RegExp(`${tres}-`));
  await expect(pista.first()).toHaveCSS('object-position', '50% 10%');
  // La que se quitó ya no se puede abrir ni con el enlace directo.
  expect((await page.request.get(`/fotos/${una}-720.webp`)).status()).toBe(404);
  expect((await page.request.get(`/fotos/${una}-720.jpg`)).status()).toBe(404);
});

test('entran doce por prenda: si se eligen más, quedan las primeras doce', async ({ page, tienda }) => {
  await abrir(page, tienda, 'Muchas fotos');
  const foto = await jpg('m.jpg', 720, 900);
  await elegir(page, Array.from({ length: 14 }, () => foto));
  await expect(page.getByText('Ya están las 12 fotos que entran.')).toBeVisible();
  await expect(listas(page)).toHaveCount(12, { timeout: 20_000 });
  await expect(page.locator('.subiendo')).toHaveCount(0);
});

test('el color de la prenda no cambia al subir la foto: tres puntos por canal como máximo', async ({ page, tienda }) => {
  await abrir(page, tienda, 'Color');
  await elegir(page, CONTROL.map(([n]) => original(n)));
  await expect(listas(page)).toHaveCount(3, { timeout: 45_000 });
  const fotos = await guardadas(page);
  for (const [i, [n, hex, que]] of CONTROL.entries()) {
    const d = await diferencia(original(n), fotos[i]!, hex);
    test.info().annotations.push({ type: 'medida', description: `Froda-${n}, ${que}: ${d.zona.toFixed(1)} en la zona, ${d.peor.toFixed(1)} en el peor sector (queda ${d.color})` });
    expect(d.zona, `${que}, zona de control`).toBeLessThanOrEqual(3);
    expect(d.peor, `${que}, peor sector`).toBeLessThanOrEqual(3);
  }
});
