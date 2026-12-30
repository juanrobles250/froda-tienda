// Con señal lenta la página se ve antes de que el programa termine de bajar: lo que se toca en ese rato no se pierde.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { comoEquipo, completar, confirmar, enElPedido, expect, ir, lista, otra, prendaNueva, sumar, test } from './tienda.ts';

/** Abre la página con el programa demorado. */
async function abrirLenta(p: Page, ruta: string) {
  await p.route('**/assets/*.js', async (r) => { await new Promise((s) => setTimeout(s, 1500)); await r.continue(); });
  await p.goto(ruta, { waitUntil: 'commit' });
}
const arrancar = async (p: Page) => { expect(await p.evaluate(() => Object.keys(document.querySelector('main')!).some((k) => k.startsWith('__react'))), 'el programa ya había arrancado: la prueba no sirve').toBe(false); await lista(p); await p.unroute('**/assets/*.js'); await p.waitForTimeout(200); };

test('el talle elegido', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa temprana', { talles: ['S', 'M'] });
  await abrirLenta(page, `/prendas/${prenda.slug}`);
  await page.getByText('M', { exact: true }).click();
  await arrancar(page);
  await expect(page.getByLabel('M', { exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Sumar a la bolsa' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Continuar con la compra' }).click();
  await expect(page.locator('.resumen-linea')).toContainText('Talle M');
});

