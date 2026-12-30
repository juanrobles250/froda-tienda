// froda-sistema, para probar el pase: su base se arma con sus mismas migraciones (copiadas en froda-sistema/, sin tocarlas) y las ventas las hacen sus propias operaciones.
import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite, types } from '@electric-sql/pglite';
import { leerDatos } from '../../pase/pasar.ts';
import sacar from '../../pase/sacar.sql?raw';

const VIEJO = 'pruebas/modulo/froda-sistema';
export type Datos = Record<'negocios' | 'equipo' | 'listas' | 'prendas' | 'clientas' | 'ventas' | 'items' | 'pagos' | 'gastos' | 'caja', Record<string, unknown>[]>;

/** Una base de froda-sistema nueva, con un negocio y una administradora. */
export async function sistemaViejo() {
  const db = new PGlite({ parsers: { [types.NUMERIC]: Number, [types.INT8]: Number, [types.DATE]: (v: string) => v } });
  for (const a of readdirSync(VIEJO).sort()) await db.exec(readFileSync(`${VIEJO}/${a}`, 'utf8'));
  const filas = async <T = Record<string, never>>(sql: string, valores: unknown[] = []) => (await db.query<T>(sql, valores)).rows;
  const duena = randomUUID();
  await filas('insert into auth.users (id, email) values ($1, $2)', [duena, 'equipo@prueba.test']);
  await filas(`select set_config('request.jwt.claim.sub', $1, false)`, [duena]);
  const negocio = (await filas<{ id: string }>(`select public.crear_negocio('FRODA', 'FR') as id`))[0]!.id;
  await filas(`insert into public.listas (negocio_id, tipo, nombre, orden) select $1, 'medio_pago', x.n, x.i from (values ('Efectivo', 1), ('Transferencia', 2), ('Mercado Pago', 3)) x (n, i)`, [negocio]);
  const meter = async (tabla: string, datos: Record<string, unknown>) => {
    const campos = ['negocio_id', ...Object.keys(datos)];
    return (await filas<{ id: string }>(`insert into public.${tabla} (${campos.join(', ')}) values (${campos.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, [negocio, ...Object.values(datos)]))[0]!.id;
  };
  return {
    filas, meter, negocio,
    vender: async (venta: Record<string, unknown>, items: [prenda: string, cantidad?: number, precio?: number][], pagos: Record<string, unknown>[] = []) =>
      (await filas<{ id: string }>('select public.registrar_venta($1::jsonb, $2::jsonb, $3::jsonb) as id', [JSON.stringify({ negocio_id: negocio, ...venta }),
        JSON.stringify(items.map(([prenda_id, cantidad = 1, precio]) => ({ prenda_id, cantidad, ...(precio === undefined ? {} : { precio }) }))), JSON.stringify(pagos)]))[0]!.id,
    cancelar: (venta: string) => filas('select public.cancelar_venta($1)', [venta]),
    devolver: async (venta: string, prenda: string, fecha: string | null = null) =>
      filas('select public.devolver_item((select id from public.venta_items where venta_id = $1 and prenda_id = $2), $3::date)', [venta, prenda, fecha]),
    datos: async () => leerDatos(JSON.stringify(await filas(sacar))) as Datos,
    cerrar: () => db.close(),
  };
}
export type Viejo = Awaited<ReturnType<typeof sistemaViejo>>;
