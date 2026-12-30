// R27 y R28: lo que cada clienta debe o tiene a favor, y quiénes crearon su cuenta en la tienda.
// Los precios y los nombres son inventados.
import type { Locator, Page } from '@playwright/test';
import { hoy } from '../../app/dominio/plazo.ts';
import { comoEquipo, crearCuenta, expect, ir, lecturas, otra, perderLaRespuesta, prendaNueva, test } from './tienda.ts';

test.use({ semilla: 'gestion' });
test.beforeEach(async ({ context, tienda }) => { test.setTimeout(60_000); await comoEquipo(context, tienda); });

const boton = (p: Page | Locator, nombre: string) => p.getByRole('button', { name: nombre, exact: true });
const elegir = (p: Page | Locator, nombre: string) => p.getByRole('radio', { name: nombre, exact: true }).check();
const enlace = (p: Page | Locator, nombre: string) => p.getByRole('link', { name: nombre, exact: true });
const hoja = (p: Page, nombre: string) => p.getByRole('dialog', { name: nombre });
const titulo = (p: Page, texto: string | RegExp) => expect(p.getByRole('heading', { level: 1 })).toHaveText(texto);
/** Lo primero que se ve en una cuenta: debe, tiene a favor o está al día. */
const principal = (p: Page) => p.locator('.numero-principal');
const talleDe = (p: Page, prenda: string) => p.getByRole('listitem').filter({ hasText: prenda }).getByRole('button', { name: 'Talle M' });
/** Lo que hizo un toque tiene que verse entero sin moverse, y un lector de pantalla tiene que leerlo. */
async function avisa(p: Page, texto: string) {
  const aviso = p.getByRole('alert').filter({ hasText: texto });
  await expect(aviso).toBeInViewport({ ratio: 1 });
  await expect(aviso).toBeFocused();
}
/** Lo que hay en la caja, en pesos. Se mira en otra pestaña para no perder dónde se está. */
async function enCaja(p: Page): Promise<number> {
  const q = await p.context().newPage();
  await ir(q, '/panel/caja');
  const montos = await q.locator('.caja-medios li strong').allTextContents();
  await q.close();
  return montos.reduce((n, m) => n + Number(m.replace(/[^\d−]/g, '').replace('−', '-')), 0);
}

