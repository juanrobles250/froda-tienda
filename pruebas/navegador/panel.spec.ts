import { comoEquipo, completar, confirmar, enElPedido, expect, ir, otra, prendaNueva, sesion, sumar, test, tocarDesdeAbajo } from './tienda.ts';
import type { BrowserContext, Page } from '@playwright/test';

/** Una clienta compra en otro teléfono. Devuelve la página de su pedido. */
async function compraDe(c: BrowserContext, slug: string, nombre: string): Promise<Page> {
  const p = await c.newPage();
  await sumar(p, slug);
  await ir(p, '/compra');
  await completar(p, { ...otra(), nombre });
  await p.getByText('Envío a coordinar').click();
  await p.getByLabel('Calle y número').fill('Calle de prueba 123');
  await p.getByLabel('Localidad').fill('Localidad de prueba');
  await p.getByLabel('Provincia').selectOption('Tucumán');
  await confirmar(p);
  await enElPedido(p);
  return p;
}

/** Anota que pagó todo, con el medio que ya había elegido la clienta. */
async function anotarElPago(p: Page) {
  await p.getByRole('button', { name: 'Cobrar', exact: true }).click();
  await p.getByRole('button', { name: 'Anotar el pago' }).click();
}

test('una clienta no entra al panel, y sin sesión pide entrar', async ({ page, tienda, context }) => {
  await ir(page, '/panel/pedidos');
  await expect(page.getByRole('heading', { name: 'Entrá a tu cuenta' })).toBeVisible();
  await context.addCookies((await (await sesion(tienda, 'clienta')).storageState()).cookies);
  for (const r of ['/panel', '/panel/vender', '/panel/prendas', '/panel/prendas/nueva', '/panel/pedidos', '/panel/clientas', '/panel/finanzas', '/panel/caja', '/panel/mas', '/panel/ajustes', '/panel/arrepentimientos']) {
    expect((await page.goto(r))!.status(), r).toBe(403);
    await expect(page.getByText('No podés entrar acá')).toBeVisible();
  }
});

test('cargar una prenda: marca lo que falta, avisa del manual y repetir el guardado no la duplica', async ({ page, tienda, context }) => {
  await comoEquipo(context, tienda);
  await ir(page, '/panel/prendas/nueva');
  await page.getByRole('button', { name: 'Guardar y sumar fotos' }).click();
  await expect(page.getByLabel('Nombre')).toBeFocused();
  await expect(page.getByText('Escribí el nombre')).toBeVisible();
  await page.getByLabel('Nombre').fill('Pollera de prueba con tajo');
  await page.getByLabel('Tipo').fill('Polleras');
  await page.getByLabel('Color').fill('Bordó');
  await page.getByLabel('Precio').fill('45000');
  await expect(page.getByText('Se ve $ 45.000.')).toBeVisible();
  await page.getByLabel('Descripción').fill('Una pollera divina, imperdible.');
  await expect(page.getByRole('status', { name: 'Avisos del manual' })).toBeVisible();
  await page.getByLabel('Descripción').fill('Pollera de lino con tajo al costado.');
  await expect(page.getByRole('status', { name: 'Avisos del manual' })).toHaveCount(0);

  // La primera vez se pierde la respuesta, aunque la tienda la guardó.
  let perdidas = 0;
  await page.route(/\/panel\/prendas\/nueva(\.data)?$/, async (r) => { if (r.request().method() === 'POST' && !perdidas) { perdidas += 1; await r.fetch({ maxRedirects: 0 }); await r.abort('connectionreset'); } else await r.continue(); });
  await page.getByRole('button', { name: 'Guardar y sumar fotos' }).click();
  await expect(page.getByText('No pudimos guardar. Revisá tu conexión')).toBeVisible();
  await expect(page.getByLabel('Nombre')).toHaveValue('Pollera de prueba con tajo');
  await page.getByRole('button', { name: 'Guardar y sumar fotos' }).click();
  await expect(page.getByRole('heading', { name: 'Fotos' })).toBeVisible();
  expect(perdidas).toBe(1);

  // Sin fotos no se publica y dice por qué.
  await tocarDesdeAbajo(page, 'Publicar', 'Para publicarla falta');
  await ir(page, '/panel/prendas');
  await expect(page.getByRole('link', { name: 'Pollera de prueba con tajo' })).toHaveCount(1);
});

