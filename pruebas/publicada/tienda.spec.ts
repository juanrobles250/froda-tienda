// La tienda publicada, con el navegador y como la va a usar el equipo: cerrada al público, sin mails y con las fotos en otro servicio. R42 a R44.
import { readFileSync } from 'node:fs';
import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import sharp from 'sharp';
import { sinFaltas } from '../navegador/axe.ts';
import { medir } from '../navegador/margenes.ts';
import { completar, confirmar, enElPedido, hojasQuietas, ir, otra, quieta, sumar } from '../navegador/tienda.ts';

const cuentas = JSON.parse(readFileSync('semilla/cuentas.json', 'utf8')) as Record<'equipo' | 'clienta', { mail: string; clave: string }>;
/** Lo que dice el navegador cuando algo no anda: un programa que falla, algo que frenan las cabeceras o un archivo que falta. */
const vigilar = async (c: BrowserContext, fallas: string[]) => {
  c.on('page', (p) => {
    p.on('pageerror', (e) => fallas.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') fallas.push(m.text()); });
    p.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) fallas.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  });
  await c.addInitScript(hojasQuietas);
};
const test = base.extend<{ fallas: string[]; equipo: Page }>({
  baseURL: async ({}, usar) => { await usar(process.env.PUBLICADA_URL!); },
  fallas: async ({}, usar) => { const f: string[] = []; await usar(f); expect(f).toEqual([]); },
  context: async ({ context, fallas }, usar) => { await vigilar(context, fallas); await usar(context); },
  // Una persona del equipo que ya entró, en su teléfono.
  equipo: async ({ browser, fallas, baseURL }, usar) => {
    const c = await browser.newContext({ baseURL: baseURL! }); await vigilar(c, fallas);
    const p = await c.newPage();
    await ir(p, '/panel');
    await p.getByRole('textbox', { name: 'Mail' }).fill(cuentas.equipo.mail); await p.getByRole('textbox', { name: 'Contraseña' }).fill(cuentas.equipo.clave);
    await p.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(p).toHaveURL('/panel'); await expect(p.getByText('Vendido hoy')).toBeVisible();
    await usar(p); await c.close();
  },
});
const boton = (p: Page, nombre: string) => p.getByRole('button', { name: nombre, exact: true });
const puerta = async (p: Page, abrir: boolean) => {
  await ir(p, '/panel/ajustes');
  await boton(p, abrir ? 'Abrirla' : 'Cerrarla').click();
  await p.getByRole('dialog').getByRole('button', { name: abrir ? 'Abrirla al público' : 'Cerrarla' }).click();
  await expect(p.getByRole('heading', { name: abrir ? 'Abierta al público' : 'Cerrada al público' })).toBeVisible();
};

