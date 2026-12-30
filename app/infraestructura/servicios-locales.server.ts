// La tienda en esta computadora: la base, las fotos y los mails quedan en una carpeta.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { correoEnMemoria, DATOS_REALES, fotosEnDisco } from './disco.server.ts';
import { abrirPglite } from './pglite.server.ts';
import { armar, type Servicios } from './servicios.server.ts';
import cuentas from '../../semilla/cuentas.json';

export async function abrirLocales(): Promise<Servicios> {
  const carpeta = process.env.TIENDA_DATOS ?? 'datos';
  mkdirSync(carpeta, { recursive: true });
  const { conexion } = await abrirPglite(join(carpeta, 'base'));
  const correo = correoEnMemoria();
  return armar({
    conexion, correo, fotos: fotosEnDisco(join(carpeta, 'fotos')), llave: secreto(join(carpeta, 'secreto')),
    prueba: { bandeja: () => correo.bandeja(), equipo: existsSync(join(carpeta, DATOS_REALES)) ? null : cuentas.equipo },
  });
}

function secreto(archivo: string): string {
  if (!existsSync(archivo)) writeFileSync(archivo, randomBytes(32).toString('hex'), { mode: 0o600 });
  return readFileSync(archivo, 'utf8');
}
