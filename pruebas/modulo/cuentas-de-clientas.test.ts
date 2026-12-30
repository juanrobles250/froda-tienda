// R27 y R28: lo que cada clienta debe o tiene a favor, y quiénes crearon su cuenta en la tienda.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { MovimientoDeCuenta, VentaNueva } from '../../app/aplicacion/puertos-panel.ts';
import { loQueDebe, loQueTieneAFavor, repartir } from '../../app/dominio/cuenta.ts';
import { PLANILLAS } from '../../app/dominio/exportar.ts';
import { hoy, sumarDias } from '../../app/dominio/plazo.ts';
import { noCoinciden } from './controles.ts';
import { CUALQUIERA, equipoDe, falla, PRECIO } from './equipo.ts';
import { motivo, mundoLocal, type Mundo } from './preparar.ts';

let m: Mundo, e: Awaited<ReturnType<typeof equipoDe>>, telefono = 3_814_100_000;
const HOY = hoy(Date.now());
beforeAll(async () => { m = await mundoLocal(); e = await equipoDe(m); });
afterEach(async () => { await m.hora(null); expect(await noCoinciden(m.conexion)).toEqual({}); });
afterAll(() => m.cerrar());

/** Una clienta con su ficha y nada más. */
const clienta = async (nombre = 'Lucía Prueba', c: object = {}) =>
  (await e.panel.guardarClienta({ id: null, nueva: null, version: null, nombre, telefono: String(telefono++), mail: '', instagram: '', localidad: '', talles: '', notas: '', aceptaDatos: true, ...c })).id;
/** Le vende una prenda de `precio` y cobra `paga`. */
const vender = async (ficha: string | null, precio: number, paga: number, c: Partial<VentaNueva> = {}) => {
  const p = await m.prenda({ precio });
  const { id } = await e.panel.registrar(e.venta(p.talles, { ficha, lineas: [{ talle: p.talles[0]!, precio }], pagos: paga ? [{ monto: paga, medio: e.efectivo }] : [], ...c }));
  return { id, talle: p.talles[0]!, prenda: p.id };
};
/** Una venta que le deja `monto` a favor: la compró, la pagó y se canceló sin devolverle. */
const conAFavor = async (ficha: string, monto: number, c: Partial<VentaNueva> = {}) => { const v = await vender(ficha, monto, monto, c); await e.cancelar(v.id); return v.id; };
const cuenta = async (f: string) => (await e.panel.cuenta(f))!;
const saldos = async (f: string) => { const { ventas } = await cuenta(f); return { debe: loQueDebe(ventas), aFavor: loQueTieneAFavor(ventas) }; };
const cobrar = async (ficha: string, monto: number, c: object = {}) => e.panel.cobrarCuenta({ intento: randomUUID(), ficha, monto, medio: e.efectivo, fecha: null, debe: (await saldos(ficha)).debe, ...c });
const usar = async (ficha: string, c: object = {}) => e.panel.usarAFavor({ intento: randomUUID(), ficha, ...(await saldos(ficha)), ...c });
const usarEn = async (venta: string, c: object = {}) => { const v = await e.vista(venta); return e.panel.usarAFavor({ intento: randomUUID(), venta, debe: v.saldo!, aFavor: v.aFavor, ...c }); };
const saldo = async (id: string) => (await e.vista(id)).saldo;
/** Lo último que quedó en la cuenta tiene que ser lo que debe menos lo que tiene a favor, y cada renglón, el anterior más lo que movió. */
const cierra = async (f: string): Promise<MovimientoDeCuenta[]> => {
  const { movimientos: l, ventas } = await cuenta(f);
  expect(l[0]?.queda ?? 0).toBe(loQueDebe(ventas) - loQueTieneAFavor(ventas));
  l.forEach((x, i) => expect(x.queda).toBe((l[i + 1]?.queda ?? 0) + x.mueve));
  return l;
};
const contado = (l: MovimientoDeCuenta[]) => [...l].reverse().map((x) => [x.tipo, x.importe, x.queda]);

