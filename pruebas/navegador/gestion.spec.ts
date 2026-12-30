// El panel de todos los días con la web vendiendo al mismo tiempo: un solo stock y cada venta una sola vez.
// Los precios y los nombres son inventados.
import type { Browser, Locator, Page } from '@playwright/test';
import { clienta as cuentaDeClienta, comoEquipo, completar, confirmar, enElPedido, expect, ir, lecturas, otra, perderLaRespuesta, prendaNueva, sesion, sumar, test, tocarDesdeAbajo, type Tienda } from './tienda.ts';

test.use({ semilla: 'gestion' });
test.beforeEach(async ({ context, tienda }) => { await comoEquipo(context, tienda); });

const talleDe = (p: Page, prenda: string, talle = 'M') => p.getByRole('listitem').filter({ hasText: prenda }).getByRole('button', { name: `Talle ${talle}` });
const renglon = (p: Page, texto: string) => p.getByRole('listitem').filter({ hasText: texto });
const boton = (p: Page | Locator, nombre: string) => p.getByRole('button', { name: nombre, exact: true });
/** Una de las opciones que van en fila: el medio de pago, cómo la recibe. */
const elegir = (p: Page | Locator, nombre: string) => p.getByRole('radio', { name: nombre, exact: true }).check();
const estado = (p: Page) => p.locator('.bajada').first();
/** El teléfono de una clienta: otra sesión, sin la cuenta del equipo. */
const enLaWeb = async (b: Browser, t: Tienda): Promise<Page> => (await b.newContext({ baseURL: t.url })).newPage();
const seOfrece = async (p: Page, slug: string) => { await ir(p, `/prendas/${slug}`); await expect(p.getByRole('button', { name: 'Sumar a la bolsa' }).filter({ visible: true }).first()).toBeVisible(); };
const seVendio = async (p: Page, slug: string) => { await ir(p, `/prendas/${slug}`); await expect(p.getByText('Esta pieza ya se vendió.')).toBeVisible(); };

/** La venta más corta: el talle, cómo paga y registrarla. */
async function vender(p: Page, prenda: string, medio = 'Efectivo') {
  await ir(p, '/panel/vender');
  await talleDe(p, prenda).click();
  await boton(p, medio).click();
  await boton(p, 'Registrar la venta').click();
  await expect(p.getByText('Ya está registrada.')).toBeVisible();
}
async function hastaConfirmar(p: Page, slug: string, nombre: string) {
  await sumar(p, slug);
  await ir(p, '/compra');
  await completar(p, { ...otra(), nombre });
  await p.getByText('Retiro en el showroom').click();
  await p.locator('.compra-pasos').getByText('Transferencia').click();
}

test('R17 · una venta en cuatro toques: la web deja de ofrecer la prenda y la plata entra sola en la caja y en finanzas', async ({ page, tienda, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa del perchero', { precio: '45.000' });
  const web = await enLaWeb(browser, tienda);
  await seOfrece(web, prenda.slug);
  await ir(page, '/panel');
  let toques = 0;
  const tocar = async (l: Locator) => { toques += 1; await l.click(); };
  await tocar(page.getByRole('navigation', { name: 'Partes del panel' }).getByRole('link', { name: 'Vender' }));
  await tocar(talleDe(page, prenda.nombre));
  await tocar(boton(page, 'Efectivo'));
  await tocar(boton(page, 'Registrar la venta'));
  await expect(page.getByText('Ya está registrada.')).toBeVisible();
  expect(toques).toBe(4);
  await expect(estado(page)).toContainText(/Entregada.*Showroom/);
  const numero = /Venta (\d+)/.exec(await page.title())![1]!;

  await seVendio(web, prenda.slug);
  await ir(web, '/prendas');
  await expect(web.getByRole('link', { name: prenda.nombre })).toHaveCount(0);
  for (const ruta of ['/panel/caja', '/panel/finanzas']) {
    await ir(page, ruta);
    await expect(renglon(page, `venta ${numero}`), ruta).toHaveCount(1);
    await expect(renglon(page, `venta ${numero}`), ruta).toContainText('+ $ 45.000');
  }
  await web.context().close();
});

test('R18 · sin señal al registrar: avisa, no pierde lo escrito y al reintentar entra una sola vez', async ({ page, tienda, context }) => {
  const prenda = await prendaNueva(tienda, 'Blusa sin señal', { unidades: 3 });
  await ir(page, '/panel/vender');
  await talleDe(page, prenda.nombre).click();
  await boton(page, 'Transferencia').click();
  await page.getByLabel('Nombre').fill('Clienta Cortada');
  const registrar = boton(page, 'Registrar la venta');
  await context.setOffline(true);
  await registrar.click();
  await expect(page.getByText('No llegó la respuesta.')).toBeVisible();
  await expect(page.getByLabel('Nombre')).toHaveValue('Clienta Cortada');
  await context.setOffline(false);
  const perdidas = await perderLaRespuesta(page, '/panel/vender');
  await registrar.click();
  await expect.poll(perdidas).toBe(1);
  await expect(registrar).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByText('No llegó la respuesta.')).toBeVisible();
  await registrar.click();
  await expect(page.getByText('Ya está registrada.')).toBeVisible();
  await ir(page, '/panel/pedidos?buscar=Clienta%20Cortada');
  await expect(page.getByText('1 venta para')).toBeVisible();
  await ir(page, '/panel/vender');
  await expect(talleDe(page, prenda.nombre)).toContainText('Hay 2');
  await expect(page.locator('.vender-barra')).toHaveCount(0);
});

