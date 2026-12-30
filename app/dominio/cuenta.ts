// La cuenta de una clienta: lo que debe y lo que tiene a favor, venta por venta. Los importes, en centavos.
export interface ConSaldo { saldo: number | null }

const suma = (n: number[]) => n.reduce((a, b) => a + b, 0);
/** Lo que debe se cuenta aparte de lo que tiene a favor: son ventas distintas, y la plata no pasa sola de una a la otra. */
export const loQueDebe = (ventas: ConSaldo[]): number => suma(ventas.map((v) => Math.max(0, v.saldo ?? 0)));
export const loQueTieneAFavor = (ventas: ConSaldo[]): number => suma(ventas.map((v) => Math.max(0, -(v.saldo ?? 0))));

/** A qué compras va un pago: cubre lo que debe desde la más vieja, que es como vienen. La base hace la misma cuenta y es la que manda: acá sirve para mostrarla antes de guardar. */
export function repartir<T extends ConSaldo>(ventas: T[], monto: number): { venta: T; va: number; queda: number }[] {
  let resta = monto;
  return ventas.filter((v) => (v.saldo ?? 0) > 0).map((venta) => {
    const va = Math.min(resta, venta.saldo!);
    resta -= va;
    return { venta, va, queda: venta.saldo! - va };
  });
}

/** Qué fue cada cosa que pasó en la cuenta. */
export type TipoEnLaCuenta = 'compra' | 'reserva' | 'cambio' | 'correccion' | 'cancelado' | 'vencido' | 'pago' | 'devolucion' | 'uso';