test('los datos y las opciones de la compra', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de compra temprana');
  await sumar(page, prenda.slug);
  await abrirLenta(page, '/compra');
  const d = otra();
  await completar(page, d);
  await page.getByText('Retiro en el showroom').click();
  await page.getByText('Efectivo en el showroom').click();
  await arrancar(page);
  await expect(page.getByRole('textbox', { name: 'Mail' })).toHaveValue(d.mail);
  await expect(page.getByRole('radio', { name: 'Retiro en el showroom' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Efectivo en el showroom' })).toBeChecked();
  await expect(page.locator('.cuentas').first()).toContainText('Sin costo');
  await confirmar(page);
  await enElPedido(page);
});

test('lo escrito en el panel al cargar una prenda', async ({ page, tienda, context }) => {
  await comoEquipo(context, tienda);
  await abrirLenta(page, '/panel/prendas/nueva');
  await page.getByLabel('Nombre').fill('Blusa escrita temprano');
  await page.getByLabel('Precio').fill('8500');
  await page.getByLabel('Descripción').fill('De algodón.');
  await page.getByLabel('Talle', { exact: true }).fill('38');
  await arrancar(page);
  await expect(page.getByLabel('Nombre')).toHaveValue('Blusa escrita temprano');
  await expect(page.getByLabel('Descripción')).toHaveValue('De algodón.');
  await expect(page.getByLabel('Talle', { exact: true })).toHaveValue('38');
  await expect(page.getByText('Se ve $ 8.500.')).toBeVisible();
  await expect(page.locator('.vista-titulo')).toHaveText('Blusa escrita temprano');
  await expect(page.getByText('Hay cambios sin guardar.')).toBeVisible();
});

test('las fotos que ya abrió', async ({ page }) => {
  await abrirLenta(page, '/prendas/chaleco-con-botones-de-estrella');
  test.skip(!(await page.evaluate(() => 'commandForElement' in HTMLButtonElement.prototype)), 'este navegador abre las hojas recién con el programa');
  await page.getByRole('button', { name: 'Ver la foto 1 entera' }).click();
  await expect(page.getByRole('dialog', { name: /^Fotos de/ })).toBeVisible();
  await arrancar(page);
  await expect(page.getByRole('dialog', { name: /^Fotos de/ })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('las fotos: baje antes o después de que arranque el programa, ninguna queda tapada', async ({ page }) => {
  await abrirLenta(page, '/');
  const tapadas = () => page.evaluate(() => [...document.querySelectorAll('.foto[data-ver="no"]')].filter((f) => { const { top, bottom } = f.getBoundingClientRect(); return top < innerHeight * 0.9 && bottom > 0; }).length);
  await page.locator('.tarjeta').nth(2).evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await arrancar(page);
  expect(await tapadas()).toBe(0);
  // Las que todavía no vio esperan con el velo y se descubren al llegar.
  await expect(page.locator('.foto[data-ver="no"]')).not.toHaveCount(0);
  for (const foto of await page.locator('.foto').all()) {
    await foto.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await expect.poll(tapadas).toBe(0);
  }
  await expect(page.locator('.foto[data-ver="no"]')).toHaveCount(0);
});

// La selección y la bolsa no usan la negrita de los rótulos, pero los filtros y la compra sí.
test('las letras de la marca están listas antes de abrir una hoja o seguir con la compra', async ({ page }) => {
  const pedidas: string[] = [];
  page.on('request', (r) => { if (r.resourceType() === 'font') pedidas.push(r.url()); });
  const faltan = () => page.evaluate(() => [...document.fonts].filter((f) => !f.family.includes('respaldo') && f.status !== 'loaded').map((f) => `${f.family} ${f.weight} ${f.style}`));
  for (const ruta of ['/bolsa', '/prendas']) { await ir(page, ruta); await expect.poll(faltan, ruta).toEqual([]); }
  const antes = pedidas.length;
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByRole('dialog', { name: 'Filtros' })).toBeVisible();
  expect(pedidas.slice(antes)).toEqual([]);
});

test('cuando llegan las letras de FRODA no se mueve nada, tampoco en un Android', async ({ browser, browserName, tienda }) => {
  test.skip(browserName !== 'chromium', 'es por las letras que traen los Android');
  // Un Android no tiene Georgia ni Arial: ahí esos nombres son Noto Serif y Roboto. Van los archivos donde la página busca las del teléfono.
  const [serif, cursiva, comun, negrita] = ['noto-serif/files/noto-serif-latin-400-normal', 'noto-serif/files/noto-serif-latin-400-italic', 'roboto/files/roboto-latin-400-normal', 'roboto/files/roboto-latin-700-normal']
    .map((f) => `url(data:font/woff2;base64,${readFileSync(`node_modules/@fontsource/${f}.woff2`, 'base64')})`);
  const tiene: Record<string, string | undefined> = { 'Noto Serif': serif, 'Noto Serif Italic': cursiva, Roboto: comun, 'Roboto Bold': negrita };
  const enAndroid = (css: string) => `${css.replace(/local\(["']?([^"')]+)["']?\)/g, (_, n: string) => tiene[n] ?? 'local("no está")')}
    @font-face{font-family:Georgia;src:${serif}}@font-face{font-family:Georgia;font-style:italic;src:${cursiva}}@font-face{font-family:Arial;src:${comun}}@font-face{font-family:Arial;font-weight:600;src:${negrita}}`;
  const mal: string[] = [];
  await Promise.all([360, 390, 412].map(async (ancho) => {
    const contexto = await browser.newContext({ baseURL: tienda.url, viewport: { width: ancho, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', bypassCSP: true });
    const p = await contexto.newPage();
    let soltar = () => {};
    let llegan = Promise.resolve();
    await p.route(/\.css$/, async (r) => { const x = await r.fetch(); await r.fulfill({ response: x, body: enAndroid(await x.text()) }); });
    await p.route(/\.woff2$/, async (r) => { await llegan; await r.continue(); });
    const donde = () => p.locator('h1, h2, h3, p, li, a, button').filter({ visible: true }).evaluateAll((l) => l.map((e) => { const c = e.getBoundingClientRect(); return { que: e.textContent!.trim().slice(0, 40), y: c.top + scrollY, alto: c.height }; }));
    for (const ruta of ['/', '/prendas', '/prendas/chaleco-con-botones-de-estrella', '/cita', '/como-comprar', '/cambios']) {
      llegan = new Promise((r) => { soltar = r; });
      await p.goto(ruta, { waitUntil: 'commit' });
      await lista(p);
      await p.waitForFunction(() => [...document.fonts].some((f) => /respaldo/.test(f.family) && f.status === 'loaded') || [...document.fonts].some((f) => /Georgia/.test(f.family) && f.status === 'loaded'));
      const letra = () => p.evaluate(() => document.fonts.check('500 20px "Cormorant Garamond"'));
      expect(await letra(), 'las letras ya habían llegado: la prueba no sirve').toBe(false);
      const antes = await donde();
      soltar();
      await expect.poll(letra).toBe(true);
      await p.evaluate(() => document.fonts.ready);
      const despues = await donde();
      const movido = antes.map((a, i) => ({ ...a, px: Math.max(Math.abs(a.y - despues[i]!.y), Math.abs(a.alto - despues[i]!.alto)) })).filter((x) => x.px > 2);
      if (movido.length) mal.push(`${ruta} a ${ancho}: «${movido[0]!.que}» y ${movido.length - 1} más, hasta ${Math.max(...movido.map((x) => x.px)).toFixed(0)} px`);
    }
    await contexto.close();
  }));
  expect(mal).toEqual([]);
});
