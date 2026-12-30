// Los márgenes de todas las pantallas de la tienda, en ocho anchos. La guía: RNF5.
import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { sinFaltas } from './axe.ts';
import { medir } from './margenes.ts';
import { abrirMail, completar, confirmar, enElPedido, expect, guardarClave, ir, quieta, sesion, sumar, test } from './tienda.ts';

test.use({ semilla: 'dificil' });
test.beforeEach(() => { test.setTimeout(60_000); });

test('portada, selección, fichas y sus hojas', async ({ page, tienda }) => {
  const { de90, talles, doce, palabra, color1 } = tienda.escenario.casos;
  const mal: string[] = [];
  for (const [que, ruta] of [['portada', '/'], ['selección', '/prendas'], ['selección filtrada', '/prendas?tipo=Pruebas&disponibles=si'], ['ficha larga', `/prendas/${de90!.slug}`], ['ficha con talles', `/prendas/${talles!.slug}`], ['ficha de una palabra', `/prendas/${palabra!.slug}`], ['ficha de doce fotos', `/prendas/${doce!.slug}`], ['ficha con otros colores', `/prendas/${color1!.slug}`], ['ficha reservada', `/prendas/${tienda.escenario.reservada}`]] as const) {
    await ir(page, ruta);
    mal.push(...await medir(page, que));
  }
  await ir(page, `/prendas/${color1!.slug}`);
  await expect(page.locator('.ficha-colores li')).toHaveCount(4);
  mal.push(...await sinFaltas(page, 'ficha con otros colores'));
  await ir(page, '/prendas');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await quieta(page);
  mal.push(...await medir(page, 'filtros'));
  await ir(page, `/prendas/${doce!.slug}`);
  await page.getByRole('button', { name: 'Ver la foto 1 entera' }).click();
  await quieta(page);
  mal.push(...await medir(page, 'visor'));
  await ir(page, '/');
  await page.getByRole('button', { name: 'Menú' }).click();
  await quieta(page);
  mal.push(...await medir(page, 'menú', [390, 320, 360, 412, 430, 768]));
  expect(mal).toEqual([]);
});

test('bolsa, compra y pedido', async ({ page, tienda }) => {
  const mal: string[] = [];
  await ir(page, '/bolsa');
  mal.push(...await medir(page, 'bolsa vacía'));
  for (const c of ['de90', 'palabra', 'de33'] as const) await sumar(page, tienda.escenario.casos[c]!.slug);
  await quieta(page);
  mal.push(...await medir(page, 'hoja de la bolsa'));
  await ir(page, '/bolsa');
  mal.push(...await medir(page, 'bolsa'));
  await page.getByRole('button', { name: 'Quitar' }).last().click();
  await expect(page.getByRole('button', { name: 'Deshacer' })).toBeVisible();
  mal.push(...await medir(page, 'bolsa con deshacer'));
  await ir(page, '/compra');
  mal.push(...await medir(page, 'compra'));
  await confirmar(page);
  await expect(page.locator('.error').first()).toBeVisible();
  mal.push(...await medir(page, 'compra con errores'));
  await completar(page);
  await page.getByText('Envío a domicilio').click();
  mal.push(...await medir(page, 'compra con envío'));
  await page.getByText('Retiro en el showroom').click();
  await page.locator('.compra-pasos').getByText('Transferencia').click();
  await confirmar(page);
  await enElPedido(page);
  mal.push(...await medir(page, 'pedido'));
  await ir(page, `${new URL(page.url()).pathname}?antes=si`);
  await expect(page.getByText('Este pedido se guardó la primera vez')).toBeVisible();
  mal.push(...await medir(page, 'pedido con el aviso'));
  expect(mal).toEqual([]);
});

