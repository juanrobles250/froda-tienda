// Pasear por la tienda: después de cada cambio de página las hojas abren y cierran, y volver deja todo donde estaba.
import type { Page } from '@playwright/test';
import { medir } from './margenes.ts';
import { demorar, dibujado, expect, ir, lista, prendaNueva, test } from './tienda.ts';

const hoja = (p: Page) => p.locator('dialog[open]');
async function abrirYCerrar(p: Page, boton: string) {
  await p.getByRole('button', { name: boton, exact: false }).first().click();
  await expect(hoja(p)).toBeVisible();
  await hoja(p).getByRole('button', { name: 'Cerrar' }).first().click();
  await expect(hoja(p)).toHaveCount(0);
}

test('las hojas abren después de cada cambio de página', async ({ page }) => {
  await ir(page, '/');
  await page.locator('.tarjeta a').first().click();
  await expect(page.locator('.ficha-foto')).toBeVisible();
  await abrirYCerrar(page, 'Ver la foto 1 entera');
  const anterior = await page.getByRole('heading', { level: 1 }).textContent();
  await page.locator('.tarjeta a').first().click(); // De una ficha a otra, por «Combina con».
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(anterior!);
  await abrirYCerrar(page, 'Ver la foto 1 entera');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(anterior!);
  await abrirYCerrar(page, 'Ver la foto 1 entera');
  await page.getByRole('button', { name: 'Menú' }).click();
  await hoja(page).getByRole('link', { name: 'La selección' }).click(); // La hoja del menú se está yendo cuando cambia la página.
  await expect(page.getByRole('heading', { level: 1, name: 'La selección' })).toBeVisible();
  await abrirYCerrar(page, 'Filtrar');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await hoja(page).locator('.pastilla').first().click();
  await expect(page).toHaveURL(/\?/);
  await hoja(page).getByRole('button', { name: 'Cerrar' }).click();
  await page.locator('.tarjeta a').first().click();
  await expect(page.locator('.ficha-foto')).toBeVisible();
  await abrirYCerrar(page, 'Ver la foto 1 entera');
  await page.goBack();
  await expect(page).toHaveURL(/\/prendas\?/);
  await abrirYCerrar(page, 'Filtrar');
  await page.getByRole('link', { name: 'Quitar todos' }).click();
  await abrirYCerrar(page, 'Filtrar');
});

test('al abrir una hoja con el dedo no queda ningún botón recuadrado', async ({ page }) => {
  const recuadro = () => page.evaluate(() => { const e = document.activeElement!; const c = getComputedStyle(e); return e.matches(':focus-visible') && c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0 ? e.textContent : null; });
  for (const [ruta, boton] of [['/', 'Menú'], ['/prendas', 'Filtrar'], ['/prendas/chaleco-con-botones-de-estrella', 'Ver la foto 1 entera'], ['/prendas/chaleco-con-botones-de-estrella', 'Sumar a la bolsa']] as const) {
    await ir(page, ruta);
    await page.getByRole('button', { name: boton, exact: true }).filter({ visible: true }).first().tap();
    await expect(hoja(page)).toBeVisible();
    expect(await recuadro(), boton).toBeNull();
  }
});

test('volver de una ficha deja la selección donde estaba', async ({ page }) => {
  await ir(page, '/prendas');
  const quinta = page.locator('.tarjeta').nth(4);
  await quinta.scrollIntoViewIfNeeded();
  const antes = await page.evaluate(() => Math.round(scrollY));
  expect(antes).toBeGreaterThan(300);
  await quinta.locator('a').click();
  await expect(page.locator('.ficha-foto')).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'La selección' })).toBeVisible();
  await lista(page);
  await expect.poll(async () => Math.abs((await page.evaluate(() => Math.round(scrollY))) - antes)).toBeLessThanOrEqual(2);
});

test('RNF8 · si la respuesta tarda, se ve que está en camino, y donde se tocó', async ({ page }) => {
  await ir(page, '/prendas');
  const [arriba, barra] = [page.locator('.en-camino'), page.locator('.barra-compra')];
  let llegan = await demorar(page);
  await page.locator('.tarjeta', { hasText: 'Chaleco con botones de estrella' }).locator('a').first().click();
  await expect.poll(() => dibujado(arriba)).toBeGreaterThan(0.2);
  expect(await arriba.evaluate((e) => [getComputedStyle(e).animationDelay, e.getBoundingClientRect().top])).toEqual(['0.3s', 0]); // Lo que llega antes no muestra nada.
  llegan();
  await expect(barra).toBeVisible();
  await expect(arriba).toHaveCount(0);
  expect(await dibujado(barra)).toBe(0);

  // Al sumar a la bolsa no cambia la página: sale en la barra, al lado del botón.
  llegan = await demorar(page);
  if (await page.locator('.pastilla input').count()) await page.locator('.pastilla input:enabled').first().check();
  await barra.getByRole('button', { name: 'Sumar a la bolsa' }).click();
  await expect.poll(() => dibujado(barra)).toBeGreaterThan(0.2);
  await expect(arriba).toBeHidden();
  llegan();
  await expect(hoja(page)).toBeVisible();
  expect(await dibujado(barra)).toBe(0);
});

