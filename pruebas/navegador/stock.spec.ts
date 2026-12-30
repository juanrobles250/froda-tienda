// El stock como lo maneja el equipo: etiquetas que se leen al vender, colores de un modelo, viajes, precios desde el costo y prendas a medio cargar.
// Los precios y los nombres son inventados.
import type { Locator, Page } from '@playwright/test';
import leerQr from 'qr/decode.js';
import sharp from 'sharp';
import { codigosDe, comoEquipo, demorar, dibujado, expect, ir, prendaNueva, sesion, test } from './tienda.ts';

test.use({ semilla: 'gestion' });
test.beforeEach(async ({ context, tienda }) => { await comoEquipo(context, tienda); });

const boton = (p: Page | Locator, nombre: string) => p.getByRole('button', { name: nombre, exact: true });
const buscador = (p: Page) => p.getByRole('searchbox', { name: 'Buscar una prenda' });
const dice = (p: Page) => p.locator('.elegir-dice');
/** Un campo donde se escribe. Con sugerencias, como el color, es un combo. */
const campo = (p: Page, nombre: string) => p.getByRole('textbox', { name: nombre, exact: true }).or(p.getByRole('combobox', { name: nombre, exact: true }));
/** En la ficha de una prenda, el código y en qué estado está. */
const debajoDelTitulo = (p: Page) => p.locator('h1 + .suave');
/** Un lector de códigos es un teclado: escribe de corrido lo que dice la etiqueta y termina con Enter. */
const leer = async (p: Page, texto: string) => { await buscador(p).focus(); await p.keyboard.type(texto); await p.keyboard.press('Enter'); };
test('R30 · las etiquetas salen una por unidad, en la medida justa, y cada QR dice el código de la suya', async ({ page, tienda }) => {
  const { id } = await prendaNueva(tienda, 'Blusa con etiqueta', { talles: ['S', 'M'], unidades: 2 });
  const [s, m] = await codigosDe(tienda, id);
  await ir(page, `/panel/etiquetas?prenda=${id}`);
  await expect(page.getByText('4 etiquetas')).toBeVisible(); // Desde la prenda ya vienen puestas todas las que hay.
  await page.getByRole('group', { name: 'Talle M de Blusa con etiqueta' }).getByRole('button', { name: 'Una menos' }).click();
  await expect(page.getByText('3 etiquetas')).toBeVisible();

  // Lo que sale en el papel. El navegador avisa que va a imprimir, y ahí se arman las copias.
  const medidas = async () => [...(await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1').matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)].map((x) => [x[1], x[2]].map((v) => Math.round(Number(v) * 25.4 / 72)));
  expect(await medidas()).toEqual([[50, 30], [50, 30], [50, 30]]);
  await page.emulateMedia({ media: 'print' });
  const salen: [string, string][] = [];
  for (const e of await page.locator('.para-imprimir .etiqueta-50').all()) {
    const foto = sharp(await e.screenshot()).ensureAlpha(), { width } = await foto.metadata();
    const { data, info } = await foto.resize({ width: width * 2, kernel: 'nearest' }).raw().toBuffer({ resolveWithObject: true });
    salen.push([await e.locator('.e50-codigo p').innerText(), leerQr({ width: info.width, height: info.height, data })]);
    await expect(e.locator('.e50-precio')).toHaveText(/1\.000/);
  }
  expect(salen).toEqual([[s, s], [s, s], [m, m]]);
  await page.emulateMedia({ media: null });

  // En hojas comunes entran 36. Lo elegido queda para la próxima, porque la impresora es siempre la misma.
  await page.getByRole('radio', { name: 'Hoja A4' }).check();
  await page.getByRole('checkbox', { name: 'Con el precio' }).uncheck();
  const mas = page.getByRole('group', { name: 'Talle S de Blusa con etiqueta' }).getByRole('button', { name: 'Una más' });
  for (let i = 0; i < 34; i++) await mas.click();
  await expect(page.getByText('37 etiquetas, en 2 hojas')).toBeVisible();
  expect(await medidas()).toEqual([[210, 297], [210, 297]]);
  await expect(page.locator('.para-imprimir .e50-precio')).toHaveCount(0);
  await ir(page, '/panel/etiquetas');
  await expect(page.getByRole('radio', { name: 'Hoja A4' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Con el precio' })).not.toBeChecked();
});

test('R31 y R38 · leer la etiqueta suma la prenda; dos veces no, si hay una sola; y si está reservada dice de quién es', async ({ page, tienda }) => {
  const { id } = await prendaNueva(tienda, 'Blusa para leer', { talles: ['S', 'M'] });
  const [s, m] = await codigosDe(tienda, id);
  await ir(page, '/panel/vender');
  await leer(page, m!);
  await expect(dice(page)).toHaveText('Sumamos Blusa para leer, rosa, talle M.');
  await expect(buscador(page)).toHaveValue(''); // Listo para la próxima.
  await leer(page, m!);
  await expect(dice(page)).toHaveText('Ya está en la cuenta: Blusa para leer, rosa, talle M.');
  await expect(page.locator('.vender-resumen')).toContainText('1 prenda');
  // El código del modelo, sin el talle: como queda uno solo para vender, es ese. Y así escribe un lector en inglés con la computadora en español.
  await leer(page, `httpsñ--tienda.test-e-${s!.toLowerCase().replaceAll('-', "'")}`);
  await expect(dice(page)).toHaveText('Sumamos Blusa para leer, rosa, talle S.');
  await expect(page.locator('.vender-resumen')).toContainText('2 prendas');
  await leer(page, 'FR-999-01');
  await expect(dice(page)).toHaveText('FR-999-01 no está para vender.');
  await leer(page, tienda.escenario.movida!.etiquetaReservada); // Pisa lo anterior, que quedó escrito y elegido.
  const hoja = page.getByRole('dialog', { name: 'Quién la tiene reservada' });
  await expect(hoja).toContainText('Milagros Prueba');
  await boton(hoja, 'Elegir otra').click();
  await expect(page.locator('.vender-resumen')).toContainText('2 prendas');
});

test('R31 · el código de un modelo con varios talles pide elegir, y buscar un talle sigue siendo buscar', async ({ page, tienda }) => {
  const { id } = await prendaNueva(tienda, 'Blusa de dos talles', { talles: ['S', 'M'] });
  const modelo = (await codigosDe(tienda, id))[0]!.replace(/-\d+$/, '');
  await ir(page, '/panel/vender');
  await leer(page, modelo);
  await expect(dice(page)).toHaveText('Elegí el talle de Blusa de dos talles.');
  await expect(page.locator('.elegir .renglon')).toHaveCount(1);
  await page.getByRole('button', { name: 'Talle S' }).click();
  await expect(page.locator('.vender-resumen')).toContainText('1 prenda');
  await buscador(page).fill('38');
  await page.keyboard.press('Enter');
  await expect(dice(page)).toHaveText('');
});

test('R31 · el QR leído con la cámara de cualquier teléfono: al equipo lo lleva a venderla y a una clienta a verla', async ({ page, tienda, browser }) => {
  const { id, slug } = await prendaNueva(tienda, 'Blusa del perchero');
  const [codigo] = await codigosDe(tienda, id);
  await ir(page, `/e/${codigo}`);
  await expect(dice(page)).toHaveText('Sumamos Blusa del perchero, rosa, talle M.');
  await expect(page).toHaveURL(/\/panel\/vender$/);
  await page.reload();
  await expect(page.locator('.vender-resumen')).toContainText('1 prenda'); // Recargar no la suma otra vez.
  const ella = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  await ir(ella, `/e/${codigo!.toLowerCase()}`);
  await expect(ella).toHaveURL(`/prendas/${slug}`);
  const conCuenta = await sesion(tienda, 'clienta');
  expect((await conCuenta.get(`/e/${codigo}`)).url()).toContain(`/prendas/${slug}`);
  // Lo que no está publicado no se cuenta: para una clienta es lo mismo que un código que no existe.
  const sinPublicar = await codigosDe(tienda, (await prendaNueva(tienda, 'Blusa guardada', { sinFoto: true })).id);
  for (const c of [sinPublicar[0], 'FR-999-01', 'cualquiera', '%27%20or%201=1']) expect((await ella.request.get(`/e/${c}`)).status(), c).toBe(404);
  await ella.context().close();
});

test('R32 · dos prendas que son el mismo modelo: se unen, la tienda lleva de un color al otro, y se separan', async ({ page, tienda, browser }) => {
  const [negra, verde] = [await prendaNueva(tienda, 'Blusa cruzada', { color: 'Negro' }), await prendaNueva(tienda, 'Blusa cruzada con lazo', { color: 'Verde' })];
  await ir(page, `/panel/prendas/${negra.id}`);
  await boton(page, 'Unir una ya cargada').click();
  const hoja = page.getByRole('dialog', { name: 'Unir una prenda ya cargada' });
  await hoja.getByRole('searchbox').fill('lazo');
  await hoja.getByRole('button', { name: 'Blusa cruzada con lazo' }).click();
  await expect(hoja).toBeHidden();
  const otros = page.getByRole('region', { name: 'Otros colores' });
  await expect(otros.getByRole('link', { name: 'Verde' })).toHaveAttribute('href', `/panel/prendas/${verde.id}`);

  const ella = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  await ir(ella, `/prendas/${negra.slug}`);
  await ella.getByRole('region', { name: 'También en' }).getByRole('link').click();
  await expect(ella).toHaveURL(`/prendas/${verde.slug}`);
  await expect(ella.getByRole('region', { name: 'También en' }).getByRole('link')).toHaveAttribute('href', `/prendas/${negra.slug}`);

  await boton(otros, 'No es el mismo modelo').click();
  await expect(otros.getByRole('listitem')).toHaveCount(0);
  await ir(ella, `/prendas/${negra.slug}`);
  await expect(ella.getByRole('region', { name: 'También en' })).toHaveCount(0);
  await ella.context().close();
});

test('R32 · sumar otro color trae lo que se repite, y queda con el mismo código', async ({ page, tienda }) => {
  const { id } = await prendaNueva(tienda, 'Blusa de gasa', { talles: ['S', 'M'], precio: '25.000', color: 'Marfil' });
  await ir(page, `/panel/prendas/${id}`);
  const codigo = /^FR-\d+/.exec(await debajoDelTitulo(page).innerText())![0];
  await page.getByRole('link', { name: 'Sumar otro color' }).click();
  await expect(page.getByText('Es Blusa de gasa en otro color.')).toBeVisible();
  await expect(campo(page, 'Nombre')).toHaveValue('Blusa de gasa');
  await expect(campo(page, 'Color')).toHaveValue('');
  await campo(page, 'Color').fill('Negro');
  await boton(page, 'Guardar y sumar fotos').click();
  await expect(debajoDelTitulo(page)).toContainText(codigo);
  await expect(page.getByRole('region', { name: 'Otros colores' }).getByRole('link', { name: 'Marfil' })).toBeVisible();
  // En el stock van juntos, uno abajo del otro.
  await ir(page, '/panel/prendas?ver=todas');
  await page.getByRole('searchbox').fill(codigo);
  await expect(page.locator('.stock .renglon')).toHaveCount(2);
});

test('R33 · los viajes: se suman, se corrigen, filtran el stock, y uno sin fecha se puede guardar igual', async ({ page }) => {
  await ir(page, '/panel/viajes');
  const [hoja, sumar] = [page.getByRole('dialog', { name: 'Sumar un viaje' }), boton(page, 'Sumar un viaje')];
  await sumar.click();
  await hoja.getByLabel('Nombre').fill('Viaje de otoño');
  await boton(hoja, 'Guardar').click();
  await expect(page.getByText('Sumamos el viaje «Viaje de otoño».')).toBeVisible();
  await expect(hoja).toBeHidden();
  const suyo = page.getByRole('listitem').filter({ hasText: 'Viaje de otoño' });
  await expect(suyo).toContainText('Todavía no tiene prendas.');
  // La hoja se abre limpia, sin lo que se escribió antes.
  await sumar.click();
  await expect(hoja.getByLabel('Nombre')).toHaveValue('');
  await boton(hoja, 'Volver').click();
  // Todavía no tiene prendas: se puede borrar.
  page.once('dialog', (d) => void d.accept());
  await boton(suyo, 'Corregir Viaje de otoño').click();
  await boton(page.getByRole('dialog', { name: 'Corregir el viaje' }), 'Borrar este viaje').click();
  await expect(suyo).toHaveCount(0);

  const sinFecha = page.getByRole('listitem').filter({ hasText: 'Primer viaje' });
  await expect(sinFecha).toContainText('Sin fecha');
  await expect(sinFecha).toContainText('1 prenda · sin unidades cargadas');
  await expect(page.getByRole('navigation', { name: 'Partes del panel' }).locator('[aria-current]')).toHaveText('Stock'); // El menú dice siempre dónde se está.
  await boton(sinFecha, 'Corregir Primer viaje').click();
  const corregir = page.getByRole('dialog', { name: 'Corregir el viaje' });
  await corregir.getByLabel('Nombre').fill('Primer viaje a Buenos Aires');
  await boton(corregir, 'Guardar').click();
  const corregido = page.getByRole('listitem').filter({ hasText: 'Primer viaje a Buenos Aires' });
  await expect(corregido).toContainText('Sin fecha');
  await corregido.getByRole('link', { name: 'Ver las prendas' }).click();
  await expect(page.locator('.stock .renglon')).toHaveCount(1);
  await expect(page.getByLabel('Viaje de compra')).toHaveValue(/.{36}/);
});

test('RNF8 · lo que tarda en guardarse se ve en la hoja o en la barra donde se tocó', async ({ page, tienda }) => {
  const arriba = page.locator('.en-camino');
  await ir(page, '/panel/viajes');
  await boton(page, 'Sumar un viaje').click();
  const hoja = page.getByRole('dialog', { name: 'Sumar un viaje' }), titulo = hoja.locator('.hoja-cabeza');
  await hoja.getByLabel('Nombre').fill('Viaje con poca señal');
  expect(await dibujado(titulo)).toBe(0);
  let llegan = await demorar(page);
  await boton(hoja, 'Guardar').click();
  await expect.poll(() => dibujado(titulo)).toBeGreaterThan(0.2);
  await expect(arriba).toBeHidden();
  llegan();
  await expect(hoja).toBeHidden();
  await expect(page.getByText('Sumamos el viaje «Viaje con poca señal».')).toBeVisible();

  const { id } = await prendaNueva(tienda, 'Blusa con poca señal');
  await ir(page, `/panel/prendas/${id}`);
  const barra = page.locator('.panel-guardar');
  await page.getByRole('textbox', { name: 'Precio' }).fill('2.000');
  llegan = await demorar(page);
  await boton(barra, 'Guardar los cambios').click();
  await expect.poll(() => dibujado(barra)).toBeGreaterThan(0.2);
  await expect(arriba).toBeHidden();
  llegan();
  await expect(barra).toContainText('Guardamos los cambios.');
  expect(await dibujado(barra)).toBe(0);
});

test('R34 · ponerles precio desde el costo: se ve cómo queda cada una, lo escrito a mano no se pisa y no toca las que ya tienen', async ({ page }) => {
  await ir(page, '/panel/precios');
  const [una, otra] = [page.getByLabel('Precio de Remera con costo y sin precio, Blanco'), page.getByLabel(/^Precio de Remera con costo y sin precio, de las que/)];
  await expect(una).toHaveValue('36.700');
  await expect(otra).toHaveValue('14.421');
  await page.getByRole('radio', { name: 'A $\u00A0500' }).check();
  await expect(una).toHaveValue('37.000');
  await otra.fill('15.870');
  await page.getByLabel('Multiplicar el costo por').fill('2,2');
  await expect(una).toHaveValue('40.500');
  await expect(otra).toHaveValue('15.870');
  await page.getByLabel('Multiplicar el costo por').fill('veinte');
  await expect(page.getByText('Poné un número entre 1 y 20.')).toBeVisible();
  await page.getByLabel('Multiplicar el costo por').fill('2,2');
  await expect(page.getByRole('region', { name: 'Falta el costo' })).toContainText('Remera sin costo ni precio');
  await boton(page, 'Ponerles precio a 2').click();
  await expect(page.getByText('Les pusimos precio a 2 prendas.')).toBeVisible();
  await expect(una).toHaveCount(0);
  await ir(page, '/panel/prendas?ver=todas');
  await page.getByRole('searchbox').fill('con costo');
  await expect(page.locator('.stock-precio')).toHaveText([/15\.870/, /40\.500/]);
});

test('R35, R39 y R41 · una prenda de la que no se sabe casi nada: se la reconoce por su foto, se completa y conserva su código', async ({ page, tienda, browser }) => {
  const { sinDatos } = tienda.escenario.movida!;
  await ir(page, '/panel');
  await page.getByRole('link', { name: /prendas sin publicar/ }).click();
  await expect(page.getByRole('heading', { name: 'Por completar' })).toBeInViewport();
  await page.getByLabel('Qué les falta').selectOption('nombre');
  const suya = page.locator('.completar .renglon');
  await expect(suya).toHaveCount(1);
  await expect(suya).toContainText('Le falta una foto, el nombre, el color, el precio y al menos un talle');
  const referencia = (await suya.locator('img').getAttribute('src'))!;
  await suya.getByRole('link').click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('[NOMBRE]');
  const codigo = /^FR-\d+/.exec(await debajoDelTitulo(page).innerText())![0];
  await expect(page.getByText('Foto de referencia')).toBeVisible();
  await expect(campo(page, 'Nombre')).toHaveValue(''); // Los corchetes no hay que borrarlos.
  await boton(page, 'Publicar').click();
  await expect(page.getByText('Para publicarla falta una foto, el nombre, el color y al menos un talle.')).toBeVisible(); // Con la tienda en modo de prueba, el precio puede faltar.
  await campo(page, 'Nombre').fill('Remera de algodón');
  await campo(page, 'Color').fill('Crudo');
  await boton(page, 'Sumar un talle').click();
  await campo(page, 'Talle').fill('M');
  await boton(page, 'Guardar').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Remera de algodón');
  await expect(debajoDelTitulo(page)).toContainText(codigo);
  expect(new URL(page.url()).pathname).toBe(`/panel/prendas/${sinDatos}`);

  // Al volver sigue el mismo filtro, para completar la que viene. Ya no queda ninguna sin nombre: se ven todas.
  await page.getByRole('link', { name: 'Volver al stock' }).click();
  await expect(page).toHaveURL(/ver=resumen&falta=nombre#por-completar$/);
  await expect(page.getByLabel('Qué les falta')).toHaveValue('');
  await expect(page.locator('.completar .renglon').filter({ hasText: codigo })).toContainText('Le falta una foto y el precio');

  // La foto de referencia no sale en ningún lado de la tienda.
  const ella = await browser.newContext({ baseURL: tienda.url });
  const clave = /[0-9a-f]{32}/.exec(referencia)![0];
  for (const ruta of ['/', '/prendas', '/prendas/remera-de-algodon-crudo', '/prendas/remera-de-algodon', `/e/${codigo}`]) expect(await (await ella.request.get(ruta)).text(), ruta).not.toContain(clave);
  await ella.close();
});

test('R37 · en la computadora la cuenta va al lado, y el lector anda aunque lo último haya sido tocar un botón', async ({ page, tienda }) => {
  const [a, b] = [await prendaNueva(tienda, 'Blusa de mostrador', { precio: '30.000' }), await prendaNueva(tienda, 'Cinto de mostrador', { precio: '12.000' })];
  await page.setViewportSize({ width: 1280, height: 800 });
  await ir(page, '/panel/vender');
  const cuenta = page.getByRole('complementary', { name: 'La cuenta' });
  await expect(cuenta).toContainText('Tocá el talle de lo que se lleva');
  await leer(page, (await codigosDe(tienda, a.id))[0]!);
  await expect(cuenta).toContainText('Blusa de mostrador');
  await cuenta.getByRole('radio', { name: 'Efectivo', exact: true }).check();
  // El foco quedó en el medio de pago. El lector escribe igual en el buscador, y su Enter no registra la venta.
  await page.keyboard.type((await codigosDe(tienda, b.id))[0]!);
  await page.keyboard.press('Enter');
  await expect(cuenta).toContainText('Cinto de mostrador');
  await expect(page).toHaveURL(/\/panel\/vender/);
  await cuenta.getByRole('button', { name: 'Registrar la venta' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Venta');
  await expect(page.getByText(/42\.000/).first()).toBeVisible();
  // El stock, en columnas: cada dato bajo su título.
  await ir(page, '/panel/prendas?ver=vendidas');
  await expect(page.locator('.stock-columnas')).toBeVisible();
  const [titulo, precio] = [await page.locator('.stock-columnas > :last-child').boundingBox(), await page.locator('.stock-precio').first().boundingBox()];
  expect(Math.abs(titulo!.x + titulo!.width - precio!.x - precio!.width)).toBeLessThanOrEqual(1);
});
