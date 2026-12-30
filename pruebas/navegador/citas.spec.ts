// Las citas de punta a punta: la clienta elige en la web y el equipo las ve, las mueve y pone los horarios en el panel.
// Los horarios y las personas son inventados. R24 (pedir), R25 (los horarios los pone el equipo), R26 (el equipo las maneja).
import type { Browser, Page } from '@playwright/test';
import { diaDe, etiquetaDe, momento } from '../../app/dominio/cita.ts';
import { cualDia, hoy, sumarDias } from '../../app/dominio/plazo.ts';
import { comoEquipo, equipo, expect, ir, perderLaRespuesta, prendaNueva, test, type Tienda } from './tienda.ts';

const HOY = hoy(Date.now());
/** Todos los días, de 8 a 22 y de a una hora: así no importa qué día ni a qué hora corre la prueba. */
const TODOS = { minutos: '60', lugares: '1', antesHoras: '0', dias: '30', horarios: [{ llave: 'a', dias: ['1', '2', '3', '4', '5', '6', '7'], desde: '08:00', hasta: '22:00' }], especiales: [] as object[] };
async function abrirAgenda(t: Tienda, cambios: Partial<Record<keyof typeof TODOS, unknown>> = {}) {
  const r = await equipo(t);
  const version = /"version","([^"]+)"/.exec(await (await r.get('/panel/citas/horarios.data')).text())![1]!;
  expect((await r.post('/panel/citas/horarios', { data: { version, ...TODOS, ...cambios }, maxRedirects: 0 })).status()).toBe(302);
}
test.beforeEach(async ({ tienda }) => { await abrirAgenda(tienda); });

/** Cada prueba usa su día, para no encontrarse con las citas de otra. */
let usados = 1;
const unDia = () => sumarDias(HOY, ++usados);
const etiqueta = (dia: string) => { const { semana, numero, mes } = etiquetaDe(dia); return `${semana} ${numero} ${mes}`; };
const hora = (p: Page, h: string) => p.getByRole('radio', { name: h, exact: true });
const confirmar = (p: Page) => p.getByRole('button', { name: 'Confirmar la cita' }).click();
let quien = 0;
const telefono = () => `3815${String(process.pid % 100).padStart(2, '0')}${String(2000 + ++quien)}`;
async function completar(p: Page, nombre: string, tel = telefono()) { await p.getByLabel('Nombre').fill(nombre); await p.getByLabel('WhatsApp').fill(tel); return tel; }
/** La cita confirmada se ve en su página. */
async function enLaCita(p: Page, nombre: string) {
  await expect(p.getByRole('heading', { level: 1, name: new RegExp(`^Te esperamos, ${nombre}`) })).toBeVisible();
  return new URL(p.url()).pathname;
}
async function pedir(p: Page, dia: string, h: string, nombre: string) {
  await ir(p, `/cita?dia=${dia}`);
  await hora(p, h).check();
  await completar(p, `${nombre} Prueba`);
  await confirmar(p);
  return enLaCita(p, nombre);
}
const aparte = async (b: Browser, t: Tienda): Promise<Page> => (await b.newContext({ baseURL: t.url })).newPage();
async function delEquipo(b: Browser, t: Tienda): Promise<Page> { const c = await b.newContext({ baseURL: t.url }); await comoEquipo(c, t); return c.newPage(); }

