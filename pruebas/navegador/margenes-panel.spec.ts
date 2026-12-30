// Los márgenes del panel, en los mismos ocho anchos.
import { sinFaltas } from './axe.ts';
import { medir } from './margenes.ts';
import { comoEquipo, expect, ir, quieta, test } from './tienda.ts';

test.use({ semilla: 'dificil' });
test.beforeEach(async ({ context, tienda }) => { test.setTimeout(60_000); await comoEquipo(context, tienda); });

test('todas las pantallas del panel y sus hojas', async ({ page, tienda }) => {
  const { casos, vencidoLibre, vencidoOcupado } = tienda.escenario;
  const mal: string[] = [];
  for (const [que, ruta] of [['para hoy', '/panel'], ['pedidos', '/panel/pedidos'], ['pedido libre', `/panel/pedidos/${vencidoLibre}`], ['pedido ocupado', `/panel/pedidos/${vencidoOcupado}`], ['prendas', '/panel/prendas'], ['prenda nueva', '/panel/prendas/nueva'], ['prenda larga', `/panel/prendas/${casos.de90!.id}`], ['prenda de doce fotos', `/panel/prendas/${casos.doce!.id}`], ['ajustes', '/panel/ajustes'], ['devoluciones', '/panel/arrepentimientos']] as const) {
    await ir(page, ruta);
    mal.push(...await medir(page, `panel, ${que}`));
  }
  await ir(page, `/panel/prendas/${casos.doce!.id}`);
  await page.getByRole('button', { name: 'Editar la foto 2' }).click();
  await quieta(page);
  mal.push(...await medir(page, 'panel, hoja de la foto'));
  await ir(page, `/panel/pedidos/${vencidoOcupado}`);
  await page.getByRole('button', { name: 'Cobrar', exact: true }).click();
  await page.getByRole('button', { name: 'Anotar el pago' }).click();
  await expect(page.getByRole('button', { name: 'Anotarla a su favor' })).toBeVisible();
  await quieta(page);
  mal.push(...await medir(page, 'panel, hoja de la reserva vencida'), ...await sinFaltas(page, 'hoja de la reserva vencida'));
  expect(mal).toEqual([]);
});
