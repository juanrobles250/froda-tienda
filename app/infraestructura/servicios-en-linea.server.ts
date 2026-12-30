// La tienda publicada: corre en Vercel, con la base y las fotos en Supabase y las copias de seguridad en Vercel Blob.
// Lo que hace falta para conectarse son datos del servidor (ver publicar/LEEME.md), nunca del código.
import { attachDatabasePool, waitUntil } from '@vercel/functions';
import { guardarFallasEn } from './anotar.server.ts';
import { abrirBaseEnLinea } from './base-en-linea.server.ts';
import { crearBase } from './base.server.ts';
import { copiasEnLinea } from './copias-en-linea.server.ts';
import { fotosEnLinea } from './fotos-en-linea.server.ts';
import { armar, type Servicios } from './servicios.server.ts';

const DATOS = ['TIENDA_BASE', 'TIENDA_FOTOS', 'TIENDA_FOTOS_LLAVE', 'TIENDA_SECRETO'] as const;

export async function abrirEnLinea(): Promise<Servicios> {
  const faltan = DATOS.filter((k) => !process.env[k]);
  if (faltan.length) throw new Error(`Faltan datos para conectar la tienda: ${faltan.join(', ')}`);
  const [base, fotos, llaveDeFotos, llave] = DATOS.map((k) => process.env[k]!) as [string, string, string, string];
  // Así Vercel espera a que se cierren las conexiones quietas antes de poner a dormir el sitio.
  const { conexion } = abrirBaseEnLinea(base, attachDatabasePool);
  // Después de contestar, y de a pocas: si lo que falla es la base, esto no tiene que empeorarlo.
  let anotando = 0;
  guardarFallasEn((donde, que) => { if (anotando < 3) { anotando++; waitUntil(crearBase(conexion).llamar('anotar_falla', { donde, que }, 'servidor').catch(() => {}).finally(() => { anotando--; })); } });
  // Todavía no hay un servicio de mails: las pantallas que dependen de uno no se ofrecen.
  return armar({ conexion, correo: null, llave, copias: copiasEnLinea, fotos: fotosEnLinea({ url: fotos, llave: llaveDeFotos }) });
}
