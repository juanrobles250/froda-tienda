// La base de esta computadora: PostgreSQL dentro del mismo programa, guardado en una carpeta (o en memoria, para las pruebas).
import { mkdirSync } from 'node:fs';
import { PGlite, types } from '@electric-sql/pglite';
import { migrar, type Conexion } from './base.server.ts';

type Consultable = Pick<PGlite, 'query'>;

const conexionPglite = (db: Consultable, transaccion?: Conexion['transaccion']): Conexion => {
  const c: Conexion = {
    consultar: async (sql, valores) => (await db.query(sql, valores)).rows as never,
    // Una transacción adentro de otra es la misma, igual que en la base por la red.
    transaccion: transaccion ?? ((tarea) => tarea(c)),
  };
  return c;
};

export async function abrirPglite(carpeta?: string): Promise<{ db: PGlite; conexion: Conexion }> {
  if (carpeta) mkdirSync(carpeta, { recursive: true });
  const db = new PGlite({
    ...(carpeta ? { dataDir: carpeta } : {}),
    parsers: { [types.INT8]: (v: string) => Number(v), [types.TIMESTAMPTZ]: (v: string) => v },
  });
  await db.waitReady;
  const conexion = conexionPglite(db, (tarea) => db.transaction((tx) => tarea(conexionPglite(tx as unknown as Consultable))));
  await migrar(conexion);
  return { db, conexion };
}