test('tocar un botón mientras la página cambia no la traba', async ({ page }) => {
  await ir(page, '/prendas');
  await page.locator('.tarjeta a').first().click();
  await expect(page.locator('.ficha-foto')).toBeVisible();
  await page.waitForTimeout(600);
  for (const cuando of ['antes', 'durante'] as const) {
    const anterior = await page.getByRole('heading', { level: 1 }).textContent();
    await page.evaluate(async (cuando) => {
      const tocar = () => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Ver la foto 1 entera')!.click();
      const original = document.startViewTransition;
      const empezo = new Promise<void>((listo) => {
        if (!original) return listo();
        document.startViewTransition = function (this: Document, ...a: Parameters<typeof original>) { const t = original.apply(document, a); void t.ready.then(() => listo(), () => listo()); return t; } as typeof original;
      });
      document.querySelector<HTMLAnchorElement>('.tarjeta a')!.click();
      if (cuando === 'antes') return tocar();
      await empezo; tocar(); if (original) document.startViewTransition = original;
    }, cuando);
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(anterior!);
    await page.waitForTimeout(700);
    if (cuando === 'durante') { await expect(hoja(page)).toBeVisible(); await hoja(page).getByRole('button', { name: 'Cerrar' }).click(); }
    await expect(hoja(page)).toHaveCount(0);
    await abrirYCerrar(page, 'Ver la foto 1 entera');
  }
});

// Va última: deja la tienda con muchas prendas.
test('con muchas prendas la selección va de a tandas, sin huecos, y al volver están las mismas', async ({ page, tienda }) => {
  test.setTimeout(90_000);
  for (let i = 0; i < 24; i += 6) await Promise.all(Array.from({ length: 6 }, (_, j) => prendaNueva(tienda, `Prenda ${i + j + 1} de la tanda`)));
  await ir(page, '/prendas');
  const cuantas = parseInt((await page.locator('.catalogo-barra [role=status]').textContent())!, 10);
  expect(cuantas).toBeGreaterThan(28);
  const cartas = page.locator('.tarjeta');
  const mas = page.getByRole('link', { name: 'Ver más prendas' });
  await expect(cartas).toHaveCount(28);

  // Con el botón a la vista, ninguna fila queda por la mitad.
  expect(await medir(page, 'selección con más para ver', [390, 320, 768, 1280])).toEqual([]);
  for (const ancho of [390, 768, 1280]) {
    await page.setViewportSize({ width: ancho, height: 800 });
    const filas = await cartas.filter({ visible: true }).evaluateAll((l) => { const f = new Map<number, number>(); for (const e of l) { const c = e.getBoundingClientRect(); const y = Math.round(c.top); f.set(y, (f.get(y) ?? 0) + Math.round(c.width)); } return [...f.values()]; });
    expect(Math.max(...filas) - Math.min(...filas), `a ${ancho}: ${filas.join(', ')}`).toBeLessThanOrEqual(8);
  }

  await page.setViewportSize({ width: 390, height: 664 });
  await mas.scrollIntoViewIfNeeded();
  const donde = () => cartas.nth(27).evaluate((e) => Math.round(e.getBoundingClientRect().top));
  const antes = await donde();
  await mas.click();
  await expect(cartas).toHaveCount(Math.min(56, cuantas));
  await expect(page).toHaveURL(/hasta=56/);
  await expect(cartas.nth(28).getByRole('link')).toBeFocused();
  expect(Math.abs(await donde() - antes)).toBeLessThanOrEqual(1);

  const lejos = cartas.nth(30);
  await lejos.scrollIntoViewIfNeeded();
  const alto = await page.evaluate(() => Math.round(scrollY));
  await lejos.getByRole('link').click();
  await expect(page.locator('.ficha-foto')).toBeVisible();
  await page.goBack();
  await expect(cartas).toHaveCount(Math.min(56, cuantas));
  await expect.poll(async () => Math.abs((await page.evaluate(() => Math.round(scrollY))) - alto)).toBeLessThanOrEqual(2);

  // Un filtro empieza otra vez por la primera tanda.
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await page.locator('dialog[open] .pastilla', { hasText: 'Pruebas' }).click();
  await expect(page).not.toHaveURL(/hasta=/);
  await expect(page.locator('.catalogo-barra [role=status]')).toHaveText('24 prendas');
});
