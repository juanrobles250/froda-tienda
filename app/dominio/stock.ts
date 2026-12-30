// Las cuentas del stock. Salen de la misma lista que muestra la pantalla: no hace falta pedir nada más.
import { faltaParaPublicar, libres, type Falta, type Unidades } from './prenda.ts';

interface Contable { id: string; modelo: string; nombre: string; color: string; tipo: string; precio: number | null; estado: 'borrador' | 'publicada' | 'retirada'; foto: unknown; talles: (Unidades & { nombre: string | null })[] }

export const hayParaVender = (p: Pick<Contable, 'talles'>): number => p.talles.reduce((n, t) => n + libres(t), 0);

export interface ResumenDeStock<T> {
  /** Con algo para vender. Un modelo en tres colores son tres prendas. */
  prendas: number; modelos: number; unidades: number; reservadas: number;
  /** Lo que se vendería a precio de lista, y cuántas unidades no entran en la cuenta porque no tienen precio. */
  valen: number; sinPrecio: number;
  /** Cuántas unidades hay de cada tipo, de mayor a menor. */
  tipos: { tipo: string; unidades: number }[];
  /** Las que todavía no están en la tienda, con lo que le falta a cada una. Sin nada que falte, solo hay que publicarla. Las que ya se vendieron, no. */
  porCompletar: { prenda: T; faltan: Falta[] }[];
}

export function resumenDeStock<T extends Contable>(prendas: T[]): ResumenDeStock<T> {
  const conStock = prendas.filter((p) => hayParaVender(p) > 0);
  const tipos = new Map<string, number>();
  for (const p of conStock) tipos.set(p.tipo, (tipos.get(p.tipo) ?? 0) + hayParaVender(p));
  const suma = (l: T[], f: (p: T) => number) => l.reduce((n, p) => n + f(p), 0);
  return {
    prendas: conStock.length, modelos: new Set(conStock.map((p) => p.modelo)).size, unidades: suma(conStock, hayParaVender), reservadas: suma(prendas, (p) => p.talles.reduce((n, t) => n + t.reservadas, 0)),
    valen: suma(conStock, (p) => (p.precio ?? 0) * hayParaVender(p)), sinPrecio: suma(conStock.filter((p) => p.precio === null), hayParaVender),
    tipos: [...tipos].map(([tipo, unidades]) => ({ tipo, unidades })).sort((a, b) => b.unidades - a.unidades || a.tipo.localeCompare(b.tipo, 'es')),
    porCompletar: prendas.filter((p) => p.estado === 'borrador' && (hayParaVender(p) > 0 || p.talles.length === 0)).map((prenda) => ({ prenda, faltan: faltaParaPublicar({ ...prenda, fotos: prenda.foto ? [prenda.foto as never] : [] }, false) })),
  };
}
