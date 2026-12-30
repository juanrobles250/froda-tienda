import { sumar, type Monto } from './dinero.ts';
import type { Entrega, Pago } from './pedido.ts';

export interface Zona { id: string; nombre: string; precio: Monto; plazo: string }
export interface Ajustes {
  modoPrueba: boolean; /** Cerrada, la ve solo el equipo. */ abierta: boolean; reservaMinutos: number; reservaEfectivoMinutos: number | null; maxPrendas: number;
  transferencia: boolean; efectivo: boolean; retiro: boolean; retiroDireccion: string; retiroHorario: string;
  coordinar: boolean; whatsapp: string; instagram: string; cambiosTexto: string;
  atencionArea: string; atencionHorario: string; atencionMail: string; zonas: Zona[];
  /** El equipo cargó horarios: la tienda ofrece citas en el showroom. */
  citas: boolean;
}

export function entregasPosibles(a: Ajustes): Entrega[] {
  return [a.retiro && 'retiro', a.zonas.length > 0 && 'zona', a.coordinar && 'coordinar'].filter((x): x is Entrega => !!x);
}

/** El efectivo es para quien retira en el showroom. */
export function pagosPosibles(a: Ajustes, entrega: Entrega): Pago[] {
  return [a.transferencia && 'transferencia', a.efectivo && entrega === 'retiro' && 'efectivo'].filter((x): x is Pago => !!x);
}

export const minutosDeReserva = (a: Ajustes, pago: Pago): number =>
  pago === 'efectivo' ? a.reservaEfectivoMinutos ?? a.reservaMinutos : a.reservaMinutos;

/** Lo que cuesta el envío: cero si retira, el de la zona, o "a coordinar" (que no entra en el total). */
export function costoDeEnvio(entrega: Entrega, zona: Zona | undefined): Monto | 'a_coordinar' {
  if (entrega === 'retiro') return 0;
  if (entrega === 'coordinar') return 'a_coordinar';
  return zona?.precio ?? null;
}
export const totalDe = (subtotal: Monto, envio: Monto | 'a_coordinar'): Monto =>
  envio === 'a_coordinar' ? subtotal : sumar([subtotal, envio]);