describe('R27 · lo que queda debiendo tiene nombre', () => {
  it('una venta no puede quedar debiendo, ni una reserva hacerse, sin decir de quién es', async () => {
    const p = await m.prenda();
    const sin = (c: Partial<VentaNueva>) => motivo(e.panel.registrar(e.venta(p.talles, { clienta: null, ...c })));
    expect(await sin({ pagos: [] })).toBe('falta_clienta');
    expect(await sin({ pagos: [{ monto: PRECIO - 1, medio: e.efectivo }] })).toBe('falta_clienta');
    expect(await sin({ entrega: 'retira', pagos: [] })).toBe('falta_clienta');
    // No quedó nada a medio hacer: la prenda sigue libre, y paga entera no hace falta el nombre.
    expect(await e.libres(p.id)).toEqual([1]);
    expect(await sin({})).toBe('ok');
  });

  it('tampoco al cambiar una prenda, cancelar o corregir una venta que no tenía clienta; resuelta en el momento, sí', async () => {
    const [cara, barata] = [await m.prenda({ precio: 6_000_000 }), await m.prenda({ precio: 3_000_000 })];
    const { id } = await vender(null, PRECIO, PRECIO);
    const linea = (await e.vista(id)).lineas[0]!.id;
    const por = (g: { talles: string[] }, precio: number) => ({ devueltas: [{ linea, como: 'vuelve' as const }], nuevas: [{ talle: g.talles[0]!, precio }] });
    expect(await motivo(e.cambiar(id, por(cara, 6_000_000)))).toBe('falta_clienta');
    expect(await motivo(e.cambiar(id, por(barata, 3_000_000)))).toBe('falta_clienta');
    expect(await motivo(e.cancelar(id))).toBe('falta_clienta');
    expect(await motivo(e.corregir(id, { descuento: 1_000 }))).toBe('falta_clienta');
    expect(await e.vista(id)).toMatchObject({ estado: 'entregado', total: PRECIO, saldo: 0 });
    // Con la plata resuelta o con el nombre puesto, sí.
    await e.cambiar(id, { ...por(barata, 3_000_000), reintegro: { monto: 1_500_000, medio: e.efectivo } });
    await e.corregir(id, { descuento: 1_000, clienta: CUALQUIERA });
    expect(await saldo(id)).toBe(-1_000);
    // Y ya no se le puede sacar.
    expect(await motivo(e.corregir(id, { ficha: null }))).toBe('falta_clienta');
  });
});

