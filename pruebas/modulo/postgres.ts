// Un PostgreSQL de verdad para las pruebas, armado como va a estar en internet (E9): la dueña de la base no es superusuaria,
// y el sitio se conecta con un usuario que por su cuenta no puede nada.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { globSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { migrar, type Conexion } from '../../app/infraestructura/base.server.ts';
import { abrirPostgres } from '../../app/infraestructura/postgres.server.ts';

const CLAVE = 'solo-para-pruebas';
export interface Servidor { host: string; port: number }
/** `conexion` es la de la dueña: para mirar y preparar. `web` es la del sitio. */
export interface Abierta { conexion: Conexion; web: Conexion; cerrar(): Promise<void> }

export const puertoLibre = () => new Promise<number>((ok) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); });
});

export async function levantar(): Promise<Servidor & { apagar(): Promise<void> }> {
  const carpeta = mkdtempSync(join(tmpdir(), 'froda-pg-')), datos = join(carpeta, 'datos'), port = await puertoLibre();
  const s = new EmbeddedPostgres({ databaseDir: datos, port, user: 'postgres', password: CLAVE, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-c', 'fsync=off', '-c', 'listen_addresses=127.0.0.1', '-c', 'max_connections=120'], onLog: () => {}, onError: () => {} });
  await s.initialise(); await s.start();
  const admin = new pg.Client({ host: '127.0.0.1', port, user: 'postgres', password: CLAVE, database: 'postgres' });
  await admin.connect(); await admin.query(`create role duena login createdb createrole password '${CLAVE}'`); await admin.end();
  return { host: '127.0.0.1', port, async apagar() {
    // `stop()` lo corta de golpe y en Windows a veces deja un proceso suelto. Acá se le pide que cierre, y después se le avisa que ya no hay nada que cortar.
    await new Promise<void>((listo) => { execFile(globSync('node_modules/@embedded-postgres/*/native/bin/pg_ctl*')[0]!, ['stop', '-D', datos, '-m', 'fast', '-w'], () => { Object.assign(s, { process: undefined }); listo(); }); });
    rmSync(carpeta, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); // Windows tarda en soltarla.
  } };
}

/** Una base sin nada, como la que entrega el proveedor. `duena` es la dirección de quien la maneja. */
export async function crearVacia({ host, port }: Servidor): Promise<{ duena: string; borrar(): Promise<void> }> {
  const database = `p_${randomUUID().replaceAll('-', '')}`;
  const mandar = async (sql: string, user = 'duena') => { const c = new pg.Client({ host, port, user, password: CLAVE, database: 'postgres' }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
  await mandar(`create database ${database}`);
  // La borra quien maneja el servidor: la dueña no puede cortar una limpieza automática de PostgreSQL, ni una conexión del sitio que todavía se está yendo.
  return { duena: `postgresql://duena:${CLAVE}@${host}:${port}/${database}`, borrar: () => mandar(`drop database ${database} with (force)`, 'postgres') };
}

/** Los permisos son de todo el servidor, y dos bases que se arman a la vez chocan al crearlos. Van de a una, también si las piden pruebas distintas. */
async function deAUna({ host, port }: Servidor, hacer: () => Promise<void>): Promise<void> {
  const c = new pg.Client({ host, port, user: 'duena', password: CLAVE, database: 'postgres' });
  await c.connect();
  try { await c.query('select pg_advisory_lock(1)'); await hacer(); } finally { await c.end(); }
}

/** Una base nueva en ese servidor, con todo aplicado. Cada parte usa hasta `max` conexiones a la vez. `direccion` es la del sitio. */
export async function crearEn(servidor: Servidor, max = 1): Promise<Abierta & { direccion: string }> {
  const { duena: deLaDuena, borrar } = await crearVacia(servidor);
  const direccion = deLaDuena.replace('//duena:', '//tienda_web:');
  const abrir = (connectionString: string) => abrirPostgres({ connectionString, max, idleTimeoutMillis: 0 });
  const duena = abrir(deLaDuena);
  await deAUna(servidor, async () => {
    await migrar(duena.conexion);
    await duena.conexion.consultar(`alter role tienda_web with login password '${CLAVE}'`);
  });
  const web = abrir(direccion);
  return { conexion: duena.conexion, web: web.conexion, direccion, async cerrar() { await web.cerrar(); await duena.cerrar(); await borrar(); } };
}