test('las citas: elegir, con errores, con una prenda, confirmada, la hoja de cancelar y cancelada', async ({ page, tienda }) => {
  const mal: string[] = [];
  await ir(page, `/cita?prenda=${tienda.escenario.casos.de90!.slug}`);
  mal.push(...await medir(page, 'elegir la cita'));
  await page.getByRole('button', { name: 'Confirmar la cita' }).click();
  await expect(page.locator('.error').first()).toBeVisible();
  mal.push(...await medir(page, 'la cita con errores'));
  await page.locator('.pastilla').first().click();
  await page.getByLabel('Nombre').fill('María de los Ángeles Fernández de la Vega'); await page.getByLabel('WhatsApp').fill('381 555 0000');
  await page.getByRole('button', { name: 'Confirmar la cita' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Te esperamos/ })).toBeVisible();
  mal.push(...await medir(page, 'la cita confirmada'));
  await page.getByRole('button', { name: 'Cancelar la cita' }).click();
  await quieta(page);
  mal.push(...await medir(page, 'hoja de cancelar la cita'));
  await page.getByRole('button', { name: 'Cancelarla' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Cancelaste/ })).toBeVisible();
  mal.push(...await medir(page, 'la cita cancelada'));
  expect(mal).toEqual([]);
});

test('páginas de texto, cuenta y las que avisan', async ({ page, tienda, context }) => {
  const mal: string[] = [];
  for (const ruta of ['/como-comprar', '/cambios', '/arrepentimiento', '/consultas', '/privacidad', '/cuenta/entrar', '/cuenta/crear', '/cuenta/olvide', '/cuenta/clave/x?volver=/panel', '/no-existe']) {
    await ir(page, ruta);
    mal.push(...await medir(page, ruta));
  }
  await ir(page, '/cuenta/crear');
  await page.getByRole('textbox', { name: 'Mail' }).fill('una.direccion.bastante.larga.de.prueba@un-correo-con-nombre-largo.test'); await page.getByRole('button', { name: 'Crear la cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Revisá tu mail' })).toBeVisible();
  mal.push(...await medir(page, 'el aviso de que mire su mail'));
  await abrirMail(page, 'una.direccion.bastante.larga.de.prueba@un-correo-con-nombre-largo.test', 'Terminá de crear tu cuenta en FRODA');
  mal.push(...await medir(page, 'elegir la contraseña'));
  await guardarClave(page, 'corta');
  await expect(page.locator('.error').first()).toBeVisible();
  mal.push(...await medir(page, 'elegir la contraseña, con un error'));
  await context.addCookies((await (await sesion(tienda, 'clienta')).storageState()).cookies);
  await ir(page, '/cuenta');
  mal.push(...await medir(page, 'mi cuenta'));
  expect(mal).toEqual([]);
});