describe('R27 · la cuenta de una clienta', () => {
  it('junta lo que debe y lo que tiene a favor, con los mismos números que Hoy y que la lista', async () => {
    const [ana, eva] = [await clienta('Ana Cuenta'), await clienta('Eva Cuenta')];
    await vender(ana, 3_000_000, 1_000_000, { fecha: sumarDias(HOY, -9) });
    await vender(ana, 1_500_000, 0, { fecha: sumarDias(HOY, -2) });
    await conAFavor(ana, 700_000);
    await vender(eva, 2_000_000, 2_000_000);
    const suya = async (l: 'deben' | 'aFavor', id: string) => (await e.panel.cuentas())[l].find((x) => x.id === id);
    expect(await suya('deben', ana)).toEqual({ id: ana, nombre: 'Ana Cuenta', monto: 3_500_000, compras: 2, desde: sumarDias(HOY, -9) });
    expect(await suya('aFavor', ana)).toMatchObject({ monto: 700_000, compras: 1 });
    expect([await suya('deben', eva), await suya('aFavor', eva)]).toEqual([undefined, undefined]);
    expect(await e.panel.clienta(ana)).toMatchObject({ debe: 3_500_000, aFavor: 700_000 });
    expect((await e.panel.clientas()).find((c) => c.id === ana)).toMatchObject({ debe: 3_500_000, aFavor: 700_000 });
    expect((await e.panel.clientas()).find((c) => c.id === eva)).toMatchObject({ debe: 0, aFavor: 0 });
    // Los totales de la sección son los de Hoy.
    const [c, h] = [await e.panel.cuentas(), await e.panel.hoy()];
    expect(c.deben.reduce((n, x) => n + x.monto, 0) + loQueDebe(c.sinClienta)).toBe(loQueDebe(h.porCobrar));
    expect(c.aFavor.reduce((n, x) => n + x.monto, 0) + loQueTieneAFavor(c.sinClienta)).toBe(loQueTieneAFavor(h.aFavor));
    await cierra(ana);
  });

  it('una reserva de la web que nadie pagó no es una deuda; con una parte paga, sí', async () => {
    const f = await clienta('Rocío Cuenta', { mail: 'rocio@prueba.test' });
    const p = await m.prenda();
    const o = await e.enLaWeb(p.talles, { mail: 'rocio@prueba.test', nombre: 'Rocío Cuenta' });
    const id = await e.idWeb(o.numero);
    expect((await cuenta(f)).ventas).toEqual([]);
    await e.cobrar(id, 1_000_000);
    expect((await cuenta(f)).ventas).toMatchObject([{ id, saldo: PRECIO - 1_000_000 }]);
    expect(contado(await cierra(f))).toEqual([['reserva', PRECIO, PRECIO], ['pago', 1_000_000, PRECIO - 1_000_000]]);
  });

  it('muestra todo lo que pasó y cómo quedaba después de cada cosa', async () => {
    const f = await clienta('Nora Cuenta');
    const dia = async (n: number) => m.hora(new Date(`${sumarDias(HOY, -n)}T15:00:00Z`));
    const [barata, cara] = [await m.prenda({ precio: 3_000_000 }), await m.prenda({ precio: 5_000_000 })];
    await dia(20); const { id } = await vender(f, PRECIO, 1_000_000);
    await dia(15); await e.cobrar(id, 3_500_000);
    await dia(10); await e.cambiar(id, { devueltas: [{ linea: (await e.vista(id)).lineas[0]!.id, como: 'vuelve' }], nuevas: [{ talle: barata.talles[0]!, precio: 3_000_000 }] });
    await dia(8); await e.cobrar(id, 500_000, { reintegro: true });
    await dia(6); await e.corregir(id, { descuento: 200_000 });
    await dia(4); await e.cambiar(id, { nuevas: [{ talle: cara.talles[0]!, precio: 5_000_000 }] });
    await dia(2); await e.cancelar(id);
    const l = await cierra(f);
    expect(contado(l)).toEqual([
      ['compra', PRECIO, PRECIO], ['pago', 1_000_000, 3_500_000], ['pago', 3_500_000, 0], ['cambio', 1_500_000, -1_500_000], ['devolucion', 500_000, -1_000_000],
      ['correccion', 200_000, -1_200_000], ['cambio', 5_000_000, 3_800_000], ['cancelado', 7_800_000, -4_000_000]]);
    expect(l.map((x) => x.fecha)).toEqual([2, 4, 6, 8, 10, 15, 20, 20].map((n) => sumarDias(HOY, -n)));
    // La compra dice qué se llevó ese día, no lo que tiene ahora.
    expect(l.at(-1)).toMatchObject({ tipo: 'compra', detalle: 'Vestido de prueba', quien: null });
    expect(l.find((x) => x.tipo === 'pago')).toMatchObject({ medio: 'Efectivo', quien: 'Equipo', ventas: [{ id }] });
  });

  it('una reserva que venció sale de la cuenta; si el pago llegó tarde y ya no estaba la prenda, queda a favor', async () => {
    const f = await clienta('Vera Cuenta');
    const { id, talle } = await vender(f, PRECIO, 0, { entrega: 'retira', hasta: HOY });
    expect((await saldos(f)).debe).toBe(PRECIO);
    await m.hora(new Date(Date.now() + 2 * 86_400_000));
    expect((await cuenta(f)).ventas).toEqual([]);
    await e.panel.registrar(e.venta([talle])); // Se la llevó otra.
    expect((await falla(e.cobrar(id, PRECIO)))!.motivo).toBe('vencido_ocupado');
    await e.cobrar(id, PRECIO, { aFavor: true });
    expect(await saldos(f)).toEqual({ debe: 0, aFavor: PRECIO });
    expect(contado(await cierra(f))).toEqual([['reserva', PRECIO, PRECIO], ['vencido', PRECIO, 0], ['pago', PRECIO, -PRECIO]]);
  });

  it('dejó una seña y se la llevó otro día: la reserva queda con la fecha de la seña, y la venta con la del día en que se concretó', async () => {
    const f = await clienta('Lía Cuenta');
    const { id } = await vender(f, PRECIO, 1_000_000, { entrega: 'retira' });
    const manana = sumarDias(HOY, 1);
    await m.hora(new Date(Date.now() + 86_400_000));
    await e.panel.avanzar(id, 'entregado', true);
    expect((await cuenta(f)).ventas).toMatchObject([{ id, fecha: manana, saldo: PRECIO - 1_000_000 }]);
    expect((await cuenta(f)).movimientos.map((x) => [x.tipo, x.fecha])).toEqual([['pago', HOY], ['reserva', HOY]]);
    expect((await e.panel.cuentas()).deben.find((c) => c.id === f)).toMatchObject({ compras: 1, desde: manana });
  });

  it('si a una venta sin nombre se le quita un pago mal cargado, queda aparte y a la vista hasta que se le pone', async () => {
    const p = await m.prenda();
    const { id } = await e.panel.registrar(e.venta(p.talles, { clienta: null }));
    const suya = async () => (await e.panel.cuentas()).sinClienta.find((v) => v.id === id);
    expect(await suya()).toBeUndefined();
    await e.panel.quitarPago((await e.vista(id)).pagos[0]!.id);
    expect(await suya()).toMatchObject({ saldo: PRECIO, nombre: '' });
    await e.corregir(id, { clienta: { nombre: 'Irma Cuenta', telefono: '', instagram: '', aceptaDatos: false } });
    expect(await suya()).toBeUndefined();
    expect((await e.panel.cuentas()).deben.find((c) => c.nombre === 'Irma Cuenta')).toMatchObject({ monto: PRECIO, compras: 1 });
  });

  it('la planilla de clientas dice de cada una lo mismo que la lista', async () => {
    const titulos = PLANILLAS.clientas.columnas.map(([t]) => t), lista = await e.panel.clientas();
    const filas = (await e.panel.exportar('clientas')).map((f) => ({ telefono: f[titulos.indexOf('Teléfono')], debe: f[titulos.indexOf('Debe')], aFavor: f[titulos.indexOf('A favor')] }));
    const conPlata = lista.filter((c) => c.telefono && (c.debe || c.aFavor));
    expect(conPlata.length).toBeGreaterThan(3);
    for (const c of conPlata) expect(filas.find((f) => f.telefono === c.telefono), c.nombre).toEqual({ telefono: c.telefono, debe: c.debe, aFavor: c.aFavor });
    expect(filas).toHaveLength(lista.length);
  });

  it('una clienta que no existe no tiene cuenta', async () => { expect(await e.panel.cuenta(randomUUID())).toBeNull(); });
});

