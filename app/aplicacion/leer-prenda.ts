import { leerPrecio } from '../dominio/dinero.ts';
import { hoy } from '../dominio/plazo.ts';
import { loQueSeSabe, SIN_COLOR, SIN_NOMBRE } from '../dominio/prenda.ts';
import { slugDe } from '../dominio/texto.ts';
import type { PrendaEditada, ViajeNuevo } from './puertos-panel.ts';

export interface FilaTalle { id: string; nombre: string; medidas: string; libres: string; vistas: string }
export interface FormularioPrenda {
  id: string | null; nueva: string | null; version: string | null;
  nombre: string; tipo: string; color: string; precio: string; descripcion: string; talles: FilaTalle[]; combina: string[];
  /** Es otro color de esa prenda. */
  colorDe?: string | null;
  /** Ya está cargada y todavía no se publicó: se puede guardar aunque no se sepa cómo se llama, de qué color es o cuántas hay. */
  borrador?: boolean;
  /** Hay más colores del mismo modelo: la dirección de cada uno lleva el suyo. */
  conColores?: boolean;
  /** Lo que solo ve el equipo. Si no se manda, queda como estaba. `viaje` es uno de los que hay, vacío o `nuevo`. */
  internos?: { proveedor: string; viaje: string; viajeNombre: string; viajeFecha: string; costo: string; notas: string };
}
const entero = (t: string): number | null => (/^\d{1,3}$/.test(t.trim()) ? Number(t) : null);
const junto = (t: string): string => t.trim().replace(/\s+/g, ' ');

/** Un viaje de compra: qué nombre le ponen y cuándo fue. Uno que ya está puede seguir sin la fecha, si todavía no se sabe. */
export function leerViaje(f: { nombre: string; fecha: string }, dia = hoy(Date.now()), puedeFaltar = false): { viaje: ViajeNuevo } | { errores: { nombre?: string; fecha?: string } } {
  const e: { nombre?: string; fecha?: string } = {};
  const nombre = junto(f.nombre);
  if (!nombre) e.nombre = 'Ponele un nombre al viaje.';
  else if (nombre.length > 60) e.nombre = 'Es demasiado largo: hasta 60 caracteres.';
  if (!f.fecha && puedeFaltar) { /* Queda sin fecha. */ }
  else if (!/^20\d\d-\d\d-\d\d$/.test(f.fecha) || Number.isNaN(Date.parse(f.fecha))) e.fecha = 'Poné la fecha del viaje.';
  else if (f.fecha > dia) e.fecha = 'Esa fecha todavía no llegó.';
  return Object.keys(e).length ? { errores: e } : { viaje: { nombre, fecha: f.fecha || null } };
}

/** Controla lo que se escribió en el panel y lo deja listo para guardar. */
export function leerPrenda(f: FormularioPrenda): { prenda: PrendaEditada } | { errores: Record<string, string> } {
  const e: Record<string, string> = {};
  const [nombre, tipo, color, descripcion] = [junto(f.nombre), junto(f.tipo), junto(f.color), f.descripcion.replace(/\r\n/g, '\n').trim()];
  if (!nombre && !f.borrador) e.nombre = 'Escribí el nombre de la prenda.';
  else if (nombre.length > 120) e.nombre = 'Es demasiado largo: hasta 120 caracteres.';
  if (!tipo || tipo.length > 40) e.tipo = 'Escribí qué tipo de prenda es, por ejemplo Vestidos.';
  if ((!color && !f.borrador) || color.length > 40) e.color = 'Escribí el color.';
  if (descripcion.length > 2000) e.descripcion = 'Es demasiado larga: hasta 2000 caracteres.';
  const precio = leerPrecio(f.precio);
  if (precio === undefined) e.precio = 'Escribí el precio solo con números.';
  else if (precio === 0) e.precio = 'El precio no puede ser cero. Si falta definirlo, dejalo vacío.';

  const costo = f.internos ? leerPrecio(f.internos.costo) : null;
  if (costo === undefined) e.costo = 'Escribí el costo solo con números.';
  const viaje = f.internos?.viaje === 'nuevo' ? leerViaje({ nombre: f.internos.viajeNombre, fecha: f.internos.viajeFecha }) : null;
  if (viaje && 'errores' in viaje) { if (viaje.errores.nombre) e.viajeNombre = viaje.errores.nombre; if (viaje.errores.fecha) e.viajeFecha = viaje.errores.fecha; }

  const vistos = new Set<string>();
  const talles = f.talles.map((t, i) => {
    const [n, libres, medidas] = [junto(t.nombre), entero(t.libres), junto(t.medidas)];
    if (libres === null) e[`talle-libres-${i}`] = 'Poné un número, aunque sea 0.';
    if (n.length > 20) e[`talle-nombre-${i}`] = 'Es demasiado largo.';
    else if (n && vistos.has(n.toUpperCase())) e[`talle-nombre-${i}`] = 'Este talle ya está más arriba.';
    if (medidas.length > 300) e[`talle-medidas-${i}`] = 'Es demasiado largo: hasta 300 caracteres.';
    vistos.add(n.toUpperCase());
    return { id: t.id || null, nombre: n || null, medidas, libres: libres ?? 0, libresVistas: entero(t.vistas) ?? 0 };
  });
  if (!talles.length && !f.borrador) e.talles = 'Sumá al menos un talle.';
  if (Object.keys(e).length) return { errores: e };
  return { prenda: { id: f.id, nueva: f.nueva, version: f.version, ...(f.colorDe ? { colorDe: f.colorDe } : {}), slug: slugDe(f.colorDe || f.conColores ? `${nombre} ${loQueSeSabe(color)}` : nombre), nombre: nombre || SIN_NOMBRE, tipo, color: color || SIN_COLOR, descripcion, precio: precio ?? null, talles, combina: f.combina,
    ...(f.internos ? { proveedor: junto(f.internos.proveedor).slice(0, 80), ...(viaje && 'viaje' in viaje ? { viajeNuevo: viaje.viaje } : { viaje: f.internos.viaje || null }), costo: costo ?? null, notas: f.internos.notas.trim().slice(0, 1000) } : {}) } };
}
