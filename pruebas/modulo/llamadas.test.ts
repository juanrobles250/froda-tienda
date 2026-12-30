// RNF12 · PostgreSQL no revisa lo que una operación le pide a otra hasta que se usa. Acá se miran todas juntas: que la otra exista y reciba los datos que pide.
import { expect, it } from 'vitest';
import { baseNueva } from './preparar.ts';

/** Lo que va entre los paréntesis que se abren en `desde`, separado por sus comas. No cuentan las que están adentro de otra llamada, de una lista o de un texto. */
function datos(sql: string, desde: number): string[] {
  const partes = ['']; let hondo = 0, texto = false;
  for (let i = desde; i < sql.length; i++) {
    const x = sql[i]!;
    if (x === "'") texto = !texto;
    if (!texto) {
      if (x === '(' || x === '[') { if (hondo++ === 0) continue; }
      else if (x === ')' || x === ']') { if (--hondo === 0) break; }
      else if (x === ',' && hondo === 1) { partes.push(''); continue; }
    }
    partes[partes.length - 1] += x;
  }
  return partes.length === 1 && !partes[0]!.trim() ? [] : partes;
}

it('RNF12 · cada operación de la base llama a las otras con los datos que piden', async () => {
  expect([datos(`f()`, 1), datos(`f(a, g(b, c), 'x, y', array[1, 2], 'it''s, no')`, 1).length]).toEqual([[], 5]);
  const b = await baseNueva();
  try {
    const todas = await b.conexion.consultar<{ nombre: string; cuerpo: string; pide: number; opcionales: number }>(`select n.nspname || '.' || p.proname as nombre, coalesce(p.prosrc, '') as cuerpo, p.pronargs::integer as pide, p.pronargdefaults::integer as opcionales
      from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where n.nspname in ('tienda', 'cuentas')`);
    expect(todas.length).toBeGreaterThan(80);
    const mal: string[] = []; let llamadas = 0;
    for (const { nombre, cuerpo } of todas) {
      const sql = cuerpo.replace(/--[^\n]*/g, '');
      // Después de `into`, `update`, `from` o `join` es una tabla, que también puede llevar un paréntesis al lado.
      for (const l of sql.matchAll(/(?<!\binto\s+)(?<!\bupdate\s+)\b((?:tienda|cuentas)\.\w+)(?=\()/g)) {
        const otras = todas.filter((x) => x.nombre === l[1]), van = datos(sql, l.index + l[0].length).length;
        llamadas++;
        if (!otras.some((x) => van <= x.pide && van >= x.pide - x.opcionales)) mal.push(`${nombre} llama a ${l[1]} con ${van}${otras.length ? ` y pide ${otras.map((x) => (x.opcionales ? `de ${x.pide - x.opcionales} a ${x.pide}` : x.pide)).join(' o ')}` : ', que no existe'}`);
      }
    }
    expect(llamadas).toBeGreaterThan(200);
    expect(mal).toEqual([]);
  } finally { await b.cerrar(); }
});