describe('R27 · cobrar la cuenta', () => {
  it('va de la compra más vieja a la más nueva, y en cada una queda el pago', async () => {
    const f = await clienta();
    const [nueva, vieja, medio] = [await vender(f, 2_000_000, 0, { fecha: sumarDias(HOY, -1) }), await vender(f, 1_000_000, 0, { fecha: sumarDias(HOY, -30) }), await vender(f, 3_000_000, 500_000, { fecha: sumarDias(HOY, -10) })];
    const antes = await e.hayEn(e.efectivo);
    await cobrar(f, 1_800_000);
    expect([await saldo(vieja.id), await saldo(medio.id), await saldo(nueva.id)]).toEqual([0, 1_700_000, 2_000_000]);
    expect(await e.hayEn(e.efectivo) - antes).toBe(1_800_000);
    // En la cuenta es un solo pago, y cada venta dice con cuál se anotó junto.
    const l = await cierra(f);
    expect(l[0]).toMatchObject({ tipo: 'pago', importe: 1_800_000, mueve: -1_800_000, ventas: [{ id: vieja.id }, { id: medio.id }] });
    expect((await e.vista(vieja.id)).pagos.at(-1)).toMatchObject({ monto: 1_000_000, con: [{ id: medio.id, monto: 800_000 }] });
    // Lo que falta, de una vez.
    await cobrar(f, 3_700_000);
    expect(await saldos(f)).toEqual({ debe: 0, aFavor: 0 });
  });

  it('la pantalla dice antes a qué compras va, y es lo mismo que hace la base', async () => {
    const f = await clienta(), azar = (n: number) => 1 + Math.floor(Math.random() * n);
    for (let i = 0; i < 4; i++) await vender(f, 100_000 * azar(9), 0, { fecha: sumarDias(HOY, -azar(60)) });
    for (let vuelta = 0; vuelta < 4; vuelta++) {
      const { ventas } = await cuenta(f), debe = loQueDebe(ventas);
      if (!debe) break;
      const monto = Math.min(debe, 100_000 * azar(12) + azar(99)), plan = repartir(ventas, monto);
      expect(plan.reduce((n, x) => n + x.va, 0)).toBe(monto);
      await cobrar(f, monto);
      for (const x of plan) expect([x.venta.id, await saldo(x.venta.id)]).toEqual([x.venta.id, x.queda]);
    }
    await cierra(f);
  });

  it('un pago por una sola compra no se anota como compartido', async () => {
    const f = await clienta();
    const { id } = await vender(f, 1_000_000, 0);
    await cobrar(f, 400_000);
    expect((await e.vista(id)).pagos).toMatchObject([{ monto: 400_000, con: [] }]);
  });

  it('nunca de más, ni sobre algo que cambió, ni dos veces por el mismo toque', async () => {
    const f = await clienta();
    const { id } = await vender(f, 1_000_000, 0);
    await vender(f, 500_000, 0);
    expect(await falla(cobrar(f, 1_500_001))).toMatchObject({ motivo: 'cobro_de_mas', detalle: 1_500_000 });
    expect(await motivo(cobrar(f, 0))).toBe('datos_incompletos');
    expect(await motivo(cobrar(f, 100, { medio: randomUUID() }))).toBe('medio_no_disponible');
    expect(await motivo(cobrar(f, 100, { fecha: sumarDias(HOY, 1) }))).toBe('fecha_invalida');
    const c = { intento: randomUUID(), ficha: f, monto: 1_200_000, medio: e.efectivo, fecha: null, debe: 1_500_000 };
    await e.panel.cobrarCuenta(c); await e.panel.cobrarCuenta(c);
    expect(await saldos(f)).toEqual({ debe: 300_000, aFavor: 0 });
    // La otra tenía la cuenta abierta de antes, con la misma transferencia para anotar.
    expect(await motivo(e.panel.cobrarCuenta({ ...c, intento: randomUUID(), monto: 300_000 }))).toBe('cambio_en_el_medio');
    expect(await saldo(id)).toBe(0);
    expect(await motivo(cobrar(await clienta(), 100))).toBe('cobro_de_mas');
  });

  it('termina de pagar una reserva: pasa a pagada, con la fecha del pago', async () => {
    const f = await clienta();
    const { id } = await vender(f, PRECIO, 1_000_000, { entrega: 'retira' });
    await cobrar(f, PRECIO - 1_000_000, { fecha: sumarDias(HOY, -1) });
    expect(await e.vista(id)).toMatchObject({ estado: 'pagado', saldo: 0, fecha: sumarDias(HOY, -1) });
  });

  it('si estaba mal cargado, se quita de todas las compras a la vez', async () => {
    const f = await clienta();
    const [a, b] = [await vender(f, 1_000_000, 0), await vender(f, 1_000_000, 0, { entrega: 'retira' })];
    const antes = await e.hayEn(e.efectivo);
    await cobrar(f, 2_000_000);
    expect(await e.vista(b.id)).toMatchObject({ estado: 'pagado' });
    await e.panel.quitarPago((await e.vista(b.id)).pagos[0]!.id);
    expect([await e.vista(a.id), await e.vista(b.id)]).toMatchObject([{ estado: 'entregado', saldo: 1_000_000, pagos: [] }, { estado: 'reservado', saldo: 1_000_000, pagos: [] }]);
    expect(await e.hayEn(e.efectivo)).toBe(antes);
    expect(contado(await cierra(f)).map(([t]) => t)).toEqual(['compra', 'reserva']);
    // Desde su cuenta, donde es un solo renglón, se quita igual.
    await cobrar(f, 1_500_000);
    const [ultimo] = (await cuenta(f)).movimientos;
    expect(ultimo).toMatchObject({ tipo: 'pago', importe: 1_500_000, ventas: [{ id: a.id, monto: 1_000_000 }, { id: b.id, monto: 500_000 }] });
    await e.panel.quitarPago(ultimo!.id.slice(1));
    expect([await saldos(f), await e.hayEn(e.efectivo)]).toEqual([{ debe: 2_000_000, aFavor: 0 }, antes]);
    // Y lo que usó de otra compra vuelve a quedarle a favor.
    await conAFavor(f, 700_000); await usar(f);
    expect(await saldos(f)).toEqual({ debe: 1_300_000, aFavor: 0 });
    await e.panel.quitarPago((await cuenta(f)).movimientos.find((x) => x.tipo === 'uso')!.id.slice(1));
    expect(await saldos(f)).toEqual({ debe: 2_000_000, aFavor: 700_000 });
    expect(await motivo(e.panel.quitarPago(ultimo!.id.slice(1)))).not.toBe('ok');
  });
});

