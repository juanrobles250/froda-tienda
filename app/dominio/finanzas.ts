import type { Viaje } from './prenda.ts';

/** `usado` y `aplicado` son lo que pasó de una venta a otra de la misma clienta. No mueven la caja. */
export type TipoDePago = 'sena' | 'saldo' | 'total' | 'reintegro' | 'usado' | 'aplicado' | 'otro';
export type TipoDeMovimiento = TipoDePago | 'gasto' | 'retiro' | 'aporte' | 'ajuste';
export const NOMBRE_MOVIMIENTO: Record<TipoDeMovimiento, string> = {
  sena: 'Seña', saldo: 'Saldo', total: 'Pago', reintegro: 'Devolución', usado: 'Usado en otra venta', aplicado: 'Con saldo a favor', otro: 'Ingreso', gasto: 'Gasto', retiro: 'Retiro', aporte: 'Aporte', ajuste: 'Ajuste',
};

/** Las que ya usaban en el sistema anterior. Se puede escribir otra. */
export const CATEGORIAS_DE_GASTO = ['Mercadería', 'Viajes de compra', 'Envíos', 'Packaging', 'Alquiler', 'Servicios', 'Publicidad', 'Impuestos', 'Otros'];

/** Las prendas de un mismo viaje. Los importes, en centavos. */
export interface Compra {
  viaje: Viaje | null; prendas: number; unidades: number; libres: number; reservadas: number; vendidas: number;
  invertido: number; sinCosto: number; aPrecio: number; conPrecio: number; stockACosto: number; stockAPrecio: number; libresConPrecio: number; recuperado: number; reservado: number;
}

export function sumarCompras(compras: Compra[]): Omit<Compra, 'viaje'> {
  const total = { prendas: 0, unidades: 0, libres: 0, reservadas: 0, vendidas: 0, invertido: 0, sinCosto: 0, aPrecio: 0, conPrecio: 0, stockACosto: 0, stockAPrecio: 0, libresConPrecio: 0, recuperado: 0, reservado: 0 };
  for (const c of compras) for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += c[k];
  return total;
}

export interface Recupero {
  /** Lo que falta para recuperar lo invertido, contando solo lo vendido, y contando también lo reservado. */
  faltan: number; faltanConReservas: number; porcentaje: number;
  /** Cuántas prendas hay que vender en total para recuperarlo, y cuántas más de las que quedan. */
  puntoRecupero: number | null; prendasParaRecuperar: number | null;
  /** Si vendiendo todo lo que queda alcanza. */
  alcanza: boolean;
}
export function recuperoDe(c: Omit<Compra, 'viaje'>): Recupero {
  const faltan = Math.max(0, c.invertido - c.recuperado);
  const faltanConReservas = Math.max(0, c.invertido - c.recuperado - c.reservado);
  const cuantas = (monto: number, valor: number, unidades: number) => (monto === 0 ? 0 : valor > 0 && unidades > 0 ? Math.ceil(monto / (valor / unidades)) : null);
  return {
    faltan, faltanConReservas, porcentaje: porciento(c.recuperado, c.invertido),
    puntoRecupero: cuantas(c.invertido, c.aPrecio, c.conPrecio), prendasParaRecuperar: cuantas(faltanConReservas, c.stockAPrecio, c.libresConPrecio),
    alcanza: faltanConReservas <= c.stockAPrecio,
  };
}

/** Qué parte es, de 0 a 100 y sin decimales. Sin total, cero. */
export const porciento = (parte: number, total: number): number => (total > 0 ? Math.round((parte / total) * 100) : 0);

/** Hasta dónde llega un gráfico y qué marcas lleva: números redondos, tres como mucho además del cero. */
export function escala(maximo: number): { tope: number; marcas: number[] } {
  if (maximo <= 0) return { tope: 1, marcas: [0] };
  const base = 10 ** Math.floor(Math.log10(maximo / 2));
  const paso = [1, 2, 2.5, 5, 10].map((n) => n * base).find((p) => p * 3 >= maximo)!;
  const cuantas = Math.ceil(maximo / paso);
  return { tope: paso * cuantas, marcas: Array.from({ length: cuantas + 1 }, (_, i) => i * paso) };
}