/** Le vende una prenda nueva y paga una parte. Sin ficha, escribe el nombre. Termina en la venta. */
async function venderle(p: Page, prenda: string, { ficha, nombre, paga }: { ficha?: string; nombre?: string; paga: string }) {
  await ir(p, `/panel/vender${ficha ? `?clienta=${ficha}` : ''}`);
  await talleDe(p, prenda).click();
  await boton(p, 'Ver la cuenta').click();
  await elegir(p, 'Efectivo');
  await p.getByLabel('Cuánto paga').fill(paga);
  if (nombre) await p.getByLabel('Nombre').fill(nombre);
  await boton(p, 'Registrar la venta').click();
  await expect(p.getByText('Ya está registrada.')).toBeVisible();
}
async function irASuCuenta(p: Page): Promise<{ ficha: string }> {
  await enlace(p, 'Ver su ficha').click();
  await enlace(p, 'Ver su cuenta').click();
  await expect(principal(p)).toBeVisible();
  await expect(p).toHaveURL(/\/cuenta$/);
  return { ficha: /clientas\/([^/]+)\//.exec(p.url())![1]! };
}

test('R27 · cobrarle la cuenta: un solo pago cubre primero la compra más vieja, no se repite y se puede quitar', async ({ page, tienda }) => {
  const [una, otraMas] = [await prendaNueva(tienda, 'Blusa de la cuenta', { precio: '30.000' }), await prendaNueva(tienda, 'Pollera de la cuenta', { precio: '20.000' })];
  await venderle(page, una.nombre, { nombre: 'Irma de Prueba', paga: '10.000' });
  const { ficha } = await irASuCuenta(page);
  await expect(principal(page)).toContainText('$ 20.000');
  await venderle(page, otraMas.nombre, { ficha, paga: '5.000' });
  const antes = await enCaja(page);

  // Se llega desde Clientas, en la solapa de las cuentas.
  await ir(page, '/panel/clientas');
  await page.getByRole('link', { name: 'Cuentas' }).click();
  await expect(page).toHaveURL(/ver=cuentas/);
  const renglon = page.getByRole('region', { name: 'Por cobrar' }).getByRole('listitem').filter({ hasText: 'Irma de Prueba' });
  await expect(renglon).toContainText('$ 35.000');
  await expect(renglon).toContainText('2 compras');
  await enlace(renglon, 'Irma de Prueba').click();
  await titulo(page, 'Irma de Prueba');
  await expect(principal(page)).toContainText('De 2 compras');

  const cobrar = hoja(page, 'Cobrar');
  await boton(page, 'Cobrar').click();
  await expect(cobrar.getByLabel('Monto')).toHaveValue('35.000');
  await cobrar.getByLabel('Monto').fill('99.000');
  await boton(cobrar, 'Anotar el pago').click();
  await expect(cobrar.getByText('Elegí el medio de pago.')).toBeVisible();
  await expect(cobrar.getByText('Es más de lo que debe: $ 35.000.')).toBeVisible();
  // Mientras se escribe, muestra a qué va: primero lo más viejo.
  await cobrar.getByLabel('Monto').fill('25.000');
  await expect(cobrar.locator('.cuenta-reparto dl > div')).toHaveText([/Queda paga.*\$\s20\.000$/, /Faltan \$\s10\.000.*\$\s5\.000$/]);
  await elegir(cobrar, 'Transferencia');
  const perdidas = await perderLaRespuesta(page, `/panel/clientas/${ficha}/cuenta`);
  await boton(cobrar, 'Anotar el pago').click();
  await avisa(page, 'No llegó la respuesta.');
  expect(perdidas()).toBe(1);
  await boton(page, 'Cobrar').click();
  await expect(cobrar.getByLabel('Monto')).toHaveValue('25.000');
  await boton(cobrar, 'Anotar el pago').click();
  await avisa(page, 'Anotado: pagó $ 25.000.');
  await expect(principal(page)).toContainText('$ 10.000');
  await expect(page.getByRole('region', { name: 'Lo que debe' }).getByRole('listitem')).toHaveCount(1);
  expect(await enCaja(page)).toBe(antes + 25_000);

  // En la cuenta es un solo renglón. Al tocarlo dice de qué ventas es, y se quita de las dos a la vez.
  const movimientos = page.getByRole('region', { name: 'Movimientos' }).getByRole('listitem');
  await expect(movimientos).toHaveCount(5);
  await expect(movimientos.first()).toContainText('Por 2 compras');
  await boton(movimientos.first(), 'Pagó $ 25.000').click();
  const suyo = hoja(page, 'Un movimiento de su cuenta');
  await expect(suyo.getByRole('listitem')).toHaveCount(2);
  page.once('dialog', (d) => { expect(d.message()).toMatch(/Se quita de las ventas \d+ y \d+\./); void d.accept(); });
  await boton(suyo, 'Quitarlo, está mal cargado').click();
  await avisa(page, 'Lo quitamos.');
  await expect(principal(page)).toContainText('$ 35.000');
  await expect(movimientos).toHaveCount(4);
  expect(await enCaja(page)).toBe(antes);
});

test('R27 · si se corta justo después de cobrar, la cuenta sigue a la vista, no se cobra dos veces y se pone al día sola', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa a media señal', { precio: '30.000' });
  await venderle(page, prenda.nombre, { nombre: 'Delia de Prueba', paga: '10.000' });
  await irASuCuenta(page);
  const [antes, cobrar, lee] = [await enCaja(page), hoja(page, 'Cobrar'), await lecturas(page)];
  const pagar = async () => { await boton(page, 'Cobrar').click(); await elegir(cobrar, 'Efectivo'); await boton(cobrar, 'Anotar el pago').click(); };
  lee.cortar();
  await pagar();
  await avisa(page, 'Anotado: pagó $ 20.000.');
  await expect(page.getByText('Sin conexión: esto es lo último que vimos.')).toBeVisible();
  await expect(principal(page)).toContainText('$ 20.000');
  // Como todavía ve la deuda, prueba de nuevo.
  await pagar();
  await expect(cobrar).toBeHidden();
  expect(await enCaja(page)).toBe(antes + 20_000);
  lee.volver();
  await expect(principal(page)).toContainText('Al día', { timeout: 15_000 });
  await expect(page.getByText('Sin conexión')).toHaveCount(0);
});

