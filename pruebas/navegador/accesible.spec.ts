// Que la tienda se pueda usar con lector de pantalla, con teclado y sin animaciones.
import type { Locator, Page } from '@playwright/test';
import { sinFaltas } from './axe.ts';
import { comoEquipo, completar, enElPedido, expect, ir, otra, prendaNueva, quieta, sesion, sumar, test } from './tienda.ts';

test.beforeEach(() => { test.setTimeout(60_000); });

const ancha = (p: Page) => p.setViewportSize({ width: 1280, height: 800 });
const angosta = (p: Page) => p.setViewportSize({ width: 390, height: 664 });

test('axe no encuentra faltas en la tienda', async ({ page, tienda, context }) => {
  const mal: string[] = [];
  const ruta = '/prendas/chaleco-con-botones-de-estrella';
  for (const r of ['/', '/prendas', ruta, '/como-comprar', '/cambios', '/arrepentimiento', '/consultas', '/privacidad', '/cuenta/entrar', '/cuenta/crear', '/cuenta/olvide', '/cuenta/clave/x', '/no-existe', '/bolsa', '/cita']) { await ir(page, r); mal.push(...await sinFaltas(page, r)); }
  await ancha(page);
  for (const r of ['/', '/prendas', ruta, '/cita']) { await ir(page, r); mal.push(...await sinFaltas(page, `${r} a 1280`)); }
  await angosta(page);
  for (const [r, boton] of [['/', 'Menú'], ['/prendas', 'Filtrar'], [ruta, 'Ver la foto 1 entera']] as const) {
    await ir(page, r);
    await page.getByRole('button', { name: boton }).first().click();
    await quieta(page);
    mal.push(...await sinFaltas(page, `hoja «${boton}»`));
  }
  await context.addCookies((await (await sesion(tienda, 'clienta')).storageState()).cookies);
  await ir(page, '/cuenta');
  mal.push(...await sinFaltas(page, 'mi cuenta'));
  expect(mal).toEqual([]);
});

test('axe no encuentra faltas al pedir una cita, y se puede pedir solo con el teclado', async ({ page }) => {
  const mal: string[] = [];
  await ir(page, '/cita');
  // El segundo día tiene todas sus horas. Hoy puede quedar una sola, y con una las flechas no tienen a dónde ir.
  await page.locator('.dia').nth(1).press('Enter');
  await expect(page.locator('.dia').nth(1)).toHaveAttribute('aria-current', 'date');
  await page.getByRole('button', { name: 'Confirmar la cita' }).press('Enter');
  await expect(page.locator('.error').first()).toBeVisible();
  mal.push(...await sinFaltas(page, 'la cita con errores'));
  // El foco quedó en las horas: se elige con las flechas y se sigue con Tab.
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.pastilla input:checked')).toHaveCount(1);
  await page.keyboard.press('Tab'); await page.keyboard.type('Carla Prueba');
  await page.keyboard.press('Tab'); await page.keyboard.type('3815550199');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: /^Te esperamos, Carla/ })).toBeVisible();
  mal.push(...await sinFaltas(page, 'la cita confirmada'));
  await page.getByRole('button', { name: 'Cancelar la cita' }).press('Enter');
  await quieta(page);
  mal.push(...await sinFaltas(page, 'hoja de cancelar la cita'));
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Cancelar la cita' })).toBeFocused();
  expect(mal).toEqual([]);
});

test('axe no encuentra faltas en la compra', async ({ page, tienda }) => {
  const mal: string[] = [];
  const prenda = await prendaNueva(tienda, 'Blusa accesible');
  await sumar(page, prenda.slug);
  await quieta(page);
  mal.push(...await sinFaltas(page, 'hoja de la bolsa'));
  await ir(page, '/bolsa');
  mal.push(...await sinFaltas(page, 'bolsa'));
  await ir(page, '/compra');
  await page.getByRole('button', { name: 'Confirmar el pedido' }).click();
  await expect(page.locator('.error').first()).toBeVisible();
  mal.push(...await sinFaltas(page, 'compra con errores'));
  await completar(page, otra());
  await page.getByText('Retiro en el showroom').click();
  await page.locator('.compra-pasos').getByText('Transferencia').click();
  await page.getByRole('button', { name: 'Confirmar el pedido' }).click();
  await enElPedido(page);
  mal.push(...await sinFaltas(page, 'pedido'));
  expect(mal).toEqual([]);
});

test('axe no encuentra faltas en el panel', async ({ page, tienda, context }) => {
  const mal: string[] = [];
  const prenda = await prendaNueva(tienda, 'Blusa del panel accesible', { talles: ['S', 'M'] });
  await comoEquipo(context, tienda);
  for (const r of ['/panel', '/panel/pedidos', '/panel/prendas', '/panel/prendas/nueva', `/panel/prendas/${prenda.id}`, '/panel/ajustes', '/panel/arrepentimientos']) { await ir(page, r); mal.push(...await sinFaltas(page, r.replace(prenda.id, 'una'))); }
  await ir(page, `/panel/prendas/${prenda.id}`);
  await page.getByRole('button', { name: 'Editar la foto 1' }).click();
  await quieta(page);
  mal.push(...await sinFaltas(page, 'hoja de la foto'));
  expect(mal).toEqual([]);
});