describe('R27 · usar lo que tiene a favor', () => {
  it('paga lo que debe desde la compra más vieja, sin mover la caja ni los ingresos', async () => {
    const f = await clienta();
    const favor = await conAFavor(f, 1_500_000, { fecha: sumarDias(HOY, -40) });
    const [vieja, nueva] = [await vender(f, 1_000_000, 0, { fecha: sumarDias(HOY, -20) }), await vender(f, 2_000_000, 0)];
    const plata = async () => [await e.hayEn(e.efectivo), (await e.panel.finanzas(HOY.slice(0, 7))).ingresos, (await e.panel.caja(500)).movimientos.length];
    const antes = await plata();
    await usar(f);
    expect(await plata()).toEqual(antes);
    expect([await saldo(favor), await saldo(vieja.id), await saldo(nueva.id)]).toEqual([0, 0, 1_500_000]);
    expect((await e.vista(vieja.id)).pagos).toMatchObject([{ tipo: 'aplicado', monto: 1_000_000, neto: 1_000_000, medio: null, con: [{ id: favor, monto: 1_500_000, dio: true }, { id: nueva.id, monto: 500_000, dio: false }] }]);
    expect((await e.vista(favor)).pagos.at(-1)).toMatchObject({ tipo: 'usado', monto: 1_500_000, neto: -1_500_000, medio: null, con: [{ id: vieja.id, monto: 1_000_000, dio: false }, { id: nueva.id, monto: 500_000, dio: false }] });
    // En la cuenta no cambia cuánto debe en total: pasa de un lado al otro. Se hizo de una vez, y es un solo renglón.
    const [uso, ...antesDeEso] = await cierra(f);
    expect(uso).toMatchObject({ tipo: 'uso', mueve: 0, importe: 1_500_000, queda: 1_500_000, ventas: [{ id: favor, monto: 1_500_000, dio: true }, { id: vieja.id, monto: 1_000_000, dio: false }, { id: nueva.id, monto: 500_000, dio: false }] });
    expect(antesDeEso.some((x) => x.tipo === 'uso')).toBe(false);
    // Y se deshace de una vez, se toque donde se toque.
    await e.panel.quitarPago((await e.vista(nueva.id)).pagos[0]!.id);
    expect([await saldo(favor), await saldo(vieja.id), await saldo(nueva.id), await plata()]).toEqual([-1_500_000, 1_000_000, 2_000_000, antes]);
  });

  it('desde una venta usa solo lo que hace falta ahí; lo demás sigue a favor', async () => {
    const f = await clienta();
    const [uno, dos] = [await conAFavor(f, 600_000), await conAFavor(f, 900_000)];
    const { id } = await vender(f, 1_000_000, 0, { entrega: 'retira' });
    expect(await e.vista(id)).toMatchObject({ aFavor: 1_500_000, saldo: 1_000_000 });
    await usarEn(id);
    expect(await e.vista(id)).toMatchObject({ estado: 'pagado', saldo: 0, aFavor: 500_000 });
    expect([await saldo(uno), await saldo(dos)]).toEqual([0, -500_000]);
    expect((await e.vista(id)).pagos).toMatchObject([{ tipo: 'aplicado', monto: 1_000_000, con: [{ id: uno, monto: 600_000, dio: true }, { id: dos, monto: 400_000, dio: true }] }]);
    expect(await motivo(usarEn(id))).toBe('cambio_en_el_medio'); // Ya no debe nada.
  });

  it('en una compra de la web que todavía no se pagó: queda paga, va a su ficha y le llega el mail', async () => {
    const f = await clienta('Olga Cuenta', { mail: 'olga@prueba.test' });
    await conAFavor(f, PRECIO);
    const p = await m.prenda();
    const id = await e.idWeb((await e.enLaWeb(p.talles, { mail: 'olga@prueba.test', nombre: 'Olga Cuenta' })).numero);
    expect(await e.vista(id)).toMatchObject({ aFavor: PRECIO, ficha: null });
    await usarEn(id);
    expect(await e.vista(id)).toMatchObject({ estado: 'pagado', saldo: 0, ficha: { id: f } });
    expect(await m.conexion.consultar(`select tipo from tienda.avisos where pedido_id = $1 and tipo = 'pagado'`, [id])).toHaveLength(1);
    await cierra(f);
  });

  it('al registrar una venta, se usa y lo que falta se paga con otro medio o queda debiendo', async () => {
    const f = await clienta();
    const favor = await conAFavor(f, 1_000_000);
    const p = await m.prenda();
    const { id } = await e.panel.registrar(e.venta(p.talles, { ficha: f, aFavor: 1_000_000, pagos: [{ monto: PRECIO - 1_000_000, medio: e.transferencia }] }));
    expect(await e.vista(id)).toMatchObject({ estado: 'entregado', saldo: 0, cobrado: PRECIO });
    expect(await saldo(favor)).toBe(0);
    // Con lo que tiene a favor de seña, una reserva no vence.
    const otra = await conAFavor(f, 200_000), g = await m.prenda();
    const r = await e.panel.registrar(e.venta(g.talles, { ficha: f, entrega: 'retira', aFavor: 200_000, pagos: [], hasta: HOY }));
    expect(await e.vista(r.id)).toMatchObject({ estado: 'reservado', venceEn: null, saldo: PRECIO - 200_000 });
    expect(await saldo(otra)).toBe(0);
    await cierra(f);
  });

  it('no se usa más de lo que hay, ni lo de otra, ni lo que ya no está', async () => {
    const [f, ajena] = [await clienta(), await clienta('Otra Cuenta')];
    await conAFavor(ajena, 5_000_000); await conAFavor(f, 500_000);
    const p = await m.prenda(), con = (c: Partial<VentaNueva>) => motivo(e.panel.registrar(e.venta(p.talles, { ficha: f, pagos: [], ...c })));
    expect(await con({ aFavor: 500_001 })).toBe('cambio_en_el_medio');
    expect(await con({ aFavor: PRECIO + 1 })).toBe('cobro_de_mas');
    expect(await con({ aFavor: -1 })).toBe('datos_incompletos');
    expect(await con({ aFavor: 100, ficha: null, clienta: CUALQUIERA })).toBe('datos_incompletos');
    expect(await e.libres(p.id)).toEqual([1]);
    const { id } = await vender(f, 300_000, 0);
    expect(await motivo(usarEn(id, { aFavor: 5_500_000 }))).toBe('cambio_en_el_medio');
    expect(await motivo(usarEn(id, { debe: 1 }))).toBe('cambio_en_el_medio');
    expect(await motivo(usar(ajena))).toBe('cambio_en_el_medio'); // No debe nada.
    const c = { intento: randomUUID(), ficha: f, debe: 300_000, aFavor: 500_000 };
    await e.panel.usarAFavor(c); await e.panel.usarAFavor(c);
    expect(await saldos(f)).toEqual({ debe: 0, aFavor: 200_000 });
    expect(await saldos(ajena)).toEqual({ debe: 0, aFavor: 5_000_000 });
  });

  it('se deshace entero: vuelve a favor y la otra vuelve a deber. Y lo usado no se puede quitar de donde salió', async () => {
    const f = await clienta();
    const favor = await conAFavor(f, 1_000_000);
    const { id } = await vender(f, 1_000_000, 0, { entrega: 'retira' });
    await usar(f);
    const suyo = (await e.vista(favor)).pagos;
    expect(await motivo(e.panel.quitarPago(suyo[0]!.id))).toBe('primero_el_reintegro'); // Lo que pagó en su momento.
    await e.panel.quitarPago(suyo[1]!.id);
    expect(await e.vista(id)).toMatchObject({ estado: 'reservado', saldo: 1_000_000, pagos: [] });
    expect(await saldos(f)).toEqual({ debe: 1_000_000, aFavor: 1_000_000 });
    await cierra(f);
  });

  it('si después se cancela lo que pagó así, esa plata vuelve a estar a favor', async () => {
    const f = await clienta();
    await conAFavor(f, 1_000_000);
    const { id } = await vender(f, 1_000_000, 0, { entrega: 'retira' });
    await usar(f);
    await e.cancelar(id);
    expect(await saldos(f)).toEqual({ debe: 0, aFavor: 1_000_000 });
    await e.cobrar(id, 1_000_000, { reintegro: true });
    expect(await saldos(f)).toEqual({ debe: 0, aFavor: 0 });
    await cierra(f);
  });

  it('una venta con un pago compartido no se pasa a nombre de otra', async () => {
    const [f, otra] = [await clienta(), await clienta('Otra Cuenta')];
    const [a, b] = [await vender(f, 1_000_000, 0), await vender(f, 1_000_000, 0)];
    await cobrar(f, 2_000_000);
    expect(await motivo(e.corregir(a.id, { ficha: otra }))).toBe('pago_compartido');
    await e.corregir(a.id, { notas: 'Todo lo demás se corrige igual' });
    await e.panel.quitarPago((await e.vista(b.id)).pagos[0]!.id);
    await e.corregir(a.id, { ficha: otra });
    expect([await saldos(f), await saldos(otra)]).toEqual([{ debe: 1_000_000, aFavor: 0 }, { debe: 1_000_000, aFavor: 0 }]);
  });
});

