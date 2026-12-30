// La compra entera, como la hace una clienta desde el celular.
import type { Page } from '@playwright/test';
import { cobrar, completar, confirmar, DATOS, enElPedido, equipo, expect, ir, lecturas, otra, perderLaRespuesta, prendaNueva, sumar, test, type Tienda } from './tienda.ts';

const cuantos = async (t: Tienda, nombre: string) => (await (await (await equipo(t)).get(`/panel/pedidos?buscar=${encodeURIComponent(nombre)}`)).text()).match(/href="\/panel\/pedidos\/[0-9a-f-]{36}"/g)?.length ?? 0;
const conRetiro = async (p: Page) => { await p.getByText('Retiro en el showroom').click(); await p.getByText('Transferencia', { exact: true }).click(); };

test('de la portada al pedido, con envío, y la prenda queda reservada para las demás', async ({ page, tienda, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de la compra', { precio: '12.500' });
  await ir(page, '/');
  await page.getByRole('main').getByRole('link', { name: 'Ver la selección' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('La selección');
  await page.getByRole('link', { name: prenda.nombre }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(prenda.nombre);
  await page.getByRole('button', { name: 'Sumar a la bolsa' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Continuar con la compra' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tu compra');
  await expect(page.getByText('$ 12.500').first()).toBeVisible();
  await completar(page, otra());
  await page.getByText('Envío a coordinar').click();
  await page.getByLabel('Calle y número').fill('Calle de prueba 123');
  await page.getByLabel('Localidad').fill('Localidad de prueba');
  await page.getByLabel('Provincia').selectOption('Tucumán');
  await confirmar(page);
  await enElPedido(page);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Gracias, Carla. Tu prenda está reservada hasta');
  await expect(page.getByText('Transferí $ 12.500')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mandar el comprobante' })).toHaveAttribute('href', /^https:\/\/wa\.me\/5493865687508\?text=/);

  const otraClienta = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  await ir(otraClienta, `/prendas/${prenda.slug}`);
  await expect(otraClienta.getByText('Esta prenda está reservada.')).toBeVisible();
  await expect(otraClienta.getByRole('button', { name: 'Sumar a la bolsa' })).toHaveCount(0);
  await otraClienta.context().close();
});

test('los errores se ven al lado de cada campo, el foco va al primero y lo escrito sigue ahí', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de los errores');
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  await page.getByRole('textbox', { name: 'Mail' }).fill('carla sin arroba');
  await confirmar(page);
  await expect(page.getByLabel('Nombre y apellido')).toBeFocused();
  await expect(page.getByLabel('Nombre y apellido')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('textbox', { name: 'Mail' })).toHaveValue('carla sin arroba');
  await expect(page.getByText('Elegí cómo la querés recibir.')).toBeVisible();
  const antes = await page.locator('.error').count();
  await completar(page, otra());
  await conRetiro(page);
  expect(antes).toBeGreaterThan(3);
  await expect(page.locator('.error')).toHaveCount(0);
  await confirmar(page);
  await enElPedido(page);
});

test('tocar "Confirmar" varias veces seguidas crea un solo pedido', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa apurada', { unidades: 5 });
  await page.route(/\/compra(\.data)?$/, async (r) => { if (r.request().method() === 'POST') await new Promise((s) => setTimeout(s, 400)); await r.continue(); });
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  await completar(page, { ...otra(), nombre: 'Clienta Apurada' });
  await conRetiro(page);
  const boton = page.getByRole('button', { name: /^Confirm/ });
  await boton.click();
  for (let i = 0; i < 3; i++) await boton.click({ force: true, timeout: 300 }).catch(() => undefined);
  await enElPedido(page);
  expect(await cuantos(tienda, 'Clienta Apurada')).toBe(1);
});

test('sin conexión a mitad de la compra: avisa, no pierde lo escrito y después se confirma una sola vez', async ({ page, tienda, context }) => {
  const prenda = await prendaNueva(tienda, 'Blusa sin señal', { unidades: 5 });
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  const d = { ...otra(), nombre: 'Clienta Sin Señal' };
  await completar(page, d);
  await conRetiro(page);
  await context.setOffline(true);
  await confirmar(page);
  await expect(page.getByText('No pudimos guardar el pedido. Revisá tu conexión')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Mail' })).toHaveValue(d.mail);
  await context.setOffline(false);
  await confirmar(page);
  await enElPedido(page);
  expect(await cuantos(tienda, 'Clienta Sin Señal')).toBe(1);
});

test('si se corta la conexión con el pedido a la vista, los datos para pagar siguen ahí y al volver se actualiza solo', async ({ page, tienda, context }) => {
  const prenda = await prendaNueva(tienda, 'Blusa del banco');
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  await completar(page, { ...otra(), nombre: 'Clienta del Banco' });
  await conRetiro(page);
  await confirmar(page);
  const comprobante = page.getByRole('link', { name: 'Mandar el comprobante' });
  await expect(comprobante).toBeVisible();
  await context.setOffline(true);
  await expect(async () => {
    await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); }); // Vuelve de la app del banco y todavía no hay señal.
    await expect(page.getByText('· Sin conexión')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 10_000 });
  await expect(comprobante).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Gracias, Clienta.');

  const panel = await equipo(tienda);
  const id = /href="\/panel\/pedidos\/([0-9a-f-]{36})"/.exec(await (await panel.get('/panel/pedidos?buscar=Clienta%20del%20Banco')).text())![1];
  await cobrar(tienda, id!);
  await context.setOffline(false);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Recibimos tu pago.', { timeout: 15_000 });
  await expect(page.getByText('Sin conexión')).toHaveCount(0);
});

const YA_ESTABA = 'Este pedido se guardó la primera vez que confirmaste.';
/** Confirma, la tienda guarda el pedido y a la clienta no le llega nada. */
async function seCortaAlConfirmar(p: Page) {
  const perdidas = await perderLaRespuesta(p, '/compra');
  await confirmar(p);
  await expect(p.getByText('No pudimos guardar el pedido.')).toBeVisible();
  expect(perdidas()).toBe(1);
}
for (const [que, corrige, loVio] of [['reintentar abre el mismo pedido', false, false], ['lo ve en otra pestaña y después reintenta en la primera, es el mismo pedido', false, true], ['y en el medio corrigió un dato, abre el mismo pedido y lo dice', true, false]] as const) test(`si la respuesta se pierde después de guardar, ${que}`, async ({ page, tienda }) => {
  const nombre = corrige ? 'Clienta Corrige' : loVio ? 'Clienta de Dos Pestañas' : 'Clienta Perdida';
  const prenda = await prendaNueva(tienda, 'Blusa de respuesta perdida', { unidades: 5 });
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  await completar(page, { ...otra(), nombre });
  await conRetiro(page);
  await seCortaAlConfirmar(page);
  if (loVio) { const pestaña = await page.context().newPage(); await ir(pestaña, '/compra'); await enElPedido(pestaña); await pestaña.close(); }
  if (corrige) await page.getByRole('textbox', { name: 'Mail' }).fill(otra().mail);
  await confirmar(page);
  await enElPedido(page);
  await expect(page.getByText(YA_ESTABA)).toHaveCount(corrige ? 1 : 0);
  expect(await cuantos(tienda, nombre)).toBe(1);
});

test('si se corta justo al confirmar y recarga, aparece su pedido en lugar de decirle que la prenda ya no está', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa única del corte');
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  await completar(page, { ...otra(), nombre: 'Clienta que Recarga' });
  await conRetiro(page);
  await seCortaAlConfirmar(page);
  await page.reload();
  await enElPedido(page);
  await expect(page.getByText(YA_ESTABA)).toBeVisible();
  await expect(page.getByText('Lo que sumaste después')).toHaveCount(0);
  await ir(page, '/bolsa');
  await expect(page.getByText('Todavía no sumaste prendas.')).toBeVisible();
  expect(await cuantos(tienda, 'Clienta que Recarga')).toBe(1);
});

test('si se corta al confirmar y suma otra prenda, ve su pedido y la otra sigue en la bolsa para una compra nueva', async ({ page, tienda }) => {
  const [una, dos] = [await prendaNueva(tienda, 'Blusa ya pedida'), await prendaNueva(tienda, 'Blusa de la segunda compra')];
  const d = { ...otra(), nombre: 'Clienta que Sigue' };
  await sumar(page, una.slug);
  await ir(page, '/compra');
  await completar(page, d);
  await conRetiro(page);
  await seCortaAlConfirmar(page);
  await sumar(page, dos.slug);
  await page.getByRole('dialog').getByRole('link', { name: 'Ver la bolsa' }).click();
  await enElPedido(page);
  await expect(page.getByRole('link', { name: 'Bolsa, 1 prenda' })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(una.nombre);
  await expect(page.getByText('Lo que sumaste después sigue en tu bolsa.')).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'tu bolsa' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tu bolsa');
  await expect(page.getByRole('main')).toContainText(dos.nombre);
  await expect(page.getByRole('main')).not.toContainText(una.nombre);
  await page.getByRole('main').getByRole('link', { name: 'Continuar con la compra' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tu compra');
  await completar(page, d);
  await conRetiro(page);
  await confirmar(page);
  await enElPedido(page);
  await expect(page.getByText(YA_ESTABA)).toHaveCount(0);
  await expect(page.getByRole('main')).toContainText(dos.nombre);
  expect(await cuantos(tienda, 'Clienta que Sigue')).toBe(2);
});

test('si otra clienta se la lleva antes, avisa cuál es y no se pierden los datos', async ({ page, tienda, browser }) => {
  const [unica, segunda] = [await prendaNueva(tienda, 'Blusa disputada'), await prendaNueva(tienda, 'Blusa tranquila')];
  await sumar(page, unica.slug);
  await sumar(page, segunda.slug);
  await ir(page, '/compra');
  const d = otra();
  await completar(page, d);
  await conRetiro(page);

  const rival = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  await sumar(rival, unica.slug);
  await ir(rival, '/compra');
  await completar(rival, otra());
  await conRetiro(rival);
  await confirmar(rival);
  await enElPedido(rival);
  await rival.context().close();

  await confirmar(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Blusa disputada' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Mail' })).toHaveValue(d.mail);
  await expect(page.locator('.resumen-linea')).toHaveCount(1);
  await confirmar(page);
  await enElPedido(page);
  await expect(page.getByText('Blusa tranquila')).toBeVisible();
});

test('si era la única prenda y la reservó otra, lo explica ahí mismo', async ({ page, tienda, browser }) => {
  const unica = await prendaNueva(tienda, 'Blusa única disputada');
  await sumar(page, unica.slug);
  await ir(page, '/compra');
  await completar(page, otra());
  await conRetiro(page);
  const rival = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  await sumar(rival, unica.slug);
  await ir(rival, '/compra');
  await completar(rival, otra());
  await conRetiro(rival);
  await confirmar(rival);
  await enElPedido(rival);
  await rival.context().close();
  await confirmar(page);
  await expect(page.getByText('Blusa única disputada se acaba de reservar.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Ver la selección' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Bolsa' })).toHaveAccessibleName('Bolsa');
});

test('la bolsa: hay que elegir talle, sacar una prenda y arrepentirse', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de dos talles', { talles: ['S', 'M'] });
  await ir(page, `/prendas/${prenda.slug}`);
  await page.getByRole('button', { name: 'Sumar a la bolsa' }).click();
  await expect(page.getByText('Elegí el talle.')).toBeVisible();
  await page.getByText('M', { exact: true }).click();
  await page.getByRole('button', { name: 'Sumar a la bolsa' }).click();
  // Con una prenda la hoja lleva a la compra; con dos, a la bolsa, para verlas juntas.
  await expect(page.getByRole('dialog')).toContainText('Talle M');
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Continuar con la compra' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Seguir mirando' }).click();
  await page.getByText('S', { exact: true }).click();
  await page.getByRole('button', { name: 'Sumar a la bolsa' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Ver la bolsa' }).click();
  const linea = (talle: string) => page.locator('.linea').filter({ hasText: `Talle ${talle}` });
  await expect(linea('M')).toBeVisible();
  await linea('S').getByRole('button', { name: /^Quitar/ }).click();
  await expect(linea('S')).toHaveCount(0);
  await linea('M').getByRole('button', { name: /^Quitar/ }).click();
  await expect(page.getByText('Tu bolsa quedó vacía.')).toBeVisible();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(linea('M')).toBeVisible();
  await page.getByRole('link', { name: 'Continuar con la compra' }).click();
  await expect(page.locator('.resumen-linea')).toContainText('Talle M');
});

test('si se corta justo después de sumar o de quitar, la página sigue ahí y la bolsa se pone al día sola', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa a media señal');
  const [bolsa, linea] = [page.getByRole('banner').getByRole('link', { name: /^Bolsa/ }), page.locator('.linea')];
  const lee = await lecturas(page);
  lee.cortar();
  await sumar(page, prenda.slug);
  await page.getByRole('button', { name: 'Seguir mirando' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(prenda.nombre);
  await expect(bolsa).toHaveAccessibleName('Bolsa');
  lee.volver();
  await expect(bolsa).toHaveAccessibleName('Bolsa, 1 prenda', { timeout: 15_000 });

  // El número se redibuja cuando cambia. Si el toque cayera ahí, justo en ese instante se perdería.
  expect(await bolsa.evaluate((a) => { const c = a.getBoundingClientRect(); return document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2) === a; })).toBe(true);
  await bolsa.click();
  await expect(linea).toHaveCount(1);
  lee.cortar();
  await linea.getByRole('button', { name: /^Quitar/ }).click();
  await expect(page.getByText(`Sacaste ${prenda.nombre}.`)).toBeVisible();
  await expect(linea).toHaveCount(0);
  lee.volver();
  await expect(bolsa).toHaveAccessibleName('Bolsa', { timeout: 15_000 });
  await expect(page.getByText('Tu bolsa quedó vacía.')).toBeVisible();
});

test('sumar a la bolsa manda lo suyo y no baja nada más. Sin señal avisa, y la página sigue ahí', async ({ page, tienda, context }) => {
  const prenda = await prendaNueva(tienda, 'Blusa liviana de sumar');
  await ir(page, `/prendas/${prenda.slug}`);
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Sumar a la bolsa' }).click();
  await expect(page.getByText('No pudimos guardar el cambio. Revisá tu conexión y probá de nuevo.')).toBeInViewport();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(prenda.nombre);
  await context.setOffline(false);

  const pedidos: string[] = [];
  page.on('request', (r) => pedidos.push(`${r.method()} ${new URL(r.url()).pathname}`));
  await page.getByRole('button', { name: 'Sumar a la bolsa' }).click();
  await expect(page.getByRole('dialog', { name: 'Sumada a la bolsa' })).toBeVisible();
  await expect(page.locator('.enc-bolsa').first()).toHaveAttribute('aria-label', 'Bolsa, 1 prenda');
  expect(pedidos.filter((p) => !p.includes('/fotos/'))).toEqual([`POST /prendas/${prenda.slug}.data`, `GET /prendas/${prenda.slug}.data`]);
});

test('si una página no carga, el menú sigue en su lugar y se puede probar de nuevo', async ({ page }) => {
  await ir(page, '/');
  const lee = await lecturas(page);
  lee.cortar();
  await page.getByRole('main').getByRole('link', { name: 'Ver la selección' }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No pudimos cargar la página');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Bolsa' })).toBeVisible();
  lee.volver();
  await page.getByRole('button', { name: 'Probar de nuevo' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'Short de lino con pinzas' })).toBeVisible();
  await expect(page).toHaveURL(/\/prendas$/);
});

test('el pago en efectivo aparece solo si retira, y ahí no pide dirección', async ({ page, tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de retiro');
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  await page.getByText('Envío a coordinar').click();
  await expect(page.getByLabel('Calle y número')).toBeVisible();
  await expect(page.getByText('Efectivo en el showroom')).toHaveCount(0);
  await page.getByText('Retiro en el showroom').click();
  await expect(page.getByLabel('Calle y número')).toBeHidden();
  await page.getByText('Efectivo en el showroom').click();
  await completar(page, otra());
  await confirmar(page);
  await expect(page.getByRole('link', { name: 'Coordinar por WhatsApp' })).toBeVisible();
});

test('al volver de una prenda, la selección queda en el mismo lugar', async ({ page }) => {
  await ir(page, '/prendas');
  const ultima = page.getByRole('main').getByRole('link', { name: 'Short de lino con pinzas' });
  await ultima.scrollIntoViewIfNeeded();
  const antes = await page.evaluate(() => scrollY);
  expect(antes).toBeGreaterThan(300);
  await ultima.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Short de lino con pinzas');
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.goBack();
  await expect(ultima).toBeInViewport();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(antes - 40);
});

test('arrepentimiento: da un código en el momento, sin cuenta, y sigue a la vista aunque después se corte', async ({ page }) => {
  await ir(page, '/arrepentimiento');
  (await lecturas(page)).cortar();
  await completar(page, DATOS);
  await page.getByRole('button', { name: 'Pedir la devolución' }).click();
  await expect(page.getByText(/A-[0-9A-F]{10}/).first()).toBeVisible();
});

test.describe('sin el programa de la página', () => {
  test.use({ javaScriptEnabled: false });
  test('la compra también funciona si el JavaScript no llega a cargar', async ({ page, tienda }) => {
    const prenda = await prendaNueva(tienda, 'Blusa sin programa');
    await page.goto(`/prendas/${prenda.slug}`);
    await page.getByRole('button', { name: 'Sumar a la bolsa' }).click();
    await page.getByRole('link', { name: 'Continuar con la compra' }).click();
    await confirmar(page);
    await expect(page.locator('.error').first()).toBeVisible();
    await completar(page, otra());
    await conRetiro(page);
    await confirmar(page);
    await enElPedido(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Gracias, Carla.');
  });
});