test('R24 · la clienta elige el día y la hora desde la portada, y el equipo la ve en el panel', async ({ page, tienda, browser }) => {
  const dia = unDia();
  await ir(page, '/');
  await page.locator('.colgante').getByRole('link', { name: 'Pedir una cita' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Una cita con nosotras' })).toBeVisible();
  await page.getByRole('link', { name: etiqueta(dia) }).click();
  await expect(page.getByRole('link', { name: etiqueta(dia) })).toHaveAttribute('aria-current', 'date');
  await expect(page.getByRole('heading', { level: 2, name: cualDia(dia, HOY) })).toBeVisible();

  // Lo que falta se dice al lado, y el foco va a lo primero.
  await confirmar(page);
  await expect(page.getByText('Elegí una hora.', { exact: true })).toBeVisible();
  await expect(page.getByText('Escribí tu nombre.')).toBeVisible();
  await expect(hora(page, '8:00')).toBeFocused();
  await hora(page, '10:00').check();
  await expect(page.getByText('Elegí una hora.', { exact: true })).toHaveCount(0);
  await expect(page.locator('.compra-resumen')).toContainText(`${cualDia(dia, HOY)}, a las 10:00`);
  const tel = await completar(page, 'Carla Prueba');
  await page.getByLabel('¿Qué estás buscando?').fill('Un vestido para una cena.');
  await confirmar(page);
  const suya = await enLaCita(page, 'Carla');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(new RegExp(`${etiquetaDe(dia).numero}.*a las 10:00`));
  await expect(page.locator('meta[name="robots"]').last()).toHaveAttribute('content', /noindex/);

  // La suma a su calendario con la hora justa.
  const c = await page.request.get((await page.getByRole('link', { name: 'Sumar al calendario' }).getAttribute('href'))!);
  expect(c.headers()['content-type']).toContain('text/calendar');
  expect(await c.text()).toContain(`DTSTART:${momento(dia, '10:00')!.replace(/[-:]|\.\d{3}/g, '')}`);

  // El equipo la ve ese día, con lo que busca y un recordatorio listo para mandar.
  const panel = await delEquipo(browser, tienda);
  await ir(panel, '/panel/citas');
  const suDia = panel.getByRole('region', { name: cualDia(dia, HOY) });
  await expect(suDia.getByRole('listitem')).toContainText(['10:00']);
  await suDia.getByRole('link', { name: 'Carla Prueba' }).click();
  await expect(panel.getByRole('heading', { level: 1, name: 'Carla Prueba' })).toBeVisible();
  await expect(panel.getByText('«Un vestido para una cena.»')).toBeVisible();
  const recordatorio = decodeURIComponent((await panel.getByRole('link', { name: 'Recordársela' }).getAttribute('href'))!);
  expect(recordatorio).toContain(`549${tel}`);
  expect(recordatorio).toContain('Hola, Carla. Te esperamos el');
  expect(recordatorio).toContain('a las 10:00 en el showroom');

  // Con ese teléfono entran dos citas y no más, para que nadie tome la agenda entera.
  await ir(page, `/cita?dia=${dia}`);
  await expect(hora(page, '10:00')).toHaveCount(0);
  await hora(page, '11:00').check(); await completar(page, 'Carla Prueba', tel); await confirmar(page); await enLaCita(page, 'Carla');
  await ir(page, `/cita?dia=${dia}`);
  await hora(page, '12:00').check(); await completar(page, 'Carla Prueba', tel); await confirmar(page);
  await expect(page.getByText('Con ese teléfono ya hay otras citas pedidas. Escribinos y coordinamos esta.')).toBeVisible();
  expect(suya).toMatch(/^\/cita\/[\w-]{20,}$/);
  await panel.context().close();
});

test('R24 · si dos eligen la misma hora, la tiene la primera; la otra elige de nuevo sin perder lo escrito', async ({ page, tienda, browser }) => {
  const dia = unDia();
  const segunda = await aparte(browser, tienda);
  for (const [p, nombre] of [[page, 'Ana Prueba'], [segunda, 'Berta Prueba']] as const) { await ir(p, `/cita?dia=${dia}`); await hora(p, '11:00').check(); await completar(p, nombre); }
  await confirmar(page);
  await enLaCita(page, 'Ana');
  await confirmar(segunda);
  await expect(segunda.getByText('Esa hora se acaba de ocupar. Elegí otra.')).toBeVisible();
  await expect(hora(segunda, '11:00')).toHaveCount(0);
  await expect(segunda.getByLabel('Nombre')).toHaveValue('Berta Prueba');
  await expect(segunda.locator('.compra-resumen')).toContainText('Elegí una hora y te la guardamos.');
  await hora(segunda, '12:00').check();
  await expect(segunda.getByText('Esa hora se acaba de ocupar.')).toHaveCount(0);
  await confirmar(segunda);
  await enLaCita(segunda, 'Berta');
  await segunda.context().close();
});

test('R24 · la clienta la cancela desde su enlace y la hora vuelve a quedar libre', async ({ page, tienda, browser }) => {
  const dia = unDia();
  const suya = await pedir(page, dia, '9:00', 'Delia');
  await ir(page, suya);
  await page.getByRole('button', { name: 'Cancelar la cita' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Conservarla' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancelar la cita' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelarla' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Cancelaste la cita/ })).toBeVisible();
  expect((await page.request.get(`${suya}/calendario.ics`)).status()).toBe(404);
  await ir(page, `/cita?dia=${dia}`);
  await expect(hora(page, '9:00')).toHaveCount(1);

  const panel = await delEquipo(browser, tienda);
  await ir(panel, '/panel/citas?ver=canceladas');
  await expect(panel.getByRole('listitem').filter({ hasText: 'Delia Prueba' })).toContainText('La canceló la clienta');
  await panel.getByRole('link', { name: 'Delia Prueba' }).click();
  await expect(panel.getByText('La canceló desde su enlace')).toBeVisible();
  expect(decodeURIComponent((await panel.getByRole('link', { name: 'Escribirle' }).getAttribute('href'))!)).toContain('Hola, Delia. Vimos que cancelaste la cita del');
  await panel.context().close();
});

test('R26 · el equipo carga una cita, avisa si se encima, la pasa de día y la cancela', async ({ page, tienda, context }) => {
  await comoEquipo(context, tienda);
  const [dia, otroDia] = [unDia(), unDia()];
  await ir(page, `/panel/citas/nueva?dia=${dia}`);
  await hora(page, '15:00').check();
  await page.getByLabel('Nombre').fill('Elsa Prueba');
  await page.getByLabel('Teléfono').fill('381 555 0123');
  await page.getByRole('button', { name: 'Cargarla' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Elsa Prueba' })).toBeVisible();
  await expect(page.getByText('Guardamos los cambios.')).toBeVisible();
  const laDeElsa = page.url().replace(/\?.*/, '');
  // La tienda ya no ofrece esa hora.
  await ir(page, `/cita?dia=${dia}`);
  await expect(hora(page, '15:00')).toHaveCount(0);

  // A mano se puede poner cualquier hora, pero si ya hay alguien lo dice antes.
  await ir(page, `/panel/citas/nueva?dia=${dia}`);
  await page.getByRole('button', { name: 'Otra fecha u hora' }).click();
  await page.getByLabel('Día', { exact: true }).fill(dia); await page.getByLabel('Hora', { exact: true }).fill('15:30');
  await page.getByLabel('Nombre').fill('Fanny Prueba');
  await page.getByRole('button', { name: 'Cargarla' }).click();
  await expect(page.getByText('A esa hora ya está Elsa Prueba (15:00).')).toBeVisible();
  await page.getByRole('button', { name: 'Guardarla igual' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fanny Prueba' })).toBeVisible();

  // Pasarla de día libera la hora que tenía, y el mensaje para la clienta queda listo.
  await ir(page, `${laDeElsa}?dia=${otroDia}`);
  await page.getByRole('button', { name: 'Pasarla a otro día u hora' }).click();
  await page.getByRole('link', { name: etiqueta(otroDia) }).click();
  await hora(page, '18:00').check();
  await page.getByRole('button', { name: 'Guardar los cambios' }).click();
  await expect(page.getByText(/^Quedó para .* a las 18:00\. La tienda no le avisa/)).toBeVisible();
  const aviso = decodeURIComponent((await page.getByRole('link', { name: 'Avisarle' }).getAttribute('href'))!);
  expect(aviso).toContain('Hola, Elsa. Pasamos tu cita para');
  expect(aviso).toContain('a las 18:00');
  await expect(page.getByText('Pasada a otro horario, por Equipo de prueba')).toBeVisible();
  await ir(page, `/cita?dia=${otroDia}`);
  await expect(hora(page, '18:00')).toHaveCount(0);

  await ir(page, laDeElsa);
  await page.getByRole('button', { name: 'Cancelar la cita' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelarla' }).click();
  await expect(page.locator('.bajada')).toContainText('La cancelaron ustedes');
  expect(decodeURIComponent((await page.getByRole('link', { name: 'Avisarle' }).getAttribute('href'))!)).toContain('Tuvimos que cancelar tu cita');
  await ir(page, `/cita?dia=${otroDia}`);
  await expect(hora(page, '18:00')).toHaveCount(1);
});

test('R26 · si alguien más la cambió, avisa y muestra cómo quedó', async ({ page, tienda, context, browser }) => {
  await comoEquipo(context, tienda);
  await pedir(page, unDia(), '9:00', 'Gilda');
  await ir(page, '/panel/citas');
  await page.getByRole('link', { name: 'Gilda Prueba' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Gilda Prueba' })).toBeVisible();
  const compañera = await delEquipo(browser, tienda);
  await ir(compañera, new URL(page.url()).pathname);
  await compañera.getByLabel('Notas').fill('Viene con la madre.');
  await compañera.getByRole('button', { name: 'Guardar los cambios' }).click();
  await expect(compañera.getByText('Guardamos los cambios.')).toBeVisible();
  await page.getByLabel('Notas').fill('Otra cosa.');
  const guardar = page.getByRole('button', { name: 'Guardar los cambios' });
  for (let i = 0; i < 2; i++) { // Insistir tampoco pisa lo que escribió la otra.
    await guardar.click();
    await expect(page.locator('.panel-guardar .error')).toContainText('Cambió mientras tenías esto abierto');
    await expect(guardar).toHaveAttribute('aria-busy', 'false');
  }
  await expect(page.getByLabel('Notas')).toHaveValue('Otra cosa.');
  await page.getByRole('link', { name: 'Ver cómo quedó' }).click();
  await expect(page.getByLabel('Notas')).toHaveValue('Viene con la madre.');
  await compañera.context().close();
});

test('R25 · los horarios: dice lo que falta, cuántas citas entran, y un día cerrado deja de ofrecerse', async ({ page, tienda, context }) => {
  await comoEquipo(context, tienda);
  const [cerrado, conCita] = [unDia(), unDia()];
  const suya = await pedir(page, conCita, '21:00', 'Hilda');
  await ir(page, '/panel/citas/horarios');
  const primero = page.getByRole('group', { name: 'Horario 1' });
  await expect(primero).toContainText('Entran 14 citas por día: 8:00, 9:00');
  await primero.getByLabel('Hasta').fill('07:00');
  await page.getByRole('button', { name: 'Guardar los horarios' }).click();
  await expect(primero.getByText('Tiene que terminar después de empezar.')).toBeVisible();
  await expect(page.locator('.panel-guardar')).toContainText('Falta revisar lo marcado.');
  await primero.getByLabel('Hasta').fill('12:00');
  await expect(primero.getByText('Tiene que terminar después de empezar.')).toHaveCount(0);

  await page.getByRole('button', { name: 'Sumar un horario' }).click();
  const segundo = page.getByRole('group', { name: 'Horario 2' });
  for (const d of ['Lunes', 'Domingo']) await segundo.getByRole('checkbox', { name: d }).check();
  await segundo.getByLabel('Desde').fill('11:00'); await segundo.getByLabel('Hasta').fill('13:00');
  await page.getByRole('button', { name: 'Guardar los horarios' }).click();
  await expect(segundo.getByText('Se encima con otro horario del lunes.')).toBeVisible();
  await segundo.getByRole('button', { name: /^Quitar/ }).click();
  await page.getByRole('button', { name: 'Sumar un día' }).click();
  await page.getByRole('group', { name: 'Día distinto 1' }).getByLabel('Día', { exact: true }).fill(cerrado);
  await page.getByRole('button', { name: 'Guardar los horarios' }).click();
  await expect(page.getByText('Guardamos los horarios.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Día distinto 1' }).getByLabel('Ese día no hay citas')).toBeChecked();

  await page.getByRole('link', { name: 'Verlos en la tienda' }).click();
  await expect(page.getByRole('link', { name: etiqueta(conCita) })).toHaveCount(1);
  await expect(page.getByRole('link', { name: etiqueta(cerrado) })).toHaveCount(0);
  await page.getByRole('link', { name: etiqueta(conCita) }).click();
  await expect(page.getByRole('radio')).toHaveCount(4); // De 8 a 12.
  // La cita que ya estaba a la noche sigue en pie, aunque ese horario no se ofrezca más.
  await ir(page, suya);
  await enLaCita(page, 'Hilda');
});

test('R25 · sin horarios cargados la tienda no ofrece citas en ningún lado', async ({ page, tienda, context }) => {
  await abrirAgenda(tienda, { minutos: '', horarios: [] });
  for (const ruta of ['/', '/prendas/chaleco-con-botones-de-estrella', '/como-comprar']) {
    await ir(page, ruta);
    await expect(page.locator('a[href^="/cita"]'), ruta).toHaveCount(0);
  }
  await ir(page, '/cita');
  await expect(page.getByText('Todavía no abrimos la agenda de la web.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Escribinos por WhatsApp' })).toHaveAttribute('href', /wa\.me/);
  await comoEquipo(context, tienda);
  await ir(page, '/panel/citas');
  await expect(page.getByText('La tienda todavía no ofrece citas.')).toBeVisible();
  // Aun así, el equipo puede cargar una a mano.
  await ir(page, '/panel/citas/nueva');
  await page.getByLabel('Día', { exact: true }).fill(unDia()); await page.getByLabel('Hora', { exact: true }).fill('17:15');
  await page.getByLabel('Nombre').fill('Irma Prueba');
  await page.getByRole('button', { name: 'Cargarla' }).click();
  await expect(page.locator('.bajada')).toContainText('a las 17:15');
});

test('R24 · desde una prenda: la cita la nombra, el equipo le vende desde ahí y la tienda deja de ofrecerla', async ({ page, tienda, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa para probarse', { precio: '38.000' });
  await ir(page, `/prendas/${prenda.slug}`);
  await page.getByRole('link', { name: 'Probártela en el showroom' }).click();
  await expect(page.locator('.compra-resumen')).toContainText('La cita no la reserva.');
  // Al cambiar de día no se pierde la prenda.
  const dia = unDia();
  await page.getByRole('link', { name: etiqueta(dia) }).click();
  await expect(page.locator('.compra-resumen')).toContainText('Blusa para probarse');
  await hora(page, '10:00').check();
  const tel = await completar(page, 'Juana Prueba');
  await confirmar(page);
  const suya = await enLaCita(page, 'Juana');
  await expect(page.getByText('Hoy está disponible. La cita no la reserva.')).toBeVisible();

  const panel = await delEquipo(browser, tienda);
  await ir(panel, '/panel/citas');
  await expect(panel.getByRole('listitem').filter({ hasText: 'Juana Prueba' })).toContainText('Para probarse: Blusa para probarse');
  await panel.getByRole('link', { name: 'Juana Prueba' }).click();
  await panel.getByRole('button', { name: 'Venderle' }).click();
  await expect(panel.getByRole('heading', { level: 1, name: 'Vender' })).toBeVisible();
  await expect(panel.getByText('Para Juana Prueba')).toBeVisible();
  expect(panel.url()).not.toMatch(/Juana|3815/); // Los datos no viajan en la dirección.
  await panel.getByRole('listitem').filter({ hasText: prenda.nombre }).getByRole('button', { name: 'Talle M' }).click();
  await panel.getByRole('button', { name: 'Ver la cuenta' }).click();
  await expect(panel.getByLabel('Nombre')).toHaveValue('Juana Prueba');
  await expect(panel.getByLabel('Teléfono')).toHaveValue(tel);
  await panel.getByRole('radio', { name: 'Efectivo', exact: true }).check();
  await panel.getByRole('button', { name: 'Registrar la venta' }).click();
  await expect(panel.getByText('Ya está registrada.')).toBeVisible();
  // Le vendieron antes del día de la cita: la cita sigue en pie, sin darla por venida.
  await ir(panel, '/panel/citas');
  await expect(panel.getByRole('listitem').filter({ hasText: 'Juana Prueba' })).toBeVisible();
  await expect(panel.getByRole('listitem').filter({ hasText: 'Juana Prueba' })).not.toContainText('Vino');

  await ir(page, suya);
  await expect(page.getByText('Esta pieza ya no está disponible.')).toBeVisible();
  await ir(page, `/prendas/${prenda.slug}`);
  await expect(page.getByRole('link', { name: 'Probártela en el showroom' })).toHaveCount(0);
  await panel.context().close();
});

test('R24 · sin señal: avisa, no pierde lo escrito y al reintentar es una sola cita', async ({ page, tienda, context, browser }) => {
  const dia = unDia();
  await ir(page, `/cita?dia=${dia}`);
  await hora(page, '16:00').check();
  await completar(page, 'Karina Prueba');
  await context.setOffline(true);
  await confirmar(page);
  await expect(page.getByText('No pudimos guardar la cita. Revisá tu conexión y probá de nuevo: lo que escribiste sigue acá.')).toBeVisible();
  await expect(page.getByLabel('Nombre')).toHaveValue('Karina Prueba');
  await context.setOffline(false);
  // Ahora sí llega, pero se corta antes de la respuesta.
  const perdidas = await perderLaRespuesta(page, '/cita');
  await confirmar(page);
  await expect.poll(perdidas).toBe(1);
  await expect(page.getByText('No pudimos guardar la cita.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmar la cita' })).toBeVisible();
  await confirmar(page);
  await enLaCita(page, 'Karina');
  const panel = await delEquipo(browser, tienda);
  await ir(panel, '/panel/citas');
  await expect(panel.getByRole('listitem').filter({ hasText: 'Karina Prueba' })).toHaveCount(1);
  await panel.context().close();
});

test('R24 · se puede pedir aunque el JavaScript no llegue a cargar', async ({ browser, tienda }) => {
  const dia = unDia();
  const c = await browser.newContext({ baseURL: tienda.url, javaScriptEnabled: false });
  const p = await c.newPage();
  await p.goto('/cita');
  await p.getByRole('link', { name: etiqueta(dia) }).click();
  await p.getByText('14:00', { exact: true }).click();
  await completar(p, 'Lidia Prueba');
  await confirmar(p);
  await enLaCita(p, 'Lidia');
  await c.close();
});

test('la cita de hoy está en la primera pantalla del panel, y se anota si vino', async ({ page, tienda, context }) => {
  await comoEquipo(context, tienda);
  // Empieza en un minuto que ya pasó: la carga el equipo, porque la web no ofrece horas pasadas.
  const inicio = new Date(Date.now() - 10 * 60_000).toISOString();
  test.skip(diaDe(inicio) !== HOY, 'Son las doce de la noche: hace diez minutos era ayer.');
  await ir(page, '/panel/citas/nueva');
  await page.getByRole('button', { name: 'Otra fecha u hora' }).click();
  await page.getByLabel('Día', { exact: true }).fill(HOY); await page.getByLabel('Hora', { exact: true }).fill(new Date(Date.parse(inicio) - 3 * 3_600_000).toISOString().slice(11, 16));
  await page.getByLabel('Nombre').fill('Mirta Prueba');
  await page.getByRole('button', { name: 'Cargarla' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mirta Prueba' })).toBeVisible();
  await ir(page, '/panel');
  await page.getByRole('region', { name: 'Citas de hoy' }).getByRole('link', { name: 'Mirta Prueba' }).click();
  await page.getByRole('button', { name: 'Vino', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Vino', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.bajada')).toContainText('Vino.');
});