describe('R28 · quiénes crearon su cuenta en la tienda', () => {
  const cuentaWeb = async (mail: string, confirmada = true) => (await m.conexion.consultar<{ id: string }>(`insert into cuentas.personas (mail, confirmada_en) values ($1, case when $2 then tienda.ahora() end) returning id`, [mail, confirmada]))[0]!.id;

  it('están las que confirmaron su mail, con sus pedidos y su ficha; las del equipo y las sin confirmar, no', async () => {
    const id = await cuentaWeb('irene@prueba.test');
    await cuentaWeb('sin-confirmar@prueba.test', false);
    const p = await m.prenda();
    const o = await e.enLaWeb(p.talles, { clienta: id, nombre: 'Irene Cuenta', mail: 'irene@prueba.test' });
    const suya = async () => (await e.panel.cuentasWeb()).find((x) => x.id === id);
    expect(await suya()).toMatchObject({ mail: 'irene@prueba.test', desde: HOY, pedidos: 1, ficha: null });
    await e.panel.marcarPagado(await e.idWeb(o.numero), false);
    const { ficha } = (await suya())!;
    expect(await e.panel.clienta(ficha!)).toMatchObject({ nombre: 'Irene Cuenta', web: { mail: 'irene@prueba.test', desde: HOY } });
    const mails = (await e.panel.cuentasWeb()).map((x) => x.mail);
    expect(mails).not.toContain('sin-confirmar@prueba.test');
    expect(mails.some((x) => x === '')).toBe(false);
    expect((await e.panel.cuentasWeb()).some((x) => x.id === m.duena.id)).toBe(false);
  });

  it('no sale nada de la contraseña', async () => {
    await cuentaWeb('clave@prueba.test');
    expect([...new Set((await e.panel.cuentasWeb()).flatMap((x) => Object.keys(x)))].sort()).toEqual(['desde', 'ficha', 'id', 'mail', 'nombre', 'pedidos', 'telefono']);
  });

  it('la ficha de una clienta con el teléfono de otra no muestra la cuenta ajena', async () => {
    const id = await cuentaWeb('madre@prueba.test');
    const p = await m.prenda();
    // La hija ya tenía ficha con el teléfono de la casa; la madre compra con su cuenta y ese mismo teléfono.
    const hija = await clienta('Hija Cuenta', { telefono: '3814199999' });
    const o = await e.enLaWeb(p.talles, { clienta: id, nombre: 'Madre Cuenta', mail: 'madre@prueba.test', telefono: '3814199999' });
    await e.panel.marcarPagado(await e.idWeb(o.numero), false);
    expect(await e.panel.clienta(hija)).toMatchObject({ web: null });
    expect((await e.panel.cuentasWeb()).find((x) => x.id === id)).toMatchObject({ ficha: null });
  });
});