test('R27 · lo que tiene a favor: se usa en la próxima compra, completa el resto y no suma dos veces en la caja', async ({ page, tienda }) => {
  const [una, otraMas] = [await prendaNueva(tienda, 'Blusa que no se llevó', { precio: '40.000' }), await prendaNueva(tienda, 'Blusa que sí se llevó', { precio: '55.000' })];
  await venderle(page, una.nombre, { nombre: 'Berta de Prueba', paga: '40.000' });
  await boton(page, 'Cancelar la venta').click();
  await elegir(hoja(page, 'Cancelar'), 'Le quedan a favor');
  await boton(hoja(page, 'Cancelar'), 'Cancelarla').click();
  await expect(page.locator('.bajada').first()).toContainText('Cancelada');
  const { ficha } = await irASuCuenta(page);
  await expect(principal(page)).toContainText('Tiene a favor');
  await expect(principal(page)).toContainText('$ 40.000');
  const antes = await enCaja(page);

  await enlace(page, 'Venderle').click();
  await expect(page.getByText('Para Berta de Prueba, que tiene $ 40.000 a favor.')).toBeVisible();
  await talleDe(page, otraMas.nombre).click();
  await boton(page, 'Ver la cuenta').click();
  // Aunque no se use, no pasa desapercibido.
  const barra = page.locator('.cuenta-barra');
  await expect(barra).toContainText('Tiene a favor, sin usar$ 40.000');
  await page.getByRole('checkbox', { name: 'Usar los $ 40.000 que tiene a favor' }).check();
  await expect(barra).toContainText('Usa a favor− $ 40.000');
  await expect(barra).toContainText('Falta pagar$ 15.000');
  await elegir(page, 'Efectivo');
  await expect(page.getByLabel('Cuánto paga')).toHaveValue('15.000');
  await boton(page, 'Registrar la venta').click();
  await expect(page.getByText('Ya está registrada.')).toBeVisible();
  await expect(page.locator('.movimientos li')).toHaveCount(2);
  await expect(page.locator('.movimientos li').filter({ hasText: 'A favor, de la venta' })).toContainText('$ 40.000');
  await expect(page.locator('.venta-falta')).toHaveCount(0);
  expect(await enCaja(page)).toBe(antes + 15_000);
  await ir(page, `/panel/clientas/${ficha}/cuenta`);
  await expect(principal(page)).toContainText('Al día');
  await expect(boton(page, 'Cobrar')).toHaveCount(0);
});

test('R27 · quien debe una compra y tiene a favor otra lo ve junto, y con un toque una paga la otra', async ({ page, tienda }) => {
  const cuenta = `/panel/clientas/${tienda.escenario.movida!.clienta}/cuenta`;
  const antes = await enCaja(page);
  await ir(page, cuenta);
  await expect(principal(page)).toContainText('$ 60.500');
  await expect(page.locator('.venta-falta')).toContainText('$ 36.000');
  await boton(page, 'Usarlo').click();
  const usar = hoja(page, 'Usar lo que tiene a favor');
  await expect(usar.locator('dl > div')).toHaveText([/Debe\$\s60\.500/, /Usa−\s\$\s36\.000/, /Sigue debiendo\$\s24\.500/]);
  await boton(usar, 'Usarlo').click();
  await avisa(page, 'Usó $ 36.000 que tenía a favor.');
  await expect(principal(page)).toContainText('$ 24.500');
  await expect(page.locator('.venta-falta')).toHaveCount(0);
  expect(await enCaja(page)).toBe(antes); // Esa plata ya había entrado.

  // Si fue un error, se quita y todo queda como estaba.
  await boton(page.getByRole('region', { name: 'Movimientos' }), 'Usó $ 36.000 a favor').first().click();
  page.once('dialog', (d) => void d.accept());
  await boton(hoja(page, 'Un movimiento de su cuenta'), 'Quitarlo, está mal cargado').click();
  await avisa(page, 'Lo quitamos.');
  await expect(principal(page)).toContainText('$ 60.500');
  await expect(page.locator('.venta-falta')).toContainText('$ 36.000');

  // Lo mismo, desde la venta que debe: se usa solo en esa.
  await page.getByRole('region', { name: 'Lo que debe' }).getByRole('link', { name: /^Venta \d+$/ }).first().click();
  await expect(page.locator('.venta-falta').filter({ hasText: 'Falta cobrar' })).toContainText('$ 27.500');
  await boton(page, 'Usarlo acá').click();
  await expect(usar.locator('dl > div').last()).toHaveText(/Le quedan a favor\$\s8\.500/);
  await boton(usar, 'Usarlo').click();
  await expect(page.locator('.venta-falta')).toHaveCount(0);
  await expect(page.locator('.movimientos li')).toHaveCount(2);
  await ir(page, cuenta);
  await expect(principal(page)).toContainText('$ 33.000');
  await expect(page.locator('.venta-falta')).toContainText('$ 8.500');
});