/** Avanza con Tab hasta llegar a algo. En el camino, todo lo que recibe el foco tiene que verse marcado. */
async function tabHasta(p: Page, a: Locator, maximo = 60): Promise<number> {
  await expect(a.first()).toBeAttached();
  for (let n = 1; n <= maximo; n++) {
    await p.keyboard.press('Tab');
    const marcado = await p.evaluate(() => {
      const e = document.activeElement as HTMLElement;
      if (e === document.body) return true;
      const con = [e, e.closest('label'), e.closest('.tarjeta'), e.closest('.renglon')].filter(Boolean) as HTMLElement[];
      return con.some((x) => { const s = getComputedStyle(x); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; });
    });
    expect(marcado, `sin marca de foco: ${await p.evaluate(() => document.activeElement!.outerHTML.slice(0, 120))}`).toBe(true);
    if (await a.first().evaluate((e) => e === document.activeElement)) return n;
  }
  throw new Error(`no se llega con Tab en ${maximo} pasos`);
}

test('se puede comprar solo con el teclado', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de teclado', { talles: ['S', 'M'] });
  await ir(page, '/prendas');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Ir al contenido' })).toBeFocused();
  await page.keyboard.press('Enter');
  await tabHasta(page, page.getByRole('link', { name: prenda.nombre }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: prenda.nombre })).toBeVisible();
  await tabHasta(page, page.getByRole('radio', { name: 'S', exact: true }));
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'M', exact: true })).toBeChecked();
  const comprar = page.getByRole('button', { name: 'Sumar a la bolsa' }).filter({ visible: true });
  await tabHasta(page, comprar);
  await page.keyboard.press('Enter');
  const hoja = page.getByRole('dialog', { name: 'Sumada a la bolsa' });
  await expect(hoja).toBeVisible();
  expect(await hoja.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  await tabHasta(page, hoja.getByRole('link', { name: 'Continuar con la compra' }), 6);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Tu compra' })).toBeVisible();
  const d = otra();
  for (const [campo, valor] of [['Nombre y apellido', 'Carla Teclado'], ['Mail', d.mail], ['Teléfono', d.telefono]] as const) { await tabHasta(page, page.getByLabel(campo)); await page.keyboard.type(valor); }
  const elegir = async (nombre: RegExp) => { const r = page.getByRole('radio', { name: nombre }); await tabHasta(page, page.getByRole('radio', { name: nombre }).locator('xpath=ancestor::*[self::fieldset or @role="radiogroup"][1]//input').first()); for (let i = 0; i < 4 && !(await r.isChecked()); i++) await page.keyboard.press(i === 0 ? 'Space' : 'ArrowDown'); await expect(r).toBeChecked(); };
  await elegir(/^Retiro en el showroom/);
  await elegir(/^Transferencia/);
  await tabHasta(page, page.getByRole('button', { name: 'Confirmar el pedido' }));
  await page.keyboard.press('Enter');
  await enElPedido(page);
});

test('Escape cierra cada hoja y el foco vuelve a donde estaba', async ({ page }) => {
  for (const [ruta, boton] of [['/', 'Menú'], ['/prendas', 'Filtrar'], ['/prendas/chaleco-con-botones-de-estrella', 'Ver la foto 1 entera']] as const) {
    await ir(page, ruta);
    const b = page.getByRole('button', { name: boton, exact: true });
    await b.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('dialog[open]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(b).toBeFocused();
  }
});

test('al cambiar de página, el lector de pantalla empieza por la página nueva', async ({ page }) => {
  await ir(page, '/');
  await page.getByRole('link', { name: 'Cómo comprar' }).filter({ visible: true }).last().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cómo comprar' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('contenido');
  await expect(page).toHaveTitle(/Cómo comprar/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'es-AR');
});

test.describe('con las animaciones apagadas en el teléfono', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('nada se mueve y todo sigue andando', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { largas: string[] }).largas = []; document.addEventListener('animationstart', (e) => { const a = e.target instanceof Element && e.target.getAnimations().find((x) => (x.effect?.getTiming().duration as number) > 1); if (a) (window as unknown as { largas: string[] }).largas.push((e as AnimationEvent).animationName); }, true); });
    await ir(page, '/');
    await expect(page.locator('.encabezado .enc-logo svg mask')).toHaveCount(0);
    await page.locator('.tarjeta a').first().click();
    await expect(page.locator('.ficha-foto')).toBeVisible();
    await page.getByRole('button', { name: 'Ver la foto 1 entera' }).click();
    const y = await page.locator('dialog[open]').evaluate((d) => new Promise<number>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(d.getBoundingClientRect().top)))));
    expect(y).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { largas: string[] }).largas)).toEqual([]);
  });
});
