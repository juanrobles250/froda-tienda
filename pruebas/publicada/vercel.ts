// La tienda publicada, entera, en esta computadora: lo mismo que se sube a Vercel, con un PostgreSQL y los dos depósitos imitados al lado.
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { Conexion } from '../../app/infraestructura/base.server.ts';
import { depositoDeCopias, depositoDeFotos, LLAVE_DE_COPIAS, LLAVE_DE_FOTOS, type Deposito } from '../deposito-de-prueba.ts';
import { crearEn, levantar, puertoLibre, type Servidor } from '../modulo/postgres.ts';

export interface Publicada {
  url: string; direccion: string; /** Con todos los permisos: para mirar y preparar. */ conexion: Conexion; fotos: Deposito; copias: Deposito; claveDeTareas: string;
  /** Lo que el sitio anotó como falla. */
  anotado(): string;
  /** Cuando una prueba lo provocó a propósito. */
  olvidar(): void;
  /** Espera lo que quedó corriendo después de contestar. */
  terminar(): Promise<void>;
  cerrar(): Promise<void>;
}

export async function abrirPublicada({ servidor, puerto: pedido, extra = {} }: { servidor?: Servidor; puerto?: number; extra?: Record<string, string> } = {}): Promise<Publicada> {
  const propio = servidor ? null : await levantar();
  const base = await crearEn(servidor ?? propio!, 4), fotos = await depositoDeFotos(), copias = await depositoDeCopias(), claveDeTareas = randomBytes(16).toString('hex');
  const puerto = pedido ?? (await puertoLibre());
  const direccion = `localhost:${puerto}`;
  const p = fork('pruebas/publicada/correr.mjs', { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, NODE_ENV: 'production', PUERTO: String(puerto), VERCEL: '1', VERCEL_ENV: 'production', VERCEL_REGION: 'gru1', VERCEL_URL: 'esta-version.vercel.app',
    VERCEL_PROJECT_PRODUCTION_URL: direccion, TIENDA_BASE: base.direccion, TIENDA_FOTOS: fotos.url, TIENDA_FOTOS_LLAVE: LLAVE_DE_FOTOS, TIENDA_SECRETO: randomBytes(32).toString('hex'), CRON_SECRET: claveDeTareas,
    BLOB_READ_WRITE_TOKEN: LLAVE_DE_COPIAS, VERCEL_BLOB_API_URL: copias.url, VERCEL_BLOB_RETRIES: '0', ...extra } });
  let dijo = '';
  for (const s of [p.stdout!, p.stderr!]) s.on('data', (x: Buffer) => { dijo += x.toString(); });
  await new Promise<void>((listo, mal) => { p.once('message', () => listo()); p.once('exit', (c) => mal(new Error(`No arrancó (${c}): ${dijo}`))); });
  return {
    url: `http://${direccion}`, direccion, conexion: base.conexion, fotos, copias, claveDeTareas, anotado: () => dijo, olvidar: () => { dijo = ''; },
    terminar: () => new Promise((listo) => { p.once('message', () => listo()); p.send('esperar'); }),
    async cerrar() {
      const fin = new Promise((listo) => p.once('exit', listo)); p.disconnect(); await fin;
      await base.cerrar(); await Promise.all([fotos.cerrar(), copias.cerrar()]); await propio?.apagar();
    },
  };
}