test('R18 · si después del corte cambia la cuenta, dice cuál ya había entrado y no vende de más', async ({ page, tienda }) => {
  const [una, dos] = [await prendaNueva(tienda, 'Blusa que ya entró'), await prendaNueva(tienda, 'Blusa sumada después')];
  await ir(page, '/panel/vender');
  await talleDe(page, una.nombre).click();
  await boton(page, 'Efectivo').click();
  const perdidas = await perderLaRespuesta(page, '/panel/vender');
  await boton(page, 'Registrar la venta').click();
  await expect(page.getByText('No llegó la respuesta.')).toBeVisible();
  expect(perdidas()).toBe(1);
  // Se le ocurre recargar: la cuenta sigue ahí, con el mismo número de operación.
  await page.reload();
  await page.getByRole('link', { name: 'Sumar otra prenda' }).click();
  await talleDe(page, dos.nombre).click();
  await boton(page, 'Ver la cuenta').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('La cuenta');
  await tocarDesdeAbajo(page, 'Registrar la venta', 'ya había entrado: es la venta');
  await page.getByRole('link', { name: 'Ver esa venta' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Venta \d+$/);
  await expect(page.locator('.resumen-linea')).toHaveCount(1);
  await ir(page, '/panel/vender');
  await expect(talleDe(page, dos.nombre)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.vender-barra')).toHaveCount(0);
});

test('R16 · lo que una clienta reserva en la web queda apartado en el showroom, con su nombre', async ({ page, tienda, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa pedida en la web');
  await ir(page, '/panel/vender');
  await talleDe(page, prenda.nombre).click();
  await boton(page, 'Efectivo').click();
  const web = await enLaWeb(browser, tienda);
  await hastaConfirmar(web, prenda.slug, 'Clienta de la Web');
  await confirmar(web);
  await enElPedido(web);

  const aviso = await tocarDesdeAbajo(page, 'Registrar la venta', 'No la registramos: esa prenda ya no está libre.');
  await expect(aviso).toContainText('Clienta de la Web');
  await boton(page, 'Quitar').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vender');
  await talleDe(page, prenda.nombre, 'M Reservada').click();
  const hoja = page.getByRole('dialog', { name: 'Quién la tiene reservada' });
  await expect(hoja).toContainText('Clienta de la Web');
  await hoja.getByRole('link', { name: 'Ver esa venta' }).click();
  await expect(page.getByRole('heading', { name: 'Clienta de la Web' })).toBeVisible();
  await expect(estado(page)).toContainText(/Reservada hasta .*Web/);
  await web.context().close();
});

test('R16 · si el showroom vende lo que una clienta tenía en la bolsa, la compra se frena y se lo dice', async ({ page, tienda, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa en dos manos');
  const web = await enLaWeb(browser, tienda);
  await hastaConfirmar(web, prenda.slug, 'Clienta que Llega Tarde');
  await vender(page, prenda.nombre);
  await confirmar(web);
  await expect(web.getByRole('main')).toContainText(prenda.nombre);
  await expect(web.getByRole('link', { name: 'Ver la selección' })).toBeVisible();
  await expect(web).toHaveURL(/\/compra/);
  await ir(page, '/panel/pedidos?buscar=Llega%20Tarde');
  await expect(page.getByText('0 ventas para')).toBeVisible();
  await web.context().close();
});

test('R19 · un cambio: vuelve una, sale otra, se cobra la diferencia y el reintento no lo repite', async ({ page, tienda, browser }) => {
  const [vieja, nueva] = [await prendaNueva(tienda, 'Blusa que vuelve', { precio: '20.000' }), await prendaNueva(tienda, 'Blusa que se lleva', { precio: '35.000' })];
  await vender(page, vieja.nombre);
  await page.getByRole('link', { name: 'Cambiar o devolver' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cambiar o devolver');
  await page.getByText(vieja.nombre).first().click();
  await page.getByLabel('Buscar una prenda').fill('se lleva');
  await talleDe(page, nueva.nombre).click();
  await expect(estado(page)).toHaveText('Falta cobrar $ 15.000');
  const registrar = boton(page, 'Registrar el cambio');
  await registrar.click();
  await expect(page.getByText('Elegí qué pasa con la diferencia.')).toBeVisible();
  await elegir(page, 'Transferencia');
  const perdidas = await perderLaRespuesta(page, new URL(page.url()).pathname);
  await registrar.click();
  await expect(page.getByText('No llegó la respuesta.')).toBeVisible();
  expect(perdidas()).toBe(1);
  await registrar.click();
  await expect(page.getByText('Registramos el cambio.')).toBeVisible();
  await expect(page.locator('.resumen-linea')).toHaveCount(2);
  await expect(page.locator('.resumen-linea.devuelta')).toContainText(vieja.nombre);
  await expect(page.locator('.cuentas-total')).toContainText('$ 35.000');
  await expect(page.locator('.movimientos li')).toHaveCount(2);
  await expect(page.locator('.venta-falta')).toHaveCount(0);
  const web = await enLaWeb(browser, tienda);
  await seOfrece(web, vieja.slug);
  await seVendio(web, nueva.slug);
  await web.context().close();
});

test('R19 · cancelar una venta: pregunta por la plata, la prenda vuelve una sola vez y el reintegro queda en la caja', async ({ page, tienda, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa arrepentida', { precio: '27.000' });
  await vender(page, prenda.nombre);
  const numero = /Venta (\d+)/.exec(await page.title())![1]!;
  await boton(page, 'Cancelar la venta').click();
  const hoja = page.getByRole('dialog', { name: 'Cancelar' });
  await boton(hoja, 'Cancelarla').click();
  await expect(hoja.getByText('Elegí qué pasa con la plata.')).toBeVisible();
  await elegir(hoja, 'Devueltos en efectivo');
  const perdidas = await perderLaRespuesta(page, new URL(page.url()).pathname);
  await boton(hoja, 'Cancelarla').click();
  await expect.poll(perdidas).toBe(1);
  await expect(page.getByRole('alert')).toContainText('No llegó la respuesta.');
  // Lo cobrado ya se devolvió: el reintento no lo devuelve dos veces.
  await boton(page, 'Cancelar la venta').click();
  await boton(hoja, 'Cancelarla').click();
  await expect(estado(page)).toContainText('Cancelada');
  await expect(page.locator('.movimientos li')).toHaveCount(2);
  await ir(page, '/panel/caja');
  await expect(renglon(page, `Devolución de la venta ${numero}`)).toHaveCount(1);
  await expect(renglon(page, `Devolución de la venta ${numero}`)).toContainText('− $ 27.000');
  const web = await enLaWeb(browser, tienda);
  await seOfrece(web, prenda.slug);
  await web.context().close();
  await ir(page, '/panel/vender');
  await expect(talleDe(page, prenda.nombre)).not.toContainText('Hay'); // Volvió una, no dos.
});

test('R17 · una reserva con seña: no vence, avisa si se la llevan debiendo y se cobra el resto', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa señada', { precio: '30.000' });
  await ir(page, '/panel/vender');
  await talleDe(page, prenda.nombre).click();
  await boton(page, 'Ver la cuenta').click();
  await boton(page, 'Registrar la venta').click();
  await expect(page.getByText('Elegí cómo paga.')).toBeVisible();
  await elegir(page, 'Efectivo');
  await page.getByLabel('Cuánto paga').fill('10.000');
  await page.getByLabel('Nombre').fill('Rosa de Prueba');
  await elegir(page, 'Pasa a buscarla');
  await expect(page.locator('.cuenta-barra')).toContainText('Queda debiendo');
  await boton(page, 'Registrar la reserva').click();
  await expect(estado(page)).toContainText('Reservada con seña');
  await expect(page.locator('.venta-falta')).toContainText('Falta cobrar $ 20.000');
  await boton(page, 'Ya la recibió').click();
  const falta = page.getByRole('dialog', { name: 'Todavía falta cobrar' });
  await expect(falta).toContainText('Faltan $ 20.000.');
  await boton(falta, 'Cobrar ahora').click();
  const cobrar = page.getByRole('dialog', { name: 'Cobrar' });
  await expect(cobrar.getByLabel('Monto')).toHaveValue('20.000');
  await elegir(cobrar, 'Transferencia');
  await boton(cobrar, 'Anotar el pago').click();
  await expect(cobrar).toBeHidden();
  await expect(estado(page)).toContainText('Pagada');
  await boton(page, 'Ya la recibió').click();
  await expect(estado(page)).toContainText('Entregada');
});

test('R17 · lo que nadie había cargado se carga ahí mismo y se vende', async ({ page }) => {
  await ir(page, '/panel/vender');
  await boton(page, 'No está en la lista').click();
  const hoja = page.getByRole('dialog', { name: 'Cargar la prenda' });
  await boton(hoja, 'Cargarla y sumarla').click();
  await expect(hoja.getByLabel('Qué es')).toHaveAttribute('aria-invalid', 'true');
  await hoja.getByLabel('Qué es').fill('Pañuelo del perchero');
  await hoja.getByLabel('Tipo').fill('Accesorios');
  await hoja.getByLabel('Color').fill('Rosa');
  await hoja.getByLabel('Precio').fill('8.000');
  await boton(hoja, 'Cargarla y sumarla').click();
  await expect(hoja).toBeHidden();
  await expect(page.locator('.vender-barra')).toContainText('1 prenda $ 8.000');
  await boton(page, 'Efectivo').click();
  await boton(page, 'Registrar la venta').click();
  await expect(page.getByText('Ya está registrada.')).toBeVisible();
  // Ya se vendió: está entre las vendidas y no entre las que faltan publicar.
  await ir(page, '/panel/prendas?ver=vendidas');
  await expect(renglon(page, 'Pañuelo del perchero')).toHaveCount(1);
  await ir(page, '/panel/prendas?ver=borrador');
  await expect(page.getByRole('link', { name: 'Sin publicar' })).toHaveAttribute('aria-current', /.+/);
  await expect(renglon(page, 'Pañuelo del perchero')).toHaveCount(0);
});

test('R18 · una prenda o una clienta que se corrige después de un corte: dice que ya estaba y lleva a su ficha', async ({ page }) => {
  for (const [ruta, guardar, primero, despues] of [['/panel/prendas/nueva', 'Guardar y sumar fotos', 'Pañuelo cargado dos veces', 'Pañuelo corregido'], ['/panel/clientas/nueva', 'Cargarla', 'Olga de Prueba', 'Olga Corregida']] as const) {
    await ir(page, ruta);
    await page.getByLabel('Nombre').fill(primero);
    if (ruta.includes('prendas')) { await page.getByLabel('Tipo').fill('Accesorios'); await page.getByLabel('Color').fill('Rosa'); }
    const perdidas = await perderLaRespuesta(page, ruta);
    await boton(page, guardar).click();
    await expect(page.locator('.panel-guardar .error')).toContainText('No pudimos guardar.');
    expect(perdidas()).toBe(1);
    await page.getByLabel('Nombre').fill(despues);
    const aviso = await tocarDesdeAbajo(page, guardar, 'Ya estaba cargada, con lo que escribiste la primera vez.');
    page.once('dialog', (d) => void d.accept());
    await aviso.getByRole('link', { name: 'Abrir su ficha' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(primero);
  }
});

test('R21 · dos gastos iguales seguidos entran los dos; el que se reintenta, una vez; se corrigen y se borran', async ({ page }) => {
  await ir(page, '/panel/finanzas');
  const hoja = page.getByRole('dialog', { name: 'Cargar un gasto' });
  const cargar = async (detalle: string, monto: string) => {
    await boton(page, 'Cargar un gasto').click();
    await expect(hoja.getByLabel('Qué fue')).toHaveValue('');
    await hoja.getByLabel('Qué fue').fill(detalle);
    await hoja.getByLabel('Monto').fill(monto);
    await elegir(hoja, 'Efectivo');
    await boton(hoja, 'Guardar').click();
  };
  for (const n of [1, 2]) { await cargar('Cinta de prueba', '1.500'); await expect(hoja).toBeHidden(); await expect(renglon(page, 'Cinta de prueba')).toHaveCount(n); }
  const perdidas = await perderLaRespuesta(page, '/panel/finanzas');
  await cargar('Moto de prueba', '2.000');
  await expect(hoja.getByText('No llegó la respuesta.')).toBeVisible();
  expect(perdidas()).toBe(1);
  await expect(hoja.getByLabel('Monto')).toHaveValue('2.000');
  await boton(hoja, 'Guardar').click();
  await expect(hoja).toBeHidden();
  await expect(renglon(page, 'Moto de prueba')).toHaveCount(1);

  const corregir = page.getByRole('dialog', { name: 'Corregir el gasto' });
  await boton(page, 'Moto de prueba').click();
  await expect(corregir.getByLabel('Monto')).toHaveValue('2.000');
  await corregir.getByLabel('Monto').fill('2.500');
  await boton(corregir, 'Guardar').click();
  await expect(corregir).toBeHidden();
  await expect(renglon(page, 'Moto de prueba')).toContainText('− $ 2.500');
  page.once('dialog', (d) => void d.accept());
  await boton(page, 'Moto de prueba').click();
  await boton(corregir, 'Borrar este gasto').click();
  await expect(renglon(page, 'Moto de prueba')).toHaveCount(0);
});

test('R22 · la caja: un retiro baja lo que hay y un ajuste la deja en lo que se contó', async ({ page }) => {
  await ir(page, '/panel/caja');
  const efectivo = page.locator('.caja-medios li').filter({ hasText: 'Efectivo' }).locator('strong');
  const hay = async () => Number((await efectivo.textContent())!.replace(/[^\d−]/g, '').replace('−', '-'));
  const antes = await hay();
  const hoja = page.getByRole('dialog', { name: 'Mover la caja' });
  await boton(page, 'Retiro o aporte').click();
  await elegir(hoja, 'Efectivo');
  await hoja.getByLabel('Monto').fill('1.000');
  await boton(hoja, 'Anotarlo').click();
  await expect(page.getByText('Anotado: − $ 1.000.')).toBeVisible();
  await expect.poll(hay).toBe(antes - 1000);
  await boton(page, 'Retiro o aporte').click();
  await elegir(hoja, 'Ajuste');
  await elegir(hoja, 'Efectivo');
  await hoja.getByLabel('Cuánto contaste').fill('5.000');
  await boton(hoja, 'Anotarlo').click();
  await expect(hoja).toBeHidden();
  await expect(efectivo).toHaveText('$ 5.000');
});

test('R36 · el cierre de caja: dice si coincide mientras se escribe, anota la diferencia y el retiro, y después se sigue vendiendo', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de después del cierre', { precio: '8.000' });
  await ir(page, '/panel/caja');
  const efectivo = page.locator('.caja-medios li').filter({ hasText: 'Efectivo' }).locator('strong');
  const antes = (await efectivo.innerText()).trim(), hay = Number(antes.replace(/\D/g, ''));
  const hoja = page.getByRole('dialog', { name: 'Cerrar la caja' });
  await boton(page, 'Cerrar la caja').click();
  await expect(hoja.getByText('En efectivo tendría que haber')).toContainText(antes);
  await hoja.getByLabel('Cuánto contaste').fill(String(hay));
  await expect(hoja.getByText('Coincide')).toBeVisible();
  await hoja.getByLabel('Cuánto contaste').fill(String(hay - 500));
  await expect(hoja.getByText('Faltan $ 500')).toBeVisible();
  // No se puede retirar más de lo que hay.
  await hoja.getByLabel('Cuánto retirás').fill(String(hay));
  await boton(hoja, 'Cerrar la caja').click();
  await expect(hoja.locator('.error')).toBeVisible();
  await boton(hoja, 'Retirar todo').click();
  await expect(hoja.getByText('Quedan $ 0 en la caja.')).toBeVisible();
  await hoja.getByLabel('Nota').fill('Faltó un vuelto.');
  await boton(hoja, 'Cerrar la caja').click();
  await expect(page.getByText('Cerraste la caja. Faltan $ 500, y quedó anotado. En efectivo no queda nada.')).toBeVisible();
  await expect(hoja).toBeHidden();
  await expect(efectivo).toHaveText('$ 0');
  const cierre = page.getByRole('region', { name: 'Últimos cierres' }).getByRole('listitem').first();
  await expect(cierre).toContainText('Faltan $ 500'); await expect(cierre).toContainText('Faltó un vuelto.');
  await vender(page, prenda.nombre);
  await ir(page, '/panel/caja');
  await expect(efectivo).toHaveText('$ 8.000');
});

test('R18 · si se corta justo después de anotar, la pantalla sigue a la vista, lo dice y se pone al día sola', async ({ page }) => {
  await ir(page, '/panel/caja');
  const [hoja, hay, lee] = [page.getByRole('dialog', { name: 'Mover la caja' }), page.locator('.numero-principal dd').first(), await lecturas(page)];
  const antes = await hay.innerText();
  lee.cortar();
  await boton(page, 'Retiro o aporte').click();
  await elegir(hoja, 'Efectivo');
  await hoja.getByLabel('Monto').fill('700');
  await boton(hoja, 'Anotarlo').click();
  await expect(page.getByText('Anotado: − $ 700.')).toBeVisible();
  await expect(page.getByText('Sin conexión: esto es lo último que vimos.')).toBeInViewport({ ratio: 0.99 });
  await expect(hay).toHaveText(antes);
  lee.volver();
  await expect(hay).not.toHaveText(antes, { timeout: 15_000 });
  await expect(page.getByText('Sin conexión')).toHaveCount(0);
});

test('R23 · quien solo vende no ve la plata ni los ajustes, y al sacarla deja de entrar', async ({ page, tienda, browser }) => {
  await ir(page, '/panel/equipo');
  await boton(page, 'Sumar a alguien').click();
  const hoja = page.getByRole('dialog', { name: 'Sumar a alguien' });
  await hoja.getByLabel('Mail').fill(cuentaDeClienta.mail); // Ya tiene su contraseña: entra con esa, sin ningún enlace.
  await hoja.getByLabel('Nombre').fill('Vendedora de prueba');
  await boton(hoja, 'Sumarla').click();
  await expect(hoja).toBeHidden();
  await expect(renglon(page, 'Vendedora de prueba')).toContainText('Ventas');

  const suya = await (await browser.newContext({ baseURL: tienda.url, storageState: await (await sesion(tienda, 'clienta')).storageState() })).newPage();
  await ir(suya, '/panel');
  await expect(suya.getByText('Vendido hoy')).toBeVisible();
  await expect(suya.getByText('En caja')).toHaveCount(0);
  await ir(suya, '/panel/mas');
  for (const parte of ['Finanzas', 'Caja', 'Medios de pago', 'Equipo', 'Ajustes', 'Gastos']) await expect(suya.getByRole('link', { name: parte }), parte).toHaveCount(0);
  for (const r of ['/panel/finanzas', '/panel/finanzas.data', '/panel/caja', '/panel/precios', '/panel/precios.data', '/panel/medios', '/panel/equipo', '/panel/ajustes', '/panel/planillas/ventas']) expect((await suya.request.get(r)).status(), r).toBe(403);
  await ir(page, `/panel/prendas/${tienda.escenario.movida!.prenda}`);
  await expect(page.locator('[name=costo]')).toHaveCount(1);
  await ir(suya, `/panel/prendas/${tienda.escenario.movida!.prenda}`);
  await expect(suya.getByLabel('Proveedor')).toHaveCount(1);
  await expect(suya.locator('[name=costo]')).toHaveCount(0);
  // Las cuentas de las clientas sí: para vender y cobrar hacen falta. Un pago mal cargado lo quita quien administra.
  await ir(page, `/panel/clientas/${tienda.escenario.movida!.clienta}/cuenta`);
  await ir(suya, `/panel/clientas/${tienda.escenario.movida!.clienta}/cuenta`);
  for (const [p, cuantos] of [[page, 1], [suya, 0]] as const) {
    await p.locator('.movimientos').getByRole('button', { name: /^Pagó/ }).first().click();
    await expect(p.getByRole('dialog', { name: 'Un movimiento de su cuenta' })).toBeVisible();
    await expect(boton(p, 'Quitarlo, está mal cargado')).toHaveCount(cuantos);
  }
  await ir(page, '/panel/equipo');
  const prenda = await prendaNueva(tienda, 'Blusa de la vendedora');
  await vender(suya, prenda.nombre);
  await expect(suya.getByText('Venta cargada, por Vendedora de prueba')).toBeVisible();
  await expect(boton(suya, 'Quitar')).toHaveCount(0); // Un pago lo quita solo quien administra.

  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Cambiar a Vendedora de prueba' }).click();
  await boton(page, 'Sacarla del equipo').click();
  await expect(renglon(page, 'Vendedora de prueba')).toHaveCount(0);
  // Se le cierra en el momento, en todos lados. Si vuelve a entrar, es una clienta más.
  await suya.goto('/panel');
  await expect(suya.getByRole('heading', { name: 'Entrá a tu cuenta' })).toBeVisible();
  expect((await (await sesion(tienda, 'clienta')).get('/panel', { maxRedirects: 0 })).status()).toBe(403);
  await suya.context().close();
});

test('R20 · una clienta: se carga, no se repite, se le vende desde su ficha y sus datos se pueden borrar', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa para Inés', { precio: '15.000' });
  await ir(page, '/panel/clientas');
  await page.getByRole('link', { name: 'Cargar una clienta' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clienta nueva');
  await page.getByLabel('Nombre').fill('Inés de Prueba');
  await page.getByLabel('Teléfono').fill('381 555 7777');
  await boton(page, 'Cargarla').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Inés de Prueba');
  const ficha = new URL(page.url()).pathname;

  await ir(page, '/panel/clientas/nueva');
  await page.getByLabel('Nombre').fill('Otra Inés');
  await page.getByLabel('Teléfono').fill('+54 9 381 5557777');
  await tocarDesdeAbajo(page, 'Cargarla', 'Ya hay una clienta con ese teléfono o ese mail: Inés de Prueba.');

  await ir(page, ficha);
  await page.getByRole('link', { name: 'Venderle' }).click();
  await expect(page.getByText('Para Inés de Prueba.')).toBeVisible();
  await talleDe(page, prenda.nombre).click();
  await boton(page, 'Efectivo').click();
  await boton(page, 'Registrar la venta').click();
  await expect(page.getByRole('heading', { name: 'Inés de Prueba' })).toBeVisible();
  const venta = new URL(page.url()).pathname;
  await page.getByRole('link', { name: 'Ver su ficha' }).click();
  await expect(estado(page)).toContainText('$ 15.000 en 1 compra');
  await boton(page, 'Borrar sus datos').click();
  await boton(page, 'Borrarlos').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clientas');
  await expect(page.getByText('Inés de Prueba')).toHaveCount(0);
  await ir(page, venta);
  await expect(page.getByText('Sus datos se borraron.')).toBeVisible();
  await expect(page.locator('.cuentas-total')).toContainText('$ 15.000');
});

test('un medio de pago nuevo aparece al vender, y el que sube segundo queda como botón', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa con medio nuevo');
  await ir(page, '/panel/medios');
  await boton(page, 'Sumar un medio').click();
  await page.getByLabel('Medio 4').fill('Billetera de prueba');
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Subir Billetera de prueba' }).click();
  await boton(page, 'Guardar los medios').click();
  await expect(page.getByText('Guardamos los cambios.')).toBeVisible();
  await vender(page, prenda.nombre, 'Billetera de prueba');
  await expect(page.locator('.movimientos li')).toContainText('Billetera de prueba');
});

test('una prenda que todavía no tiene foto muestra el monograma entero, sin el nombre cortado', async ({ page, tienda }) => {
  const { nombre } = await prendaNueva(tienda, 'Chaleco marfil de prueba', { sinFoto: true });
  for (const ruta of ['/panel/prendas', '/panel/vender']) {
    await ir(page, ruta);
    const cuadrito = page.getByRole('listitem').filter({ hasText: nombre }).locator('.foto');
    await expect(cuadrito.locator('svg')).toBeVisible();
    const [caja, marca] = [(await cuadrito.boundingBox())!, (await cuadrito.locator('svg').boundingBox())!];
    expect(marca.width, ruta).toBeGreaterThanOrEqual(40); // El mínimo del manual para el monograma.
    expect([marca.x >= caja.x + 8, marca.x + marca.width <= caja.x + caja.width - 8, Math.abs(marca.x - caja.x - (caja.x + caja.width - marca.x - marca.width)) <= 1], ruta).toEqual([true, true, true]);
  }
});

test('"Con qué va" ofrece lo que se puede vender: de a pocas, con buscador, y lo elegido no se pierde al buscar', async ({ page, tienda }) => {
  await ir(page, '/panel/prendas?ver=vendidas');
  const vendida = (await page.locator('.panel-lista h2').first().textContent())!;
  await ir(page, `/panel/prendas/${tienda.escenario.movida!.prenda}`);
  const parte = page.getByRole('region', { name: 'Con qué va' });
  const cartas = parte.getByRole('listitem');
  const antes = await cartas.count();
  await expect(parte.locator('li').filter({ hasText: vendida })).toHaveCount(0);
  const escondida = (await parte.locator('li[hidden]').first().textContent())!;
  expect(await parte.locator('li').count()).toBeGreaterThan(antes);

  // Buscar no cambia la prenda, y Enter no la guarda.
  const buscar = parte.getByRole('searchbox');
  await buscar.fill(escondida);
  await expect(cartas).toHaveCount(1);
  await buscar.press('Enter');
  await expect(page.getByText('Hay cambios sin guardar.')).toHaveCount(0);
  await parte.getByRole('checkbox', { name: escondida }).check();
  await expect(page.getByText('Hay cambios sin guardar.')).toBeVisible();
  await buscar.fill('');
  await expect(cartas).toHaveCount(antes + 1);
  await expect(parte.getByRole('checkbox', { name: escondida })).toBeChecked();
  await buscar.fill('esto no está');
  await expect(parte.getByText('No hay nada con «esto no está».')).toBeVisible();
  await buscar.fill('');

  await page.locator('.panel-guardar').getByRole('button').last().click();
  await expect(page.getByText('Guardamos los cambios.')).toBeVisible();
  await expect(cartas.filter({ has: page.locator('input:checked') }).filter({ hasText: escondida })).toBeVisible();
  await parte.getByRole('button', { name: 'Ver más prendas' }).click();
  await expect(parte.locator('li[hidden]')).toHaveCount(0);
});

test('una lista larga del panel va de a tandas, y al volver de una ficha queda donde estaba', async ({ page, tienda }) => {
  for (let i = 0; i < 42; i += 7) await Promise.all(Array.from({ length: 7 }, (_, j) => prendaNueva(tienda, `Prenda ${i + j + 1} de la lista`, { sinFoto: true })));
  await ir(page, '/panel/prendas?ver=borrador');
  const filas = page.locator('.panel-lista > li');
  await expect(filas).toHaveCount(40);
  const mas = boton(page, 'Ver más prendas');
  await mas.click();
  await expect(mas).toHaveCount(0);
  const cuantas = await filas.count();
  expect(cuantas).toBeGreaterThanOrEqual(42);
  const ultima = filas.last().getByRole('link').first();
  await ultima.scrollIntoViewIfNeeded();
  const alto = await page.evaluate(() => Math.round(scrollY));
  await ultima.click();
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Stock');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Stock' })).toBeVisible();
  await expect(filas).toHaveCount(cuantas);
  await expect.poll(async () => Math.abs((await page.evaluate(() => Math.round(scrollY))) - alto)).toBeLessThanOrEqual(2);
  // Otra solapa empieza de nuevo.
  await page.getByRole('link', { name: /^Todas \d/ }).click();
  await expect(filas).toHaveCount(40);
  // La cruz borra lo buscado y el campo no cambia de alto.
  const buscar = page.getByRole('searchbox');
  const { height: alta } = (await buscar.boundingBox())!;
  await buscar.fill('Prenda 42 de');
  await expect.poll(() => filas.count()).toBeLessThan(5); // El 42 también puede ser el código de otra.
  const campo = (await buscar.boundingBox())!;
  expect(campo.height).toBe(alta);
  await page.touchscreen.tap(campo.x + campo.width - 22, campo.y + campo.height / 2);
  await expect(buscar).toHaveValue('');
  await expect(filas).toHaveCount(40);
});

test('las planillas bajan enteras y se abren en Excel', async ({ page, tienda }) => {
  await ir(page, '/panel/mas');
  const enlaces = page.locator('.planillas a');
  await expect(enlaces).toHaveCount(7);
  for (const ruta of await enlaces.evaluateAll((l) => l.map((a) => a.getAttribute('href')!))) {
    const r = await page.request.get(`${tienda.url}${ruta}`);
    expect(r.status(), ruta).toBe(200);
    expect(r.headers()['content-disposition'], ruta).toMatch(/^attachment; filename="froda-[a-z]+-\d{4}-\d\d-\d\d\.csv"$/);
    const [bytes, texto] = [await r.body(), await r.text()];
    expect([...bytes.subarray(0, 3)], ruta).toEqual([0xef, 0xbb, 0xbf]);
    const [titulos, ...filas] = texto.trim().split('\r\n');
    expect(filas.length, ruta).toBeGreaterThan(0);
    for (const f of filas) expect(f.replace(/"[^"]*"/g, '').split(';').length, `${ruta}: ${f}`).toBe(titulos!.split(';').length);
  }
});