/** El aire de arriba y de abajo de la letra, en px. Se mide con una H, que no tiene ni colas ni tildes. */
async function aire(p: Page, l: Locator): Promise<[number, number]> {
  await l.evaluate((e) => {
    const texto = [...e.childNodes].find((n) => n.nodeType === 3) ?? e;
    if (e instanceof HTMLInputElement) e.value = 'HHH'; else texto.textContent = 'HHH';
    (e as HTMLElement).style.textDecoration = 'none';
    // En un punto entero de la pantalla: si no, se mide el redondeo y no el botón.
    (e as HTMLElement).style.translate = `0 ${Math.ceil(e.getBoundingClientRect().top) - e.getBoundingClientRect().top}px`;
  });
  await l.scrollIntoViewIfNeeded();
  const escala = await p.evaluate(() => devicePixelRatio);
  const { data, info } = await sharp(await l.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = (x: number, y: number) => { const i = (y * info.width + x) * 3; return [data[i]!, data[i + 1]!, data[i + 2]!]; };
  const tinta: number[] = [];
  const x0 = await l.evaluate((e) => { const r = document.createRange(); const t = [...e.childNodes].find((n) => n.nodeType === 3); if (!t) return parseFloat(getComputedStyle(e).paddingLeft) + 1; r.selectNode(t); return r.getBoundingClientRect().left - e.getBoundingClientRect().left; });
  const [desde, hasta] = [Math.round(x0 * escala), Math.round((x0 + 28) * escala)];
  const fondo = px(desde - 6, info.height >> 1);
  for (let y = 6; y < info.height - 6; y++) for (let x = desde; x < hasta; x++) if (Math.max(...px(x, y).map((v, i) => Math.abs(v - fondo[i]!))) > 90) { tinta.push(y); break; }
  return [tinta[0]! / escala, (info.height - 1 - tinta.at(-1)!) / escala];
}

test('el texto de los botones queda centrado a la letra y el logo tiene su aire', async ({ page, tienda }) => {
  const mal: string[] = [];
  // En un botón de 52 px con una letra de 11 sobra siempre 1 px de un lado; el resto es el redondeo de la pantalla.
  const centrado = async (que: string, l: Locator) => { const [a, b] = await aire(page, l); if (Math.abs(a - b) > 1.6) mal.push(`${que}: ${a.toFixed(1)} px arriba y ${b.toFixed(1)} abajo`); };
  await ir(page, '/');
  // El manual pide, en los cuatro lados, un aire del alto de la O, contado desde donde termina la pierna de la R.
  const logo = await page.evaluate(() => {
    const svg = document.querySelector('.encabezado .enc-logo svg')!;
    const [c, o] = [svg.getBoundingClientRect(), svg.querySelectorAll(':scope > path')[2]!.getBoundingClientRect().height];
    const textos = [...document.querySelectorAll('.encabezado .enc-icono svg')].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect());
    const e = document.querySelector('.encabezado')!.getBoundingClientRect();
    return { ancho: c.width, o, izquierda: c.left - Math.max(...textos.filter((t) => t.left < c.left).map((t) => t.right)), derecha: Math.min(...textos.filter((t) => t.left > c.left).map((t) => t.left)) - c.right, arriba: c.top - e.top, abajo: e.bottom - c.bottom };
  });
  for (const lado of ['izquierda', 'derecha', 'arriba', 'abajo'] as const) if (logo[lado] < logo.o - 1) mal.push(`logo: ${logo[lado].toFixed(1)} px de aire (${lado}), y la O mide ${logo.o.toFixed(1)}`);
  expect(logo.ancho).toBeGreaterThanOrEqual(90);
  await centrado('ver toda la selección', page.locator('.tras-grilla .boton'));
  await centrado('tarjeta', page.locator('.tarjeton .boton'));
  await ir(page, `/prendas/${tienda.escenario.casos.talles!.slug}`);
  await centrado('sumar a la bolsa', page.locator('.barra-compra .boton'));
  await centrado('talle', page.locator('.pastilla').first());
  await ir(page, '/cuenta/entrar');
  await centrado('entrar', page.locator('.boton.principal').first());
  await centrado('secundario', page.locator('.boton.secundario').first());
  await centrado('campo', page.locator('.entrada').first());
  expect(mal).toEqual([]);
});

test('lo que queda fijo tapa todo lo que pasa por detrás, en cualquier densidad de pantalla', async ({ browser, browserName, tienda }) => {
  const mal: string[] = [];
  // Muchos Android tienen densidades con decimales: ahí un borde fijo cae entre dos píxeles.
  for (const densidad of browserName === 'webkit' ? [2, 3] : [1.5, 2.25, 2.625, 2.75, 3]) {
    const contexto = await browser.newContext({ baseURL: tienda.url, viewport: { width: 393, height: 740 }, deviceScaleFactor: densidad, reducedMotion: 'reduce' });
    const p = await contexto.newPage();
    await ir(p, `/prendas/${tienda.escenario.casos.doce!.slug}`);
    for (const y of [40, 101, 177, 250, 333]) {
      await p.evaluate((v) => scrollTo({ top: v, behavior: 'instant' }), y);
      const { data, info } = await sharp(await p.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const papel = (fila: number) => { let otros = 0; for (let x = 0; x < info.width; x++) { const i = (fila * info.width + x) * 3; if (Math.abs(data[i]! - 251) + Math.abs(data[i + 1]! - 247) + Math.abs(data[i + 2]! - 239) > 12) otros += 1; } return otros <= 3; };
      for (const [donde, fila] of [['arriba', 0], ['arriba', 1], ['abajo', info.height - 2], ['abajo', info.height - 1]] as const) if (!papel(fila)) mal.push(`densidad ${densidad}, bajando ${y}: asoma ${donde}`);
    }
    await contexto.close();
  }
  expect(mal).toEqual([]);
});
