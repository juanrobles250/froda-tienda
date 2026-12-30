// Puente con la base. Todo pasa por una función de `base/migraciones`, con los permisos de quien pide.
// Es el mismo para PGlite (esta computadora) y para un PostgreSQL por la red (internet): cambia solo la conexión.
import { createHash } from 'node:crypto';
import { Falla } from '../dominio/falla.ts';

/** Quién hace el pedido: la tienda pública, el servidor, o una persona con su cuenta. */
export type Quien = 'publica' | 'servidor' | { id: string };

export interface Base {
  llamar<T>(funcion: string, datos?: object, quien?: Quien): Promise<T>;
}

/** Lo mínimo que hace falta de una conexión. */
export interface Conexion {
  consultar<T>(sql: string, valores?: unknown[]): Promise<T[]>;
  transaccion<T>(tarea: (c: Conexion) => Promise<T>): Promise<T>;
}

const NOMBRE = /^[a-z_]+$/;
/** Dos operaciones que se esperan una a la otra: PostgreSQL corta una y no guarda nada de ella. Se hace de nuevo, y quien la pidió no se entera. */
const trabada = (error: unknown): boolean => ['40P01', '40001'].includes((error as { code?: string } | null)?.code ?? '');
const VECES = 4;

export function crearBase(conexion: Conexion): Base {
  return {
    async llamar<T>(funcion: string, datos: object = {}, quien: Quien = 'publica') {
      if (!NOMBRE.test(funcion)) throw new Error(`Función no válida: ${funcion}`);
      const [rol, id] = typeof quien === 'object' ? ['tienda_persona', quien.id] : [`tienda_${quien}`, ''];
      for (let vez = 1; ; vez += 1) {
        try {
          return await conexion.transaccion(async (c) => {
            await c.consultar(`select set_config('tienda.quien', $1, true), set_config('role', $2, true)`, [id, rol]);
            const filas = await c.consultar<{ r: T }>(`select tienda.${funcion}($1::text::jsonb) as r`, [JSON.stringify(datos)]);
            return filas[0]?.r as T;
          });
        } catch (error) {
          if (!trabada(error) || vez === VECES) throw traducir(error);
          await new Promise((seguir) => setTimeout(seguir, Math.random() * 40 * vez));
        }
      }
    },
  };
}

/** Los errores de negocio de la base (código TI001) pasan a `Falla`; el resto sigue como error técnico. */
function traducir(error: unknown): unknown {
  const e = error as { code?: string; message?: string; detail?: string };
  if (e?.code !== 'TI001') return error;
  return new Falla(e.message ?? '', e.detail ? JSON.parse(e.detail) : undefined);
}

const migraciones = import.meta.glob<string>('../../base/migraciones/*.sql', { query: '?raw', import: 'default', eager: true });
/** Windows guarda los renglones de otra forma: no por eso el archivo cambió. */
const huella = (sql: string) => createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex').slice(0, 32);

const pasos = Object.entries(migraciones).map(([ruta, sql]) => ({ nombre: ruta.split('/').pop()!, sql, huella: huella(sql) })).sort((a, b) => a.nombre.localeCompare(b.nombre));
export interface Paso { nombre: string; huella: string | null }
const OTRA_VERSION = (cuales: string[]) => `Esta base se armó con otra versión de la tienda (${cuales.join(', ')}). La de prueba se arma de nuevo con: npm run sembrar -- --de-cero`;
/** Los que están aplicados y no son iguales a los de este programa. */
const distintos = (hechos: Paso[]) => hechos.filter((h) => pasos.find((p) => p.nombre === h.nombre)?.huella !== h.huella).map((h) => h.nombre);
/** Lo que a la base le falta para que ande este programa. */
export function faltaAplicar(hechos: Paso[]): string[] {
  const otros = distintos(hechos);
  if (otros.length) throw new Error(OTRA_VERSION(otros));
  return pasos.filter((p) => !hechos.some((h) => h.nombre === p.nombre)).map((p) => p.nombre);
}

/** Crea lo que falte de la base y dice qué archivos aplicó. Cada uno se aplica una sola vez y entero, o no se aplica.
    Uno que ya se aplicó no se toca más: lo que cambie va en uno nuevo. Si alguno cambió, se corta sin tocar nada.
    Con `solo`, aplica nada más que esos: así una copia de seguridad entra en una base igual a la que tenía. */
export async function migrar(conexion: Conexion, solo?: Paso[]): Promise<string[]> {
  await conexion.consultar('create schema if not exists interno');
  await conexion.consultar('create table if not exists interno.migraciones (nombre text primary key, hecha_en timestamptz not null default now())');
  await conexion.consultar('alter table interno.migraciones add column if not exists huella text');
  const hechos = await conexion.consultar<Paso>('select nombre, huella from interno.migraciones');
  const otros = distintos([...hechos, ...(solo ?? [])]);
  if (otros.length) throw new Error(OTRA_VERSION(otros));
  const nuevos = pasos.filter((p) => !hechos.some((h) => h.nombre === p.nombre) && (!solo || solo.some((x) => x.nombre === p.nombre)));
  for (const p of nuevos) {
    await conexion.transaccion(async (c) => {
      for (const comando of partirSql(p.sql)) await c.consultar(comando);
      await c.consultar('insert into interno.migraciones (nombre, huella) values ($1, $2)', [p.nombre, p.huella]);
    });
  }
  return nuevos.map((p) => p.nombre);
}

/** Separa un archivo SQL en comandos, respetando textos, comentarios y bloques $$. */
export function partirSql(sql: string): string[] {
  const comandos: string[] = [];
  let actual = '';
  for (let i = 0; i < sql.length; ) {
    const resto = sql.slice(i);
    const trozo = /^(--[^\n]*|\$\$[\s\S]*?\$\$|'(?:[^']|'')*')/.exec(resto)?.[0];
    if (trozo) { actual += trozo; i += trozo.length; continue; }
    if (sql[i] === ';') { if (tieneSql(actual)) comandos.push(actual); actual = ''; i += 1; continue; }
    actual += sql[i]; i += 1;
  }
  if (tieneSql(actual)) comandos.push(actual);
  return comandos;
}

const tieneSql = (s: string) => s.replace(/--[^\n]*/g, '').trim() !== '';