test('R42 · cerrada: de afuera, la tapa; el equipo la recorre y sabe que es la única que la ve', async ({ page, equipo }) => {
  const mal: string[] = [];
  await ir(page, '/prendas');
  await expect(page).toHaveURL('/pronto');
  mal.push(...await medir(page, 'la tapa'), ...await sinFaltas(page, 'la tapa'));
  await page.getByRole('link', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Entrá a tu cuenta' })).toBeVisible();
  // R44 · Sin quien mande los mails, nadie crea una cuenta ni espera un enlace que no va a llegar.
  await expect(page.getByRole('link', { name: 'Creá una' })).toHaveCount(0);
  mal.push(...await medir(page, 'entrar, sin mails'), ...await sinFaltas(page, 'entrar, sin mails'));
  await ir(page, '/cuenta/olvide');
  await expect(page.getByText('Pedile un enlace nuevo a quien administra la tienda')).toBeVisible();
  mal.push(...await medir(page, 'la olvidó, sin mails'), ...await sinFaltas(page, 'la olvidó, sin mails'));
  await ir(page, '/cuenta/crear');
  await expect(page).toHaveURL('/pronto');

  for (const r of ['/', '/prendas', '/panel', '/panel/ajustes', '/panel/mas', '/panel/clientas?ver=web']) {
    await ir(equipo, r);
    if (!r.startsWith('/panel')) await expect(equipo.getByText('Cerrada al público')).toBeVisible();
    mal.push(...await medir(equipo, `el equipo en ${r}`), ...await sinFaltas(equipo, `el equipo en ${r}`));
  }
  expect(mal).toEqual([]);
});

test('el equipo carga una prenda con su foto, la publica y la vende', async ({ equipo: p }) => {
  await ir(p, '/panel/prendas/nueva');
  await p.getByLabel('Nombre').first().fill('Blusa publicada'); await p.getByLabel('Tipo').fill('Blusas'); await p.getByLabel('Color').first().fill('Marfil');
  await p.locator('[name=precio]').fill('45.000');
  await p.locator('[name=talle-nombre]').first().fill('M'); await p.locator('[name=talle-libres]').first().fill('1');
  await boton(p, 'Guardar y sumar fotos').click();
  await expect(p).toHaveURL(/\/panel\/prendas\/[0-9a-f-]{36}/);
  const foto = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: '#6E1F36' } }).jpeg().toBuffer();
  await p.locator('input[type=file]').first().setInputFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: foto });
  await expect(p.getByRole('button', { name: 'Editar la foto 1' })).toBeVisible({ timeout: 20_000 });
  // La foto viaja achicada al otro servicio, y vuelve por la dirección de la tienda con su color.
  const img = p.getByRole('button', { name: 'Editar la foto 1' }).locator('img');
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  expect(new URL(await img.evaluate((i: HTMLImageElement) => i.currentSrc)).pathname).toMatch(/^\/fotos\/[a-f0-9]{32}-\d+\.(webp|jpg)$/);
  const bytes = await (await p.request.get(await img.evaluate((i: HTMLImageElement) => i.currentSrc))).body();
  const [r, g, b] = [...await sharp(bytes).resize(1, 1).removeAlpha().raw().toBuffer()] as [number, number, number];
  expect(Math.max(Math.abs(r - 0x6e), Math.abs(g - 0x1f), Math.abs(b - 0x36))).toBeLessThan(4);
  await boton(p, 'Publicar').click();
  await expect(p.getByRole('link', { name: 'Verla en la tienda' })).toBeVisible();

  await ir(p, '/panel/vender');
  await p.getByRole('searchbox').fill('Blusa publicada');
  await p.locator('.talle-op').first().click();
  await boton(p, 'Ver la cuenta').click();
  await p.getByRole('radio', { name: 'Efectivo', exact: true }).first().check();
  await boton(p, 'Registrar la venta').click();
  await expect(p.getByText('Venta cargada')).toBeVisible();
  await ir(p, '/panel');
  await expect(p.getByText('$ 45.000').first()).toBeVisible();
});

test('R44 · abierta, una clienta compra sin cuenta, y ninguna pantalla dice que le llega un mail', async ({ page, equipo }) => {
  const mal: string[] = [];
  await puerta(equipo, true);
  try {
    await ir(page, '/');
    await expect(page.getByText('Cerrada al público')).toHaveCount(0);
    await ir(page, '/prendas');
    await sumar(page, (await page.locator('a[href^="/prendas/"]').first().getAttribute('href'))!.split('/').pop()!);
    const paginas: [string, string][] = [];
    const leer = async (donde: string) => { paginas.push([donde, await page.locator('body').innerText()]); mal.push(...await medir(page, donde), ...await sinFaltas(page, donde)); };
    await ir(page, '/cuenta/crear'); await expect(page).toHaveURL('/cuenta/entrar');
    await ir(page, '/como-comprar'); await leer('cómo comprar, sin mails');
    await ir(page, '/arrepentimiento'); await leer('arrepentimiento, sin mails');
    await ir(page, '/compra'); await leer('la compra, sin mails');
    await completar(page, otra());
    await page.getByText('Retiro en el showroom').click();
    await page.locator('.compra-pasos').getByText('Efectivo').click();
    await confirmar(page); await enElPedido(page); await quieta(page);
    await leer('el pedido, sin mails');
    for (const [donde, texto] of paginas) expect([donde, /te (?:lo )?mandamos (?:un|el|por) |por mail|te llega un mail|revisá tu mail/i.exec(texto)?.[0]]).toEqual([donde, undefined]);
    // El equipo ve que le toca avisar a mano.
    const numero = /Pedido (\d+)/.exec(await page.title())![1]!;
    await ir(equipo, `/panel/pedidos?buscar=${numero}`);
    await equipo.locator('.renglon a, a.renglon').first().click();
    await expect(equipo.getByRole('heading', { level: 1 })).toContainText(numero);
  } finally { await puerta(equipo, false); }
  await ir(page, '/prendas');
  await expect(page).toHaveURL('/pronto');
  expect(mal).toEqual([]);
});
