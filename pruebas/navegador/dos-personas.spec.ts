// Dos personas del equipo con lo mismo abierto, o la web vendiendo mientras alguien escribe en el panel:
// nada se anota dos veces, y nadie pisa sin querer lo que hizo la otra. Los precios y los nombres son inventados.
import type { Browser, Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { comoEquipo, completar, confirmar, enElPedido, expect, ir, otra, prendaNueva, sumar, test, tocarDesdeAbajo, type Tienda } from './tienda.ts';

test.use({ semilla: 'gestion' });
test.beforeEach(async ({ context, tienda }) => { await comoEquipo(context, tienda); });

const boton = (p: Page | Locator, nombre: string) => p.getByRole('button', { name: nombre, exact: true });
const elegir = (p: Page | Locator, nombre: string) => p.getByRole('radio', { name: nombre, exact: true }).check();
const estado = (p: Page) => p.locator('.bajada').first();
const aviso = (p: Page) => p.locator('.panel-guardar .error');
const CAMBIO = 'Cambió mientras tenías esto abierto';
const fotoLisa = () => sharp({ create: { width: 900, height: 1200, channels: 3, background: '#EDE4D3' } }).png().toBuffer();
/** El teléfono de la compañera: otra página, con la misma sesión del equipo. */
const elOtro = async (p: Page, ruta: string) => { const q = await p.context().newPage(); await ir(q, ruta); return q; };
const seOfrece = async (p: Page, slug: string) => { await ir(p, `/prendas/${slug}`); await expect(p.getByRole('button', { name: 'Sumar a la bolsa' }).filter({ visible: true }).first()).toBeVisible(); };
const seVendio = async (p: Page, slug: string) => { await ir(p, `/prendas/${slug}`); await expect(p.getByText('Esta pieza ya se vendió.')).toBeVisible(); };

async function vender(p: Page, prenda: string) {
  await ir(p, '/panel/vender');
  await p.getByRole('listitem').filter({ hasText: prenda }).getByRole('button', { name: 'Talle M' }).click();
  await boton(p, 'Efectivo').click();
  await boton(p, 'Registrar la venta').click();
  await expect(p.getByText('Ya está registrada.')).toBeVisible();
}
/** Una clienta la pide en la web, desde su teléfono. */
async function pedirla(b: Browser, t: Tienda, slug: string, nombre: string) {
  const c = await b.newContext({ baseURL: t.url });
  const p = await c.newPage();
  await sumar(p, slug);
  await ir(p, '/compra');
  await completar(p, { ...otra(), nombre });
  await p.getByText('Retiro en el showroom').click();
  await p.locator('.compra-pasos').getByText('Transferencia').click();
  await confirmar(p);
  await enElPedido(p);
  await c.close();
}

test('R18 · la misma seña anotada desde dos teléfonos entra una sola vez, y la segunda ve cómo quedó', async ({ page, tienda, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa señada de a dos', { precio: '30.000' });
  await pedirla(browser, tienda, prenda.slug, 'Nora Prueba');
  await ir(page, '/panel/pedidos?buscar=Nora%20Prueba');
  await page.getByRole('link', { name: 'Nora Prueba' }).click();
  await expect(boton(page, 'Cobrar')).toBeVisible();
  const suya = await elOtro(page, new URL(page.url()).pathname);
  const senar = async (p: Page) => {
    const hoja = p.getByRole('dialog', { name: 'Cobrar' });
    await boton(p, 'Cobrar').click();
    await hoja.getByLabel('Monto').fill('10.000');
    await boton(hoja, 'Anotar el pago').click();
    await expect(hoja).toBeHidden();
  };
  await senar(suya);
  await expect(suya.locator('.venta-falta')).toContainText('$ 20.000');
  await senar(page);
  await expect(page.getByRole('alert')).toContainText(CAMBIO);
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.movimientos li')).toHaveCount(1);
  await expect(page.locator('.venta-falta')).toContainText('$ 20.000');
  // Si de verdad era otra seña, ahora que la ve se puede anotar.
  await senar(page);
  await expect(page.locator('.movimientos li')).toHaveCount(2);
  await expect(page.locator('.venta-falta')).toContainText('$ 10.000');
});

test('R27 · las dos le cobran la cuenta a la misma clienta: entra un solo pago, y la segunda ve cómo quedó', async ({ page, tienda }) => {
  const ruta = `/panel/clientas/${tienda.escenario.movida!.cuentaDebe}/cuenta`;
  await ir(page, ruta);
  const suya = await elOtro(page, ruta);
  const cobrar = async (p: Page) => {
    const hoja = p.getByRole('dialog', { name: 'Cobrar' });
    await boton(p, 'Cobrar').click();
    await elegir(hoja, 'Efectivo');
    await hoja.getByLabel('Monto').fill('12.000');
    await boton(hoja, 'Anotar el pago').click();
    await expect(hoja).toBeHidden();
  };
  await cobrar(suya);
  await expect(suya.getByRole('alert')).toContainText('Anotado: pagó $ 12.000.');
  await cobrar(page);
  await expect(page.getByRole('alert')).toContainText(CAMBIO);
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.numero-principal')).toContainText('$ 20.000');
  await expect(page.getByRole('button', { name: 'Pagó $ 12.000' })).toHaveCount(1);
});

test('R22 · se cuenta la caja mientras la otra vende: avisa cuánto tendría que haber y no borra esa venta', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa del recuento', { precio: '7.000' });
  await ir(page, '/panel/caja');
  const efectivo = page.locator('.caja-medios li').filter({ hasText: 'Efectivo' }).locator('strong');
  const antes = Number((await efectivo.textContent())!.replace(/\D/g, ''));
  const plata = (n: number) => `$ ${n.toLocaleString('es-AR')}`;
  const hoja = page.getByRole('dialog', { name: 'Mover la caja' });
  await boton(page, 'Retiro o aporte').click();
  await elegir(hoja, 'Ajuste');
  await elegir(hoja, 'Efectivo');
  await expect(hoja.getByText(`Según las cuentas, ${plata(antes)}.`)).toBeVisible();
  await hoja.getByLabel('Cuánto contaste').fill(String(antes - 500));
  await vender(await elOtro(page, '/panel'), prenda.nombre);
  await boton(hoja, 'Anotarlo').click();
  await expect(hoja.getByRole('alert')).toContainText(`Mientras contabas entró o salió plata: ahora tendría que haber ${plata(antes + 7000)}. Contá de nuevo.`);
  await expect(hoja.getByText(`Según las cuentas, ${plata(antes + 7000)}.`)).toBeVisible();
  await expect(efectivo).toHaveText(plata(antes + 7000));
  await hoja.getByLabel('Cuánto contaste').fill(String(antes + 6500));
  await boton(hoja, 'Anotarlo').click();
  await expect(page.getByText('Anotado: − $ 500.')).toBeVisible();
  await expect(efectivo).toHaveText(plata(antes + 6500));
});

test('R21 · las dos corrigen el mismo gasto: la segunda ve el aviso entero y no vuelve al monto viejo', async ({ page }) => {
  await ir(page, '/panel/finanzas');
  await boton(page, 'Cargar un gasto').click();
  const nuevo = page.getByRole('dialog', { name: 'Cargar un gasto' });
  await nuevo.getByLabel('Qué fue').fill('Flete de las dos');
  await nuevo.getByLabel('Monto').fill('3.000');
  await elegir(nuevo, 'Efectivo');
  await boton(nuevo, 'Guardar').click();
  await expect(nuevo).toBeHidden();
  const abrirlo = async (p: Page) => { await boton(p, 'Flete de las dos').click(); const h = p.getByRole('dialog', { name: 'Corregir el gasto' }); await expect(h.getByLabel('Monto')).toHaveValue('3.000'); return h; };
  const mia = await abrirlo(page);
  const suya = await elOtro(page, '/panel/finanzas');
  const deElla = await abrirlo(suya);
  await deElla.getByLabel('Monto').fill('4.000');
  await boton(deElla, 'Guardar').click();
  await expect(deElla).toBeHidden();
  await mia.getByLabel('Categoría').selectOption({ index: 1 });
  await boton(mia, 'Guardar').click();
  await expect(mia.getByRole('alert')).toContainText(CAMBIO);
  await expect(mia.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await boton(mia, 'Volver').click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Flete de las dos' })).toContainText('$ 4.000');
});

test('R18 · los ajustes y los medios de pago desde dos pantallas: avisa, no pisa y muestra cómo quedó', async ({ page }) => {
  await ir(page, '/panel/ajustes');
  let suya = await elOtro(page, '/panel/ajustes');
  await suya.getByLabel('Minutos que se guarda la prenda').fill('75');
  await boton(suya, 'Guardar los ajustes').click();
  await expect(suya.getByText('Guardamos los cambios.')).toBeVisible();
  await page.getByLabel('Datos para transferir').fill('Datos de prueba, nada real.');
  // Insistir tampoco lo pisa.
  for (let i = 0; i < 2; i++) { await boton(page, 'Guardar los ajustes').click(); await expect(aviso(page)).toContainText(CAMBIO); await expect(boton(page, 'Guardar los ajustes')).toHaveAttribute('aria-busy', 'false'); }
  await expect(page.getByLabel('Datos para transferir')).toHaveValue('Datos de prueba, nada real.');
  await page.getByRole('link', { name: 'Ver cómo quedó' }).click();
  await expect(page.getByLabel('Minutos que se guarda la prenda')).toHaveValue('75');
  await expect(aviso(page)).toHaveCount(0);

  await ir(page, '/panel/medios');
  suya = await elOtro(page, '/panel/medios');
  await boton(suya, 'Sumar un medio').click();
  await suya.getByLabel('Medio 4').fill('Medio de la compañera');
  await boton(suya, 'Guardar los medios').click();
  await expect(suya.getByText('Guardamos los cambios.')).toBeVisible();
  await page.getByLabel('Medio 3').fill('Débito');
  for (let i = 0; i < 2; i++) { await boton(page, 'Guardar los medios').click(); await expect(aviso(page)).toContainText(CAMBIO); await expect(boton(page, 'Guardar los medios')).toHaveAttribute('aria-busy', 'false'); }
  await page.getByRole('link', { name: 'Ver cómo quedó' }).click();
  await expect(page.getByLabel('Medio 4')).toHaveValue('Medio de la compañera');
  await expect(page.getByLabel('Medio 3')).toHaveValue('Tarjeta de débito');
});

test('R18 · la web vende mientras se edita la prenda: sumar una foto y guardar no inventan unidades', async ({ page, tienda, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa editada en el medio', { unidades: 3, precio: '9.000' });
  await ir(page, `/panel/prendas/${prenda.id}`);
  await page.getByRole('combobox', { name: 'Color' }).fill('Rosa viejo');
  await pedirla(browser, tienda, prenda.slug, 'Pilar Prueba');
  // Al sumar la foto la página se actualiza, pero lo que se está escribiendo es de antes de esa venta.
  await page.locator('input[type=file]').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: await fotoLisa() });
  await expect(page.locator('.panel-fotos button.panel-foto')).toHaveCount(2);
  await boton(page, 'Guardar los cambios').click();
  await expect(page.getByText('Guardamos los cambios.')).toBeVisible();
  await expect(page.getByLabel('Unidades')).toHaveValue('2');
  await expect(page.getByRole('combobox', { name: 'Color' })).toHaveValue('Rosa viejo');
});

test('R18 · dos editan la misma prenda: la segunda no pisa el precio nuevo, aunque insista', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa con precio nuevo', { precio: '9.000' });
  await ir(page, `/panel/prendas/${prenda.id}`);
  await page.getByLabel('Descripción').fill('Con un detalle en el puño.');
  const suya = await elOtro(page, `/panel/prendas/${prenda.id}`);
  await suya.getByRole('textbox', { name: 'Precio' }).fill('11.000');
  await boton(suya, 'Guardar los cambios').click();
  await expect(suya.getByText('Guardamos los cambios.')).toBeVisible();
  for (let i = 0; i < 2; i++) { await boton(page, 'Guardar los cambios').click(); await expect(aviso(page)).toContainText(CAMBIO); await expect(boton(page, 'Guardar los cambios')).toHaveAttribute('aria-busy', 'false'); }
  await expect(page.getByLabel('Descripción')).toHaveValue('Con un detalle en el puño.');
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('link', { name: 'Ver cómo quedó' }).click();
  await expect(page.getByRole('textbox', { name: 'Precio' })).toHaveValue('11.000');
  await expect(aviso(page)).toHaveCount(0);
});

