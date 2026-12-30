// La puerta: la tienda cerrada al público y el acceso de cada persona del equipo. R42 y R43.
import type { Page } from '@playwright/test';
import { sinFaltas } from './axe.ts';
import { medir } from './margenes.ts';
import { CLAVE, comoEquipo, expect, guardarClave, ir, otra, prendaNueva, quieta, test } from './tienda.ts';

test.beforeEach(() => { test.setTimeout(90_000); });
const boton = (p: Page, nombre: string) => p.getByRole('button', { name: nombre, exact: true });
const enlace = (p: Page, nombre: string) => p.getByRole('link', { name: nombre, exact: true });

test('R42 · la administradora la cierra y la abre desde Ajustes; mientras, de afuera se ve solo la tapa', async ({ page, tienda, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de la puerta');
  const deAfuera = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  const equipo = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  await comoEquipo(equipo.context(), tienda);
  const mal: string[] = [];

  await ir(equipo, '/panel/ajustes');
  // Lo que se esté escribiendo en los otros ajustes no se pierde.
  await equipo.getByLabel('Horario del showroom').fill('A medio escribir');
  await expect(equipo.getByRole('heading', { name: 'Abierta al público' })).toBeVisible();
  await boton(equipo, 'Cerrarla').click();
  await boton(equipo, 'Dejarla abierta').click();
  await expect(equipo.getByRole('dialog')).toHaveCount(0);
  await ir(deAfuera, '/prendas');
  await expect(deAfuera.getByRole('link', { name: prenda.nombre })).toBeVisible();
  await boton(equipo, 'Cerrarla').click();
  await equipo.getByRole('dialog').getByRole('button', { name: 'Cerrarla' }).click();
  await expect(equipo.getByRole('heading', { name: 'Cerrada al público' })).toBeVisible();
  await expect(equipo.getByLabel('Horario del showroom')).toHaveValue('A medio escribir');

  // Quien la tenía abierta y sigue mirando también llega a la tapa.
  await deAfuera.getByRole('link', { name: prenda.nombre }).click();
  await expect(deAfuera).toHaveURL('/pronto');
  await expect(deAfuera.getByRole('heading', { level: 1 })).toHaveText('Estamos armando la tienda, prenda por prenda');
  await expect(enlace(deAfuera, 'Escribinos por WhatsApp')).toHaveAttribute('href', /^https:\/\/wa\.me\/\d+\?text=/);
  for (const r of ['/', `/prendas/${prenda.slug}`, '/bolsa', '/compra', '/cita']) { await ir(deAfuera, r); await expect(deAfuera, r).toHaveURL('/pronto'); }
  for (const r of ['/pronto', '/cuenta/entrar', '/cambios', '/consultas', '/arrepentimiento']) { await ir(deAfuera, r); mal.push(...await medir(deAfuera, `cerrada, ${r}`), ...await sinFaltas(deAfuera, `cerrada, ${r}`)); }

  // El equipo la recorre entera. Que es la única que la ve lo dice la cinta de arriba, y se mira con la publicada: en esta, la cinta dice que es de prueba.
  await ir(equipo, `/prendas/${prenda.slug}`);
  await expect(equipo.getByRole('heading', { level: 1, name: prenda.nombre })).toBeVisible();
  for (const r of ['/', '/panel/ajustes', '/panel/mas']) { await ir(equipo, r); mal.push(...await medir(equipo, `cerrada y con el equipo, ${r}`), ...await sinFaltas(equipo, `cerrada y con el equipo, ${r}`)); }
  await ir(equipo, '/panel/ajustes');
  await enlace(equipo, 'Ver la tapa').click();
  await expect(equipo).toHaveURL('/pronto');
  await enlace(equipo, 'Ir al panel').click();
  await expect(equipo).toHaveURL('/panel');

  await ir(equipo, '/panel/ajustes');
  await boton(equipo, 'Abrirla').click();
  await quieta(equipo);
  const hoja = equipo.getByRole('dialog', { name: 'Abrir la tienda' });
  await expect(hoja.getByText('Todavía falta')).toBeVisible();
  mal.push(...await medir(equipo, 'hoja de abrir la tienda'), ...await sinFaltas(equipo, 'hoja de abrir la tienda'));
  await boton(equipo, 'Abrirla al público').click();
  await expect(equipo.getByRole('heading', { name: 'Abierta al público' })).toBeVisible();
  await ir(deAfuera, '/pronto');
  await expect(deAfuera).toHaveURL('/');
  await ir(page, `/prendas/${prenda.slug}`);
  await expect(page.getByRole('heading', { level: 1, name: prenda.nombre })).toBeVisible();
  expect(mal).toEqual([]);
  await Promise.all([deAfuera.context().close(), equipo.context().close()]);
});

test('R43 · con el enlace se elige la contraseña aunque el JavaScript no llegue a cargar', async ({ page, tienda, browser, context }) => {
  await comoEquipo(context, tienda);
  await ir(page, '/panel/equipo');
  await boton(page, 'Sumar a alguien').click();
  await page.getByLabel('Mail').fill(otra().mail); await page.getByLabel('Nombre').fill('Otra de prueba');
  await boton(page, 'Sumarla').click();
  const direccion = await page.locator('dialog .enlace-dado').innerText();
  const c = await browser.newContext({ baseURL: tienda.url, javaScriptEnabled: false });
  const suyo = await c.newPage();
  await suyo.goto(direccion);
  await guardarClave(suyo, 'corta');
  await expect(suyo.locator('.error')).toBeVisible();
  await guardarClave(suyo, CLAVE);
  await expect(suyo).toHaveURL('/panel');
  await expect(suyo.getByText('Vendido hoy')).toBeVisible();
  await c.close();
});

test('R43 · se suma a alguien, se le pasa el enlace, y con él elige su contraseña y entra al panel', async ({ page, tienda, browser, context }) => {
  await comoEquipo(context, tienda);
  const { mail } = otra();
  await ir(page, '/panel/equipo');
  await boton(page, 'Sumar a alguien').click();
  await boton(page, 'Sumarla').click();
  await expect(page.getByText('Escribí el mail con el que va a entrar.')).toBeVisible();
  await page.getByLabel('Mail').fill(mail); await page.getByLabel('Nombre').fill('Compañera de prueba');
  await boton(page, 'Sumarla').click();
  const hoja = page.getByRole('dialog', { name: 'El enlace de Compañera de prueba' });
  await expect(hoja).toBeVisible();
  const direccion = await hoja.locator('.enlace-dado').innerText();
  expect(direccion).toMatch(new RegExp(`^${tienda.url}/cuenta/clave/[\\w-]{43}\\?volver=/panel$`));
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x: string) => { (window as { copiado?: string }).copiado = x; } } }); });
  await boton(hoja as unknown as Page, 'Copiar el enlace').click();
  await expect(boton(hoja as unknown as Page, 'Copiado')).toBeVisible();
  expect(await page.evaluate(() => (window as { copiado?: string }).copiado)).toBe(direccion);
  await boton(hoja as unknown as Page, 'Listo').click();
  await expect(page.locator('.equipo li').filter({ hasText: 'Compañera de prueba' })).toContainText('Todavía no eligió su contraseña');
  // No se vuelve a mostrar: quien mire esa pantalla después no lo encuentra.
  await ir(page, '/panel/equipo');
  expect(await page.content()).not.toContain('/cuenta/clave/');

  const suyo = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  await ir(suyo, direccion);
  await expect(suyo.getByText(mail)).toBeVisible();
  // El teléfono guarda la contraseña con su mail.
  expect(await suyo.locator('input[autocomplete=username]').inputValue()).toBe(mail);
  await guardarClave(suyo, CLAVE);
  await expect(suyo).toHaveURL('/panel');
  await expect(suyo.getByText('Vendido hoy')).toBeVisible();
  // Otro día toca el mismo enlace, que quedó en el chat.
  await ir(suyo, direccion);
  await expect(suyo).toHaveURL('/panel');
  await suyo.context().clearCookies();
  await ir(suyo, direccion);
  await expect(suyo.getByRole('heading', { name: 'El enlace venció' })).toBeVisible();
  await enlace(suyo, 'Entrar').last().click();
  await suyo.getByRole('textbox', { name: 'Mail' }).fill(mail); await suyo.getByRole('textbox', { name: 'Contraseña' }).fill(CLAVE);
  await boton(suyo, 'Entrar').click();
  await expect(suyo).toHaveURL('/panel');

  // Se la olvidó: con otro enlace elige una nueva, y donde estaba abierta se cierra.
  await ir(page, '/panel/equipo');
  await page.getByRole('button', { name: 'Cambiar a Compañera de prueba' }).click();
  await boton(page, 'Darle un enlace para otra contraseña').click();
  const nuevo = await page.locator('dialog .enlace-dado').innerText();
  expect(nuevo).not.toBe(direccion);
  const otroTelefono = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  await ir(otroTelefono, nuevo);
  await guardarClave(otroTelefono, 'otra frase larga de prueba');
  await expect(otroTelefono).toHaveURL('/panel');
  await ir(suyo, '/panel');
  await expect(suyo.getByRole('heading', { level: 1 })).toHaveText('Entrá a tu cuenta');
  await Promise.all([suyo.context().close(), otroTelefono.context().close()]);
});
