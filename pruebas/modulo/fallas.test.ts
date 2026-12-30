// Control 8.16 · Lo que falla en la tienda publicada queda anotado un mes, sin llenar la base.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { fallas } from '../../publicar/base.ts';
import { motivo, mundoLocal, type Mundo } from './preparar.ts';

let m: Mundo;
beforeAll(async () => { m = await mundoLocal(); });
afterAll(() => m.cerrar());
const falla = (donde: string, que = 'Error: no contesta', quien: Parameters<Mundo['base']['llamar']>[2] = 'servidor') => m.base.llamar('anotar_falla', { donde, que }, quien);
const cuantas = async () => (await m.conexion.consultar<{ n: number }>('select count(*)::integer as n from tienda.fallas'))[0]!.n;

it('la misma falla se cuenta, no se repite, y se lee de la más nueva a la más vieja', async () => {
  expect(await fallas(m.conexion)).toBe('No falló nada en el último mes.');
  await m.hora(new Date('2026-12-26T02:30:00-03:00')); await falla('GET /fotos/x');
  await m.hora(new Date('2026-12-26T09:05:00-03:00')); for (let i = 0; i < 3; i++) await falla('/panel');
  expect(await fallas(m.conexion)).toBe('26/12 09:05  /panel  (3 veces ese día)\n    Error: no contesta\n26/12 02:30  GET /fotos/x\n    Error: no contesta');
  // Dos a la vez son dos veces la misma, no un error.
  await Promise.all([falla('/a-la-vez'), falla('/a-la-vez')]);
  expect(await m.conexion.consultar(`select veces from tienda.fallas where donde = '/a-la-vez'`)).toEqual([{ veces: 2 }]);
});

it('tiene un tope por día y se borra al mes', async () => {
  for (let i = 0; i < 110; i++) await falla(`/ruta-${i}`, 'x'.repeat(1000));
  expect(await cuantas()).toBe(100);
  await falla('/panel'); // Las que ya estaban se siguen contando.
  expect(await fallas(m.conexion)).toContain('/panel  (4 veces ese día)');
  await m.hora(new Date('2027-01-25T12:00:00-03:00')); await m.base.llamar('liberar_vencidas', {}, 'servidor'); expect(await cuantas()).toBe(100);
  await m.hora(new Date('2027-01-26T12:00:00-03:00')); await m.base.llamar('liberar_vencidas', {}, 'servidor'); expect(await cuantas()).toBe(0);
  await m.hora(null);
});

it('la anota solo el servidor', async () => {
  for (const quien of ['publica', await m.persona(), m.duena] as const) expect(await motivo(falla('/x', 'y', quien))).not.toBe('ok');
  expect(await cuantas()).toBe(0);
});