test('R27 · lo que queda debiendo tiene nombre: lo pide al vender, y si una venta quedó sin él se le pone después', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de quién sabe', { precio: '30.000' });
  await ir(page, '/panel/vender');
  await talleDe(page, prenda.nombre).click();
  await boton(page, 'Ver la cuenta').click();
  await elegir(page, 'Efectivo');
  await page.getByLabel('Cuánto paga').fill('10.000');
  await boton(page, 'Registrar la venta').click();
  await expect(page.getByText('Poné de quién es: queda plata por cobrar.')).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('Nombre')).toBeFocused();
  await page.getByLabel('Nombre').fill('Olga de Prueba');
  await boton(page, 'Registrar la venta').click();
  await expect(page.getByText('Ya está registrada.')).toBeVisible();

  await ir(page, '/panel/clientas?ver=cuentas');
  await expect(page.getByRole('region', { name: 'Por cobrar' }).getByRole('listitem').filter({ hasText: 'Olga de Prueba' })).toContainText('$ 20.000');
  // La que quedó sin nombre está aparte, y se resuelve desde ahí.
  const sinNombre = page.getByRole('region', { name: 'Sin clienta' });
  await expect(sinNombre.getByRole('listitem')).toHaveCount(1);
  await sinNombre.getByRole('link').first().click();
  await enlace(page, 'Corregir los datos').click();
  await titulo(page, 'Corregir los datos');
  await page.getByRole('textbox', { name: 'Nombre' }).fill('Pilar de Prueba');
  await boton(page, 'Guardar los cambios').click();
  await titulo(page, /^Venta \d+$/);
  await ir(page, '/panel/clientas?ver=cuentas');
  await expect(page.getByRole('region', { name: 'Por cobrar' }).getByRole('listitem').filter({ hasText: 'Pilar de Prueba' })).toContainText('$ 48.000');
  await expect(page.getByRole('region', { name: 'Sin clienta' })).toHaveCount(0);
});

test('R28 · quien crea su cuenta en la tienda aparece en Clientas, con su mail y nunca con su contraseña', async ({ page, tienda, browser }) => {
  const [creada, sinConfirmar] = [otra().mail, otra().mail];
  const [una, dos] = await Promise.all([1, 2].map(async () => (await browser.newContext({ baseURL: tienda.url })).newPage()));
  await crearCuenta(una!, creada);
  await ir(dos!, '/cuenta/crear');
  await dos!.getByRole('textbox', { name: 'Mail' }).fill(sinConfirmar);
  await boton(dos!, 'Crear la cuenta').click();
  await expect(dos!.getByRole('heading', { name: 'Revisá tu mail' })).toBeVisible();
  await una!.context().close(); await dos!.context().close();

  await ir(page, '/panel/clientas?ver=web');
  const suya = page.getByRole('listitem').filter({ hasText: creada });
  await expect(suya).toContainText('Sin pedidos');
  await expect(suya.getByRole('link')).toHaveCount(0); // Todavía no tiene ficha: no compró nada.
  await expect(page.getByText(sinConfirmar)).toHaveCount(0);
  expect(await page.content()).not.toMatch(/scrypt|"clave"/);

  // La que ya es clienta lleva a su ficha, que dice desde cuándo tiene cuenta y con qué mail entra.
  const larga = page.getByRole('listitem').filter({ hasText: 'María de los Ángeles' });
  await expect(larga).toContainText('maria.de.los.angeles.fernandez.de.la.vega@correo-de-prueba.test');
  await larga.getByRole('link').click();
  await titulo(page, 'María de los Ángeles Fernández de la Vega');
  await expect(page.getByText(/^Tiene cuenta en la tienda desde/)).toContainText('maria.de.los.angeles');
});

test('R27 · buscar en Clientas busca en la solapa abierta, y lo escrito no va en la dirección', async ({ page }) => {
  await ir(page, '/panel/clientas');
  const buscar = page.getByRole('searchbox', { name: 'Buscar una clienta' });
  const filas = page.locator('.panel-lista > li');
  await buscar.fill('angeles');
  await expect(filas).toHaveCount(1);
  await expect(filas).toContainText('Debe $');
  await expect(filas).toContainText('A favor $');
  // Al cambiar de solapa sigue lo que se escribió: debe y tiene a favor, así que está en las dos listas.
  await page.getByRole('link', { name: 'Cuentas' }).click();
  await expect(page.getByRole('region', { name: 'Por cobrar' }).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'A favor de clientas' }).getByRole('listitem')).toHaveCount(1);
  await expect(buscar).toHaveValue('angeles');
  await page.getByRole('link', { name: 'En la web' }).click();
  await expect(filas).toHaveCount(1);
  await buscar.fill('sin.nombre@');
  await expect(filas).toHaveText(/^sin\.nombre@prueba\.test/);
  await buscar.fill('Emilia');
  await expect(page.getByText('No hay ninguna con «Emilia» entre las que tienen cuenta.')).toBeVisible();
  await page.getByRole('link', { name: 'Cuentas' }).click();
  await expect(filas).toHaveText(/^Emilia Prueba/);
  await expect(filas).toContainText(hoy(Date.now()).slice(-2).replace(/^0/, ''));
  expect(page.url()).not.toMatch(/emilia/i);
});
