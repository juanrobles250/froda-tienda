import { useCallback, useEffect, useState } from 'react';
import { ventaEscrita, ventaVacia, type VentaEscrita } from '../aplicacion/leer-venta.ts';
import type { Foto } from '../dominio/prenda.ts';
import { nuevoId } from './intento.ts';

export interface LineaPuesta { talle: string; precio: string; nombre: string; color: string; nombreTalle: string | null; foto: Foto | null }
export interface Borrador extends Omit<VentaEscrita, 'lineas'> {
  lineas: LineaPuesta[];
  /** Todavía no se dijo cómo paga: no es lo mismo que "todavía no pagó". */
  sinElegirPago: boolean;
  /** La ficha de la clienta que usa lo que tiene a favor. Cuánto es lo dice siempre la base, no lo guardado acá. */
  usaAFavor: string;
}
const LLAVE = 'froda-venta';
const vacio = (intento: string): Borrador => ({ ...ventaVacia(intento), lineas: [], sinElegirPago: true, usaAFavor: '' });

function guardado(): Borrador | null {
  try {
    const x = JSON.parse(sessionStorage.getItem(LLAVE) ?? 'null') as Borrador | null;
    if (!x?.intento || !x.lineas?.length) return null;
    const v = ventaEscrita(x);
    return { ...v, sinElegirPago: !!x.sinElegirPago, usaAFavor: String(x.usaAFavor ?? ''), lineas: x.lineas.map((l, i) => ({ ...v.lineas[i]!, nombre: String(l.nombre), color: String(l.color), nombreTalle: l.nombreTalle ?? null, foto: l.foto ?? null })) };
  } catch { return null; }
}
export const olvidarVenta = (): void => { try { sessionStorage.removeItem(LLAVE); } catch { /* Sin permiso para guardar, no había nada. */ } };

/** La venta que se está cargando. Si la página se recarga, sigue donde estaba; los datos de la clienta no se guardan en el teléfono. */
export function useBorrador(): [Borrador, (c: Partial<Borrador> | ((b: Borrador) => Partial<Borrador>)) => void, () => void] {
  const [b, setB] = useState<Borrador>(() => vacio(''));
  useEffect(() => setB(guardado() ?? vacio(nuevoId())), []);
  useEffect(() => {
    if (!b.intento) return; // Todavía no se leyó lo guardado.
    if (!b.lineas.length) { olvidarVenta(); return; }
    const { nombre, telefono, instagram, direccion, ...queda } = b;
    try { sessionStorage.setItem(LLAVE, JSON.stringify(queda)); } catch { /* Lleno o sin permiso: sigue en la pantalla. */ }
  }, [b]);
  const cambiar = useCallback((c: Partial<Borrador> | ((b: Borrador) => Partial<Borrador>)) => setB((antes) => ({ ...antes, ...(typeof c === 'function' ? c(antes) : c) })), []);
  const vaciar = useCallback(() => setB(vacio(nuevoId())), []);
  return [b, cambiar, vaciar];
}