test('si hay cambios sin guardar, pregunta antes de salir', async ({ page, tienda, context }) => {
  await comoEquipo(context, tienda);
  const prenda = await prendaNueva(tienda, 'Blusa a medio editar');
  await ir(page, `/panel/prendas/${prenda.id}`);
  const color = page.getByRole('combobox', { name: 'Color' });
  await color.fill('Verde');
  let preguntas = 0;
  page.on('dialog', (d) => { preguntas += 1; void d.dismiss(); });
  await page.getByRole('link', { name: 'Volver al stock' }).click();
  await expect.poll(() => preguntas).toBe(1);
  await expect(color).toHaveValue('Verde');
  await page.getByRole('button', { name: 'Guardar los cambios' }).click();
  await expect(page.getByText('Guardamos los cambios.')).toBeVisible();
  await page.getByRole('link', { name: 'Volver al stock' }).click();
  await expect(page.getByRole('heading', { name: 'Stock' })).toBeVisible();
  expect(preguntas).toBe(1);
});

test('un pedido de punta a punta: la clienta ve cada paso', async ({ page, tienda, context, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa del pedido', { precio: '30.000' });
  const suyo = await browser.newContext({ baseURL: tienda.url });
  const clienta = await compraDe(suyo, prenda.slug, 'Marta Prueba');
  await comoEquipo(context, tienda);
  await ir(page, '/panel');
  await page.getByRole('navigation', { name: 'Partes del panel' }).getByRole('link', { name: 'Ventas' }).click();
  await page.getByRole('link', { name: 'Marta Prueba' }).click();
  await expect(page.locator('.bajada')).toContainText(/Reservada hasta .*Web/);
  await anotarElPago(page);
  for (const [boton, ve, queda] of [['Ya está preparada', 'Recibimos tu pago.', 'Preparada'], ['Ya salió', 'Tu pedido está preparado.', 'Enviada'], ['Ya la recibió', 'Tu pedido salió.', 'Entregada']] as const) {
    await expect(page.getByRole('button', { name: boton })).toBeVisible();
    await clienta.reload();
    await expect(clienta.getByRole('heading', { level: 1 })).toContainText(ve);
    await page.getByRole('button', { name: boton }).click();
    await expect(page.locator('.bajada')).toContainText(queda);
  }
  await expect(page.locator('.venta-falta')).toHaveCount(0);
  await ir(clienta, `/prendas/${prenda.slug}`);
  await expect(clienta.getByText('Esta pieza ya se vendió.')).toBeVisible();
  await suyo.close();
});

test('cancelar un pedido devuelve la prenda a la tienda', async ({ page, tienda, context, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa cancelada');
  const suyo = await browser.newContext({ baseURL: tienda.url });
  const clienta = await compraDe(suyo, prenda.slug, 'Nora Prueba');
  await comoEquipo(context, tienda);
  await ir(page, '/panel/pedidos');
  await page.getByRole('link', { name: 'Nora Prueba' }).click();
  await page.getByRole('button', { name: 'Cancelar la reserva' }).click();
  await page.getByRole('button', { name: 'Cancelarla' }).click();
  await expect(page.locator('.bajada')).toContainText('Cancelada');
  await ir(clienta, `/prendas/${prenda.slug}`);
  await expect(clienta.getByRole('button', { name: 'Sumar a la bolsa' }).first()).toBeVisible();
  await suyo.close();
});

test('si otra persona ya cambió el pedido, avisa y muestra cómo quedó', async ({ page, tienda, context, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de dos manos');
  const suyo = await browser.newContext({ baseURL: tienda.url });
  await compraDe(suyo, prenda.slug, 'Olga Prueba');
  await suyo.close();
  await comoEquipo(context, tienda);
  await ir(page, '/panel/pedidos');
  await page.getByRole('link', { name: 'Olga Prueba' }).click();
  await expect(page.getByRole('button', { name: 'Cancelar la reserva' })).toBeVisible();
  const otraPersona = await context.newPage();
  await ir(otraPersona, new URL(page.url()).pathname);
  await anotarElPago(otraPersona);
  await otraPersona.getByRole('button', { name: 'Ya está preparada' }).click();
  await expect(otraPersona.locator('.bajada')).toContainText('Preparada');
  await anotarElPago(page);
  await expect(page.getByRole('alert')).toContainText('Cambió mientras tenías esto abierto');
  await expect(page.locator('.bajada')).toContainText('Preparada');
});

test('ajustes: un precio mal escrito se marca, y el costo de envío cambia en la compra', async ({ page, tienda, context }) => {
  await comoEquipo(context, tienda);
  await ir(page, '/panel/ajustes');
  await page.getByLabel('Precio').fill('mil pesos');
  await page.getByRole('button', { name: 'Guardar los ajustes' }).click();
  await expect(page.getByLabel('Precio')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('Precio')).toBeFocused();
  await page.getByRole('textbox', { name: 'Zona' }).fill('Zona de prueba');
  await page.getByLabel('Precio').fill('2.500');
  await page.getByRole('button', { name: 'Guardar los ajustes' }).click();
  await expect(page.getByText('Guardamos los cambios.')).toBeVisible();
  const prenda = await prendaNueva(tienda, 'Blusa con envío', { precio: '10.000' });
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  await page.getByText('Envío a domicilio').click();
  await expect(page.locator('.cuentas-total')).toContainText('$ 12.500');
});

test.describe('reservas vencidas', () => {
  test.use({ semilla: 'dificil' });
  test('un pago que llega tarde: si la prenda sigue libre deja marcarlo; si la tomó otra, la plata queda a favor', async ({ page, tienda, context, browser }) => {
    await comoEquipo(context, tienda);
    await ir(page, `/panel/pedidos/${tienda.escenario.vencidoOcupado}`);
    await anotarElPago(page);
    await expect(page.getByText('Otra clienta ya se llevó: Blusa vencida ocupada.')).toBeVisible();
    await page.getByRole('button', { name: 'No pagó' }).click();
    await expect(page.locator('.movimientos li')).toHaveCount(0);
    // Si de verdad había pagado, la plata no se pierde ni le saca la prenda a la otra.
    await anotarElPago(page);
    await page.getByRole('button', { name: 'Anotarla a su favor' }).click();
    await expect(page.locator('.venta-falta')).toContainText('A favor de Clienta');
    await expect(page.locator('.bajada')).toContainText('Vencida');
    await expect(page.locator('.movimientos li')).toContainText('$ 18.000');
    const suya = await (await browser.newContext({ baseURL: tienda.url })).newPage();
    await ir(suya, (await page.getByRole('link', { name: 'Ver lo que ve Clienta' }).getAttribute('href'))!);
    await expect(suya.getByText('Tu pago de $ 18.000 llegó cuando la reserva ya había vencido.')).toBeVisible();
    await expect(suya.getByRole('link', { name: 'Escribinos por WhatsApp' })).toBeVisible();
    await suya.context().close();
    // Y cuando se la devuelven, no queda nada pendiente.
    await page.getByRole('button', { name: 'Devolvérselo' }).click();
    const devolver = page.getByRole('dialog', { name: 'Devolver' });
    await expect(devolver.getByLabel('Monto')).toHaveValue('18.000');
    await devolver.getByRole('radio', { name: 'Transferencia', exact: true }).check();
    await devolver.getByRole('button', { name: 'Anotar la devolución' }).click();
    await expect(page.locator('.movimientos li')).toHaveCount(2);
    await expect(page.locator('.venta-falta')).toHaveCount(0);

    // Sin precio cargado no hay monto que anotar: se marca pagada.
    await ir(page, `/panel/pedidos/${tienda.escenario.vencidoLibre}`);
    await page.getByRole('button', { name: 'Ya está pagada' }).click();
    await expect(page.getByText('La prenda sigue libre.')).toBeVisible();
    await page.getByRole('button', { name: 'Sí, anotarlo' }).click();
    await expect(page.locator('.bajada')).toContainText('Pagada');

    // Con precio, el pago entero que llegó tarde entra igual y la reserva vuelve a valer.
    await ir(page, `/panel/pedidos/${tienda.escenario.vencidoConPrecio}`);
    await expect(page.getByText('Si el pago llegó tarde, anotalo')).toBeVisible();
    await anotarElPago(page);
    await page.getByRole('button', { name: 'Sí, anotarlo' }).click();
    await expect(page.locator('.bajada')).toContainText('Pagada');
    await expect(page.locator('.movimientos li')).toContainText('$ 21.000');
  });
});