test('R19 · vuelve con una falla: no se ofrece, y al arreglarla vuelve al stock una sola vez', async ({ page, tienda, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa con el cierre roto', { precio: '18.000' });
  await vender(page, prenda.nombre);
  await page.getByRole('link', { name: 'Cambiar o devolver' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cambiar o devolver');
  await page.getByText(prenda.nombre).first().click();
  await elegir(page, 'Con una falla');
  await expect(page.getByText('Devuelve todo: la venta queda cancelada.')).toBeVisible();
  await elegir(page, 'Efectivo');
  await boton(page, 'Registrar la devolución').click();
  await expect(estado(page)).toContainText('Cancelada');
  const web = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  await seVendio(web, prenda.slug);

  await ir(page, `/panel/prendas/${prenda.id}`);
  await expect(page.getByLabel('Unidades')).toHaveValue('0');
  await page.getByRole('link', { name: 'Hay una con una falla' }).click();
  const suya = await elOtro(page, `/panel/prendas/${prenda.id}`);
  for (const p of [page, suya]) {
    await boton(p, 'Ya está arreglada').click();
    await expect(boton(p, 'Ya está arreglada')).toHaveCount(0);
    await expect(p.getByLabel('Unidades')).toHaveValue('1'); // Las dos lo avisaron: volvió una.
  }
  await seOfrece(web, prenda.slug);
  await web.context().close();
});

test('R19 · devolver todo lo de una venta con envío la cancela y devuelve también el envío', async ({ page, tienda }) => {
  await ir(page, `/panel/pedidos/${tienda.escenario.movida!.enviada}`);
  const total = (await page.locator('.cuentas-total dd').textContent())!.trim();
  await expect(page.locator('.cuentas')).toContainText('$ 4.000');
  await boton(page, 'Ya la recibió').click();
  await expect(estado(page)).toContainText('Entregada');
  await page.getByRole('link', { name: 'Cambiar o devolver' }).click();
  await page.locator('.cambio-lineas .opcion').click();
  await expect(estado(page)).toHaveText(`A favor de Lucía ${total}`);
  await elegir(page, 'Transferencia');
  await boton(page, 'Registrar la devolución').click();
  await expect(estado(page)).toContainText('Cancelada');
  await expect(page.locator('.movimientos li')).toHaveCount(2);
  await expect(page.locator('.movimientos li').filter({ hasText: 'Devolución' })).toContainText(total);
});

test('R19 · mientras se arma un cambio, la otra vende la prenda elegida: avisa y no cambia nada', async ({ page, tienda }) => {
  const [suya, nueva] = [await prendaNueva(tienda, 'Blusa que iba a volver', { precio: '20.000' }), await prendaNueva(tienda, 'Blusa que se fue antes', { precio: '20.000' })];
  await vender(page, suya.nombre);
  await page.getByRole('link', { name: 'Cambiar o devolver' }).click();
  await page.locator('.cambio-lineas .opcion').click();
  await page.getByLabel('Buscar una prenda').fill('se fue antes');
  await page.getByRole('listitem').filter({ hasText: nueva.nombre }).getByRole('button', { name: 'Talle M' }).click();
  await vender(await elOtro(page, '/panel'), nueva.nombre);
  await tocarDesdeAbajo(page, 'Registrar el cambio', 'No hicimos el cambio: esa prenda ya no está libre.');
  await page.getByRole('link', { name: /^Volver a la venta/ }).click();
  await expect(page.locator('.resumen-linea')).toHaveCount(1);
  await expect(page.locator('.resumen-linea')).toContainText(suya.nombre);
  await expect(estado(page)).toContainText('Entregada');
});
