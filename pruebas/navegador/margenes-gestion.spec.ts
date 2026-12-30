// Las pantallas y las hojas del panel con movimiento de verdad: márgenes en ocho anchos y lo que pide un lector de pantalla.
import type { Page } from '@playwright/test';
import { sinFaltas } from './axe.ts';
import { hoy } from '../../app/dominio/plazo.ts';
import type { Movida } from './casos.ts';
import { medir } from './margenes.ts';
import { PANTALLAS } from './pantallas.ts';
import { comoEquipo, expect, ir, quieta, test } from './tienda.ts';

test.use({ semilla: 'gestion' });
test.beforeEach(async ({ context, tienda }) => { test.setTimeout(90_000); await comoEquipo(context, tienda); });

const boton = (nombre: string) => (p: Page) => p.getByRole('button', { name: nombre, exact: true }).first().click();
/** Lo que hay que tocar para llegar: hojas, avisos y pasos que no tienen dirección propia. */
const PASOS: [que: string, ruta: (m: Movida) => string, toques: ((p: Page) => Promise<void>)[]][] = [
  ['hoja de cobrar', (m) => `/panel/pedidos/${m.debe}`, [boton('Cobrar')]],
  ['hoja de devolver', (m) => `/panel/pedidos/${m.cambiada}`, [boton('Devolvérselo')]],
  ['hoja de cancelar', (m) => `/panel/pedidos/${m.entregada}`, [boton('Cancelar la venta')]],
  ['hoja de cancelar algo que ya salió', (m) => `/panel/pedidos/${m.conFalla}`, [boton('Cancelar la venta'), (p) => expect(p.getByText('La tiene ella o va en camino')).toBeVisible()]],
  ['hoja de lo que falta cobrar', (m) => `/panel/pedidos/${m.sena}`, [boton('Ya la recibió'), (p) => expect(p.getByRole('dialog')).toBeVisible()]],
  ['hoja de un gasto', () => '/panel/finanzas', [boton('Cargar un gasto')]],
  ['hoja de corregir un gasto', () => '/panel/finanzas', [boton('Moto a una clienta')]],
  ['hoja de mover la caja', () => '/panel/caja', [boton('Retiro o aporte')]],
  ['hoja de cerrar la caja, con diferencia', () => '/panel/caja', [boton('Cerrar la caja'), (p) => p.getByLabel('Cuánto contaste').last().fill('90.000'), (p) => p.getByLabel('Cuánto retirás').fill('50.000'), (p) => expect(p.getByText(/^(Faltan|Sobran) /)).toBeVisible()]],
  ['hoja de cerrar la caja, con un error', () => '/panel/caja', [boton('Cerrar la caja'), (p) => p.getByRole('dialog').getByRole('button', { name: 'Cerrar la caja' }).click(), (p) => expect(p.locator('dialog .error').first()).toBeVisible()]],
  ['hoja de sumar un viaje', () => '/panel/viajes', [boton('Sumar un viaje')]],
  ['hoja de corregir un viaje, con un error', () => '/panel/viajes', [boton('Corregir Primer viaje'), (p) => p.getByLabel('Nombre').fill(''), boton('Guardar'), (p) => expect(p.locator('dialog .error').first()).toBeVisible()]],
  ['hoja de unir otro color', (m) => `/panel/prendas/${m.prenda}`, [boton('Unir una ya cargada')]],
  ['hoja de escanear, sin cámara', () => '/panel/vender', [boton('Escanear una etiqueta'), (p) => expect(p.locator('dialog .error')).toBeVisible()]],
  ['un código que no está', () => '/panel/vender', [(p) => p.getByRole('searchbox').fill('FR-999-01'), (p) => p.getByRole('searchbox').press('Enter'), (p) => expect(p.getByText('FR-999-01 no está para vender.')).toBeVisible()]],
  ['etiquetas elegidas, en hoja', () => '/panel/etiquetas', [(p) => p.getByRole('button', { name: /^Sumar las / }).click(), (p) => p.getByRole('radio', { name: 'Hoja A4' }).check()]],
  ['precios con uno mal escrito', () => '/panel/precios', [(p) => p.getByLabel(/^Precio de /).first().fill('mucho'), (p) => p.getByRole('button', { name: /^Poner/ }).click(), (p) => expect(p.locator('.error').first()).toBeVisible()]],
  ['lo que está por completar, por lo que le falta', () => '/panel/prendas?ver=resumen', [async (p) => { await p.getByLabel('Qué les falta').selectOption('nombre'); }, (p) => expect(p.getByRole('heading', { name: '[NOMBRE]' })).toBeVisible()]],
  ['hoja de sumar a alguien', () => '/panel/equipo', [boton('Sumar a alguien')]],
  ['hoja de sumar a alguien, con errores', () => '/panel/equipo', [boton('Sumar a alguien'), boton('Sumarla'), (p) => expect(p.locator('dialog .error').first()).toBeVisible()]],
  ['hoja de cambiar a alguien', () => '/panel/equipo', [(p) => p.getByRole('button', { name: /^Cambiar a / }).first().click()]],
  ['hoja de su enlace para entrar', () => '/panel/equipo', [boton('Sumar a alguien'), (p) => p.getByLabel('Mail').fill(`una.direccion.bastante.larga.${Date.now()}@un-correo-con-nombre-largo.test`), (p) => p.getByLabel('Nombre').fill('María de los Ángeles Fernández'), boton('Sumarla'), (p) => expect(p.locator('dialog .enlace-dado')).toBeVisible()]],
  ['hoja de cerrar la tienda', () => '/panel/ajustes', [boton('Cerrarla')]],
  ['hoja de lo reservado', () => '/panel/vender', [(p) => p.locator('.talle-op.tomada').first().click()]],
  ['hoja de lo que no está cargado', () => '/panel/vender', [boton('No está en la lista')]],
  ['vender con una elegida', () => '/panel/vender', [(p) => p.locator('.talle-op:not(.tomada)').first().click()]],
  ['la cuenta', () => '/panel/vender', [boton('Ver la cuenta')]],
  ['la cuenta con envío, dos medios y errores', () => '/panel/vender?paso=cuenta', [
    (p) => p.getByRole('radio', { name: 'Efectivo', exact: true }).first().check(), boton('Paga una parte con otro medio'), (p) => p.getByRole('radio', { name: 'Se la mandamos' }).check(), (p) => p.getByText('Dirección', { exact: true }).click(), (p) => p.getByText('Descuento, fecha y notas').click(),
    (p) => p.getByLabel('Nombre').fill('Prueba'), (p) => p.getByLabel('Teléfono').fill('1'), (p) => p.getByLabel('Descuento').fill('mucho'), boton('Registrar la venta')]],
  ['pasar la cita a otro día', (m) => `/panel/citas/${m.cita}`, [boton('Pasarla a otro día u hora')]],
  ['la cita a mano, con errores', () => '/panel/citas/nueva', [boton('Otra fecha u hora'), boton('Cargarla'), (p) => expect(p.locator('.error').first()).toBeVisible()]],
  ['la cita encimada', () => '/panel/citas/nueva', [boton('Otra fecha u hora'), (p) => p.getByLabel('Día', { exact: true }).fill(hoy(Date.now())), (p) => p.getByLabel('Hora', { exact: true }).fill('23:15'), (p) => p.getByLabel('Nombre').fill('Prueba'), boton('Cargarla'), (p) => expect(p.getByText('A esa hora ya está')).toBeVisible()]],
  ['hoja de cancelar la cita', (m) => `/panel/citas/${m.cita}`, [boton('Cancelar la cita')]],
  ['los horarios con errores', () => '/panel/citas/horarios', [boton('Sumar un horario'), (p) => p.getByRole('group', { name: 'Horario 3' }).getByRole('checkbox', { name: 'Lunes' }).check(), boton('Sumar un día'), (p) => p.getByLabel('Ese día no hay citas').uncheck(), (p) => p.getByRole('group', { name: 'Día distinto 1' }).getByLabel('Desde').fill('10:00'), (p) => p.getByLabel('Clientas a la vez').fill('99'), boton('Guardar los horarios'), (p) => expect(p.locator('.error').first()).toBeVisible()]],
  ['el cambio con la diferencia', (m) => `/panel/pedidos/${m.debe}/cambio`, [(p) => p.locator('.cambio-lineas label').first().click(), (p) => p.locator('.talle-op:not(.tomada)').first().click()]],
  ['buscar en las cuentas', () => '/panel/clientas?ver=cuentas', [(p) => p.getByRole('searchbox').fill('prueba'), (p) => expect(p.locator('.numero-principal')).toHaveCount(0)]],
  ['buscar una cuenta que no está', () => '/panel/clientas?ver=web', [(p) => p.getByRole('searchbox').fill('Electroencefalografistaelectroencefalografista'), (p) => expect(p.getByText('No hay ninguna con')).toBeVisible()]],
  ['hoja de cobrarle la cuenta, con errores', (m) => `/panel/clientas/${m.clienta}/cuenta`, [boton('Cobrar'), (p) => p.getByLabel('Monto').fill('mucho'), boton('Anotar el pago'), (p) => expect(p.locator('.error').first()).toBeVisible()]],
  ['hoja de usar lo que tiene a favor', (m) => `/panel/clientas/${m.clienta}/cuenta`, [boton('Usarlo')]],
  ['hoja de un movimiento de su cuenta', (m) => `/panel/clientas/${m.clienta}/cuenta`, [(p) => p.getByRole('button', { name: /^Pagó/ }).first().click()]],
  ['la cuenta de la venta con lo que tiene a favor', (m) => `/panel/vender?clienta=${m.clienta}`, [(p) => p.locator('.talle-op:not(.tomada)').first().click(), boton('Ver la cuenta'), (p) => p.getByRole('checkbox', { name: 'que tiene a favor' }).check()]],
  ['la misma, con todos los renglones que puede tener', () => '/panel/vender?paso=cuenta', [
    (p) => p.locator('.cuenta-precio input').fill('90.000'),
    (p) => p.getByRole('radio', { name: 'Efectivo', exact: true }).check(), (p) => p.getByLabel('Cuánto paga').fill('10.000'), (p) => p.getByRole('radio', { name: 'Se la mandamos' }).check(), (p) => p.getByLabel('Costo del envío').fill('6.500'),
    (p) => p.getByText('Descuento, fecha y notas').click(), (p) => p.getByLabel('Descuento').fill('5.000'), (p) => expect(p.locator('.cuenta-barra dl > div')).toHaveCount(6)]],
  ['el aviso de que lo cambió otra persona', () => '/panel/medios', [async (p) => {
    const suya = await p.context().newPage();
    await ir(suya, '/panel/medios');
    await suya.getByLabel('Medio 3').fill('Tarjeta');
    await boton('Guardar los medios')(suya);
    await expect(suya.getByText('Guardamos los cambios.')).toBeVisible();
    await suya.close();
  }, boton('Guardar los medios'), (p) => expect(p.getByRole('link', { name: 'Ver cómo quedó' })).toBeVisible()]],
];

const enPartes = <T>(l: T[], n: number) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, (i + 1) * n));
for (const [n, parte] of enPartes(Object.keys(PANTALLAS), 10).entries()) test(`las pantallas del panel, parte ${n + 1}`, async ({ page, tienda }) => {
  const mal: string[] = [];
  for (const que of parte) {
    await ir(page, PANTALLAS[que]!(tienda.escenario.movida!));
    mal.push(...await medir(page, que), ...await sinFaltas(page, que));
  }
  expect(mal).toEqual([]);
});

for (const [n, parte] of enPartes(PASOS, 7).entries()) test(`las hojas y los pasos del panel, parte ${n + 1}`, async ({ page, tienda }) => {
  const mal: string[] = [];
  for (const [que, ruta, toques] of parte) {
    await ir(page, ruta(tienda.escenario.movida!));
    for (const t of toques) await t(page);
    await quieta(page);
    mal.push(...await medir(page, que), ...await sinFaltas(page, que));
  }
  expect(mal).toEqual([]);
});
