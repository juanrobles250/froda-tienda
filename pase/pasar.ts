// Pasa los datos de froda-sistema a una tienda vacía. Las cuentas las hace cargar.sql: entra todo o no entra nada.
import { partirSql, type Conexion } from '../app/infraestructura/base.server.ts';
import cargar from './cargar.sql?raw';

export interface Pase {
  prendas: number; paraVender: number; clientas: number; ventas: number; cobros: number; gastos: number; caja: number; paraEntregar: number;
  falta: { precio: number; costo: number; talle: number; color: number; tipo: number };
  revisar: { venta: number; por: string }[]; /** Los códigos de cada modelo que quedó con más de un color. */ colores: string[]; fotos: { codigo: string; foto: string }[]; equipo: { nombre: string | null; rol: string }[];
}

/** El resultado de sacar.sql, como lo copia el editor de Supabase: solo, o adentro de una lista de una fila. */
export function leerDatos(texto: string): object {
  const leido: unknown = JSON.parse(texto.replace(/^\uFEFF/, ''));
  const fila = (Array.isArray(leido) ? leido[0] : leido) as { datos?: unknown };
  const datos = fila?.datos ?? fila;
  return (typeof datos === 'string' ? JSON.parse(datos) : datos) as object;
}

export const pasar = (conexion: Conexion, datos: object, entregadasHasta: string | null = null): Promise<Pase> => conexion.transaccion(async (c) => {
  for (const comando of partirSql(cargar)) await c.consultar(comando);
  return (await c.consultar<{ r: Pase }>('select pg_temp.pasar($1::text::jsonb, $2::date) as r', [JSON.stringify(datos), entregadasHasta]))[0]!.r;
});
