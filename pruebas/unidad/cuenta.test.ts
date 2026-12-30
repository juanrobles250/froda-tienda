// La cuenta de una clienta: lo que se muestra antes de guardar tiene que ser lo que después anota la base (R27). Los importes son inventados.
import { describe, expect, it } from 'vitest';
import { cuentaEscrita, leerVenta, ventaEscrita, ventaVacia, type VentaEscrita } from '../../app/aplicacion/leer-venta.ts';
import { loQueDebe, loQueTieneAFavor, repartir } from '../../app/dominio/cuenta.ts';
import { planilla } from '../../app/dominio/exportar.ts';

const con = (...saldos: (number | null)[]) => saldos.map((saldo, i) => ({ id: i, saldo }));

describe('R27 · lo que debe y lo que tiene a favor', () => {
  it('se cuentan por separado: la plata no pasa sola de una venta a la otra', () => {
    const v = con(1000, -300, 0, null, 500, -200);
    expect([loQueDebe(v), loQueTieneAFavor(v)]).toEqual([1500, 500]);
    expect([loQueDebe([]), loQueTieneAFavor([])]).toEqual([0, 0]);
  });

  it('un pago cubre primero lo más viejo y nunca reparte de más', () => {
    const reparto = (monto: number) => repartir(con(1000, -300, 500, 200), monto).map((r) => [r.venta.id, r.va, r.queda]);
    expect(reparto(0)).toEqual([[0, 0, 1000], [2, 0, 500], [3, 0, 200]]);
    expect(reparto(400)).toEqual([[0, 400, 600], [2, 0, 500], [3, 0, 200]]);
    expect(reparto(1200)).toEqual([[0, 1000, 0], [2, 200, 300], [3, 0, 200]]);
    expect(reparto(1700)).toEqual([[0, 1000, 0], [2, 500, 0], [3, 200, 0]]);
    for (let monto = 0; monto <= 1700; monto += 100) expect(reparto(monto).reduce((n, [, va]) => n + va!, 0)).toBe(monto);
  });
});

describe('R27 · una venta que se paga con lo que tenía a favor', () => {
  const venta = (c: Partial<VentaEscrita> = {}): VentaEscrita => ({ ...ventaVacia('i'), ficha: 'f1', lineas: [{ talle: 'a', precio: '50.000' }], pagos: [{ medio: 'efectivo', monto: null }], ...c });
  const leida = (c: Partial<VentaEscrita> = {}) => { const r = leerVenta(venta(c), '2026-12-24'); if ('errores' in r) throw new Error(JSON.stringify(r.errores)); return r.venta; };

  it('lo que falta se acomoda solo: paga menos, o no paga nada', () => {
    expect(cuentaEscrita(venta({ aFavor: 2_000_000 }))).toMatchObject({ total: 5_000_000, aFavor: 2_000_000, pagos: [3_000_000], cobrado: 5_000_000, saldo: 0 });
    expect(leida({ aFavor: 2_000_000 })).toMatchObject({ aFavor: 2_000_000, pagos: [{ medio: 'efectivo', monto: 3_000_000 }] });
    // Alcanza para todo: usa solo lo que hace falta y del otro medio no se anota nada.
    expect(leida({ aFavor: 9_000_000 })).toMatchObject({ aFavor: 5_000_000, pagos: [] });
    expect(leida({ aFavor: 9_000_000, pagos: [] })).toMatchObject({ aFavor: 5_000_000, pagos: [] });
  });

  it('si queda debiendo, el resto es lo que falta después de usarlo', () => {
    expect(cuentaEscrita(venta({ aFavor: 2_000_000, pagos: [] }))).toMatchObject({ cobrado: 2_000_000, saldo: 3_000_000 });
    expect(leida({ aFavor: 2_000_000, pagos: [{ medio: 'efectivo', monto: '10.000' }] })).toMatchObject({ aFavor: 2_000_000, pagos: [{ monto: 1_000_000 }] });
  });

  it('cobrar de más contando lo que tenía a favor no se deja', () => {
    const r = leerVenta(venta({ aFavor: 2_000_000, pagos: [{ medio: 'efectivo', monto: '40.000' }] }), '2026-12-24');
    expect('errores' in r && Object.keys(r.errores)).toEqual(['monto-0']);
  });

  it('un monto que no es un número no entra', () => {
    for (const aFavor of ['5000', -3, 1.5, Number.MAX_VALUE, null, undefined]) expect(ventaEscrita({ aFavor }).aFavor).toBe(0);
    expect(ventaEscrita({ aFavor: 5000 }).aFavor).toBe(5000);
  });
});

it('R22 y R27 · en la planilla de cobros, lo que pasó de una venta a otra va sin medio', () => {
  const filas = [['2026-12-24', 'usado', 1001, 'Ana', -500_000, null, ''], ['2026-12-24', 'aplicado', 1002, 'Ana', 500_000, null, '']];
  expect(planilla('cobros', filas).split('\r\n').slice(1, 3)).toEqual(['2026-12-24;Usado en otra venta;1001;Ana;-5000,00;;', '2026-12-24;Con saldo a favor;1002;Ana;5000,00;;']);
});
