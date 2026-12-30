// La base por la red: un PostgreSQL común. La usan la tienda publicada y las pruebas de muchas personas a la vez.
import pg from 'pg';
import type { Conexion } from './base.server.ts';

/** Los mismos tipos que devuelve la base de esta computadora: números como números y fechas como texto. */
const TIPOS = new Map<number, (v: string) => unknown>([[pg.types.builtins.INT8, Number], [pg.types.builtins.TIMESTAMPTZ, (v) => v]]);
const types: pg.CustomTypesConfig = { getTypeParser: ((oid: number, formato?: 'text' | 'binary') => TIPOS.get(oid) ?? pg.types.getTypeParser(oid, formato as 'text')) as pg.CustomTypesConfig['getTypeParser'] };

/** Se cortó la conexión, o no se pudo abrir. No es un error de lo que se pidió. */
const CORTES = new Set(['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'ENETUNREACH', 'EAI_AGAIN', 'ENOTFOUND', '57P01', '57P02', '57P03', '08000', '08003', '08006', '53300']);
const seCorto = (e: unknown): boolean => {
  const { code, message } = (e ?? {}) as { code?: string; message?: string };
  return CORTES.has(code ?? '') || /connection (terminated|timeout)|timeout exceeded when trying to connect|not queryable|connection error|query read timeout/i.test(message ?? '');
};
const VECES = 3;
/** Mientras nadie entra, el sitio duerme y sus conexiones se pueden cortar sin aviso. Una que estuvo quieta más que esto no se usa: se abre otra. */
const QUIETA = 20_000;

/** `alAbrir` recibe el grupo de conexiones, para quien tenga que avisar que hay algunas abiertas. */
export function abrirPostgres(entrada: pg.PoolConfig, alAbrir?: (pool: pg.Pool) => void): { conexion: Conexion; cerrar(): Promise<void> } {
  const pool = new pg.Pool({ max: 3, connectionTimeoutMillis: 8_000, idleTimeoutMillis: QUIETA, ...entrada, types });
  alAbrir?.(pool);
  pool.on('error', () => { /* Una conexión quieta que se cortó: el grupo la descarta y abre otra cuando haga falta. */ });
  // Una que se corta mientras se usa lo avisa por su cuenta. Sin nadie que escuche, Node cerraría el programa entero; lo que se estaba haciendo falla igual, y ahí se responde.
  pool.on('connect', (c) => { c.on('error', () => {}); });
  const usada = new WeakMap<pg.PoolClient, number>();
  const soltar = (c: pg.PoolClient, rota = false) => { usada.set(c, Date.now()); c.release(rota); };

  const de = (c: pg.PoolClient): Conexion => ({
    consultar: async (sql, valores) => (await c.query(sql, valores)).rows as never,
    transaccion: (tarea) => tarea(de(c)),
  });

  /** Una conexión con la transacción empezada. Si falla acá, todavía no se pidió nada: se prueba con otra. Después ya no, porque lo pedido pudo haber entrado. */
  async function empezar(): Promise<pg.PoolClient> {
    for (let vez = 1; ; ) {
      let c: pg.PoolClient | undefined;
      try {
        c = await pool.connect();
        if (entrada.idleTimeoutMillis !== 0 && Date.now() - (usada.get(c) ?? Date.now()) > QUIETA) { soltar(c, true); continue; }
        await c.query({ text: 'begin', query_timeout: 4_000 } as pg.QueryConfig);
        return c;
      } catch (e) {
        if (c) soltar(c, true);
        if (!seCorto(e) || vez === VECES) throw e;
        await new Promise((seguir) => setTimeout(seguir, 60 * vez++));
      }
    }
  }

  async function transaccion<T>(tarea: (c: Conexion) => Promise<T>): Promise<T> {
    const c = await empezar();
    try {
      const r = await tarea(de(c));
      await c.query('commit');
      soltar(c);
      return r;
    } catch (e) {
      // Si no se puede deshacer, esa conexión no sirve más: al cerrarla, la base deshace sola.
      await c.query('rollback').then(() => soltar(c), () => soltar(c, true));
      throw e;
    }
  }

  return { conexion: { consultar: (sql, valores) => transaccion((c) => c.consultar(sql, valores)), transaccion }, cerrar: () => pool.end() };
}
