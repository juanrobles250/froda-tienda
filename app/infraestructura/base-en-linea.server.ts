// La conexión con la base publicada. La usan el sitio y los programas de `publicar/`.
import type pg from 'pg';
import autoridad from '../../publicar/supabase-ca.crt?raw';
import { abrirPostgres } from './postgres.server.ts';

/** Fuera de esta computadora, la conexión va cifrada y se controla que del otro lado esté de verdad la base: sin eso, alguien en el medio podría hacerse pasar por ella. */
export function abrirBaseEnLinea(direccion: string, alAbrir?: (pool: pg.Pool) => void): ReturnType<typeof abrirPostgres> {
  const { hostname } = new URL(direccion);
  const propia = ['localhost', '127.0.0.1'].includes(hostname);
  return abrirPostgres({ connectionString: direccion, ...(propia ? {} : { ssl: { ca: autoridad, rejectUnauthorized: true, servername: hostname } }) }, alAbrir);
}
