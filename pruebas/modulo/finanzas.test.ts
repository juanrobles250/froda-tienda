// Números puestos a mano y cuentas hechas aparte: si la base cambia una cuenta, acá se nota.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import type { Panel, PrendaEditada, VentaNueva } from '../../app/aplicacion/puertos-panel.ts';
import { planilla } from '../../app/dominio/exportar.ts';
import { recuperoDe, sumarCompras } from '../../app/dominio/finanzas.ts';
import { noCoinciden } from './controles.ts';
import { CUALQUIERA } from './equipo.ts';
import { compra, motivo, mundoLocal, type Creado, type Mundo } from './preparar.ts';

let m: Mundo, panel: Panel, efectivo: string, transferencia: string;
const ids: Record<string, { id: string; talle: string }> = {};
const el = (dia: string, hora = '12:00') => m.hora(new Date(`${dia}T${hora}:00-03:00`));

const cargar = async (nombre: string, precio: number, costo: number | null, fecha: string, unidades = 1) => {
  const p: PrendaEditada = { id: null, slug: nombre.toLowerCase(), nombre, descripcion: '', tipo: 'Vestidos', color: 'Negro', precio, combina: [], proveedor: 'Proveedor', viajeNuevo: { nombre: `Viaje del ${fecha}`, fecha }, costo, notas: '', talles: [{ id: null, nombre: 'M', medidas: '', libres: unidades, libresVistas: 0 }] };
  const { id } = await panel.guardarPrenda(p);
  ids[nombre] = { id, talle: (await panel.prenda(id))!.talles[0]!.id };
};
const vender = (nombres: string[], precios: number[], c: Partial<VentaNueva> = {}) => panel.registrar({
  intento: randomUUID(), canal: 'showroom', fecha: null, lineas: nombres.map((n, i) => ({ talle: ids[n]!.talle, precio: precios[i]! })), descuento: 0, entrega: 'llevada', envio: null, envioForma: '',
  direccion: null, notas: '', ficha: null, clienta: null, pagos: [{ monto: precios.reduce((a, b) => a + b, 0) - (c.descuento ?? 0), medio: efectivo }], hasta: null, ...c,
});
const gastar = (monto: number, categoria: string, medio = efectivo) => panel.guardarGasto({ intento: randomUUID(), id: null, version: null, fecha: null, categoria, detalle: categoria, monto, medio });

beforeAll(async () => {
  m = await mundoLocal(); panel = panelDe(m.base, m.duena.id);
  const medios = await panel.medios();
  [efectivo, transferencia] = [medios.find((x) => x.web === 'efectivo')!.id, medios.find((x) => x.web === 'transferencia')!.id];
  // Noviembre: se compran cinco prendas. Diciembre: otra, sin el costo anotado.
  await el('2026-11-10');
  await cargar('Uno', 1000_00, 400_00, '2026-11-08'); await cargar('Dos', 2000_00, 800_00, '2026-11-08'); await cargar('Tres', 3000_00, 1000_00, '2026-11-08', 3);
  await panel.moverCaja({ intento: randomUUID(), tipo: 'aporte', monto: 5000_00, medio: efectivo, nota: 'Para empezar', fecha: null });
  await gastar(4200_00, 'Mercadería');
  await vender(['Uno'], [1000_00]);
  await el('2026-12-05');
  await cargar('Cuatro', 500_00, null, '2026-12-01');
  await vender(['Dos', 'Tres'], [2000_00, 3000_00], { descuento: 500_00 });                                      // 4500 en efectivo
  await vender(['Tres'], [3000_00], { entrega: 'retira', clienta: CUALQUIERA, pagos: [{ monto: 1000_00, medio: transferencia }] });     // Seña de 1000
  await el('2026-12-20', '09:00');
  await gastar(300_00, 'Packaging', transferencia); await gastar(200_00, 'Envíos');
  await panel.guardarIngreso({ intento: randomUUID(), fecha: null, detalle: 'Perchas', monto: 50_00, medio: efectivo });
  await vender(['Cuatro'], [500_00], { canal: 'instagram', pagos: [{ monto: 500_00, medio: transferencia }] });
  await panel.moverCaja({ intento: randomUUID(), tipo: 'retiro', monto: 1000_00, medio: efectivo, nota: '', fecha: null });
});
afterEach(async () => { await el('2026-12-20', '18:00'); expect(await noCoinciden(m.conexion)).toEqual({}); });
afterAll(() => m.cerrar());

describe('R21 · finanzas', () => {
  it('diciembre: lo que entró, lo que salió y lo que dejó lo vendido', async () => {
    const f = await panel.finanzas('2026-12');
    expect(f).toMatchObject({
      ingresos: 4500_00 + 1000_00 + 50_00 + 500_00, otros: 50_00, gastos: 500_00,
      // La reserva con seña todavía no es una venta. La seña sí entró.
      vendido: 4500_00 + 500_00, ventas: 2, prendas: 3, costo: 800_00 + 1000_00, sinCosto: 1,
      categorias: [{ nombre: 'Packaging', monto: 300_00 }, { nombre: 'Envíos', monto: 200_00 }],
    });
    expect(f.anio).toHaveLength(12);
    expect(f.anio.slice(9)).toEqual([{ mes: '2026-10', ingresos: 0, gastos: 0 }, { mes: '2026-11', ingresos: 1000_00, gastos: 4200_00 }, { mes: '2026-12', ingresos: 6050_00, gastos: 500_00 }]);
    expect(f.movimientos.reduce((n, x) => n + x.monto, 0)).toBe(6050_00 - 500_00);
    expect(f.movimientos.map((x) => x.tipo).sort()).toEqual(['gasto', 'gasto', 'otro', 'sena', 'total', 'total']);
  });

  it('una venta de las 22:30 del 31 es de ese mes, aunque en hora universal ya sea el siguiente', async () => {
    await el('2026-10-31', '22:30');
    await panel.guardarIngreso({ intento: randomUUID(), fecha: null, detalle: 'De noche', monto: 7_00, medio: efectivo });
    expect(await panel.finanzas('2026-10')).toMatchObject({ ingresos: 7_00 });
    expect(await panel.finanzas('2026-11')).toMatchObject({ ingresos: 1000_00 });
    await el('2026-12-20', '18:00');
    await panel.quitarPago((await panel.finanzas('2026-10')).movimientos[0]!.id);
  });

  it('lo invertido y cuánto falta recuperar, viaje por viaje', async () => {
    const compras = await panel.inversion();
    expect(compras.map((c) => c.viaje?.fecha)).toEqual(['2026-12-01', '2026-11-08']);
    const nov = compras[1]!;
    // Uno, Dos y tres de Tres: 400 + 800 + 3000. Vendidas: Uno (1000), y Dos con Tres a 5000 menos 500 de descuento.
    expect(nov).toMatchObject({ prendas: 3, unidades: 5, vendidas: 3, reservadas: 1, libres: 1, invertido: 4200_00, sinCosto: 0, recuperado: 1000_00 + 4500_00, reservado: 3000_00, stockACosto: 1000_00, stockAPrecio: 3000_00 });
    expect(recuperoDe(nov)).toEqual({ faltan: 0, faltanConReservas: 0, porcentaje: 131, puntoRecupero: 2, prendasParaRecuperar: 0, alcanza: true });
    expect(compras[0]).toMatchObject({ invertido: 0, sinCosto: 1, vendidas: 1, recuperado: 500_00 });
    expect(sumarCompras(compras)).toMatchObject({ unidades: 6, invertido: 4200_00, recuperado: 6000_00 });
  });

  it('si se devuelve una prenda, el margen del mes y lo recuperado bajan, y la plata sale el día que se devolvió', async () => {
    const { id } = (await panel.ventas({ buscar: 'Cuatro' }))[0]!;
    await panel.cancelar({ intento: randomUUID(), id, cobrado: 500_00, fallas: [], reintegro: { monto: 500_00, medio: transferencia } });
    const f = await panel.finanzas('2026-12');
    expect(f).toMatchObject({ ingresos: 5550_00, vendido: 4500_00, ventas: 1, prendas: 2, sinCosto: 0 });
    expect(f.movimientos[0]).toMatchObject({ tipo: 'reintegro', monto: -500_00, venta: { id } });
    expect((await panel.inversion())[0]).toMatchObject({ libres: 1, vendidas: 0, recuperado: 0 });
  });

  it('un gasto se puede corregir y borrar, y queda anotado quién lo hizo', async () => {
    const { id } = await gastar(100_00, 'Otros');
    const version = async () => (await panel.finanzas('2026-12')).movimientos.find((x) => x.id === id)!.version!;
    await panel.guardarGasto({ intento: randomUUID(), id, version: await version(), fecha: '2026-12-19', categoria: 'Servicios', detalle: 'Luz', monto: 150_00, medio: transferencia });
    expect((await panel.finanzas('2026-12')).movimientos.find((x) => x.id === id)).toMatchObject({ tipo: 'gasto', monto: -150_00, categoria: 'Servicios', detalle: 'Luz', fecha: '2026-12-19', medio: 'Transferencia', quien: 'Equipo' });
    const ultima = await version();
    await panel.borrarGasto(id, ultima);
    expect((await panel.finanzas('2026-12')).gastos).toBe(500_00);
    expect(await m.conexion.consultar('select que from tienda.registro where sobre = $1 order by id', [id])).toEqual([{ que: 'gasto cargado' }, { que: 'gasto cambiado' }, { que: 'gasto borrado' }]);
    expect(await motivo(panel.borrarGasto(id, ultima))).toBe('no_existe');
  });
});

describe('R22 · la caja', () => {
  it('muestra con cuánto venía cada medio, qué se movió hoy y cuánto tiene que haber', async () => {
    const { medios, dia } = await panel.caja();
    expect(dia).toBe('2026-12-20');
    expect(medios).toMatchObject([
      // Aporte 5000 − mercadería 4200 + 1000 + 4500. Hoy: + 50 − 200 − 1000.
      { nombre: 'Efectivo', venia: 6300_00, entro: 50_00, salio: 1200_00, hay: 5150_00 },
      // Seña 1000. Hoy: + 500 de una venta, − 300 de packaging, − 500 que se devolvieron.
      { nombre: 'Transferencia', venia: 1000_00, entro: 500_00, salio: 800_00, hay: 700_00 },
    ]);
  });

  it('al contar, se anota la diferencia; si coincide, no se anota nada', async () => {
    const contar = async (hay: number) => panel.moverCaja({ intento: randomUUID(), tipo: 'ajuste', hay, habia: (await panel.caja()).medios[0]!.hay, medio: efectivo, nota: 'Conteo', fecha: null });
    expect(await contar(5100_00)).toEqual({ monto: -50_00 });
    expect(await contar(5100_00)).toEqual({ monto: 0 });
    const c = await panel.caja();
    expect(c.medios[0]!.hay).toBe(5100_00);
    expect(c.movimientos.filter((x) => x.tipo === 'ajuste')).toMatchObject([{ monto: -50_00, detalle: 'Conteo' }]);
    // Un retiro, un aporte o un ajuste no son ni ganancia ni gasto.
    expect((await panel.finanzas('2026-12')).gastos).toBe(500_00);
  });

  it('no acepta un retiro sin monto ni un medio que no existe', async () => {
    const mover = (c: object) => motivo(panel.moverCaja({ intento: randomUUID(), tipo: 'retiro', monto: 100, medio: efectivo, nota: '', fecha: null, ...c } as never));
    expect([await mover({ monto: 0 }), await mover({ monto: -5 }), await mover({ medio: randomUUID() }), await mover({ tipo: 'otro' })]).toEqual(['datos_incompletos', 'datos_incompletos', 'medio_no_disponible', 'datos_incompletos']);
  });
});

describe('R36 · cerrar la caja', () => {
  const caja = async () => { const c = await panel.caja(); return { ...c, hay: c.medios.find((x) => x.id === c.efectivo)!.hay }; };
  const cerrar = async (c: { hay: number; retiro?: number; habia?: number; intento?: string; nota?: string }) => panel.cerrarCaja({ intento: randomUUID(), habia: (await caja()).hay, retiro: 0, nota: '', ...c });

  it('la diferencia queda como un ajuste, lo que se saca como un retiro, y al otro día se arranca con lo que quedó', async () => {
    await el('2026-12-20', '21:00');
    const antes = (await caja()).hay;
    expect(await cerrar({ hay: antes - 300, retiro: 1_000, nota: ' Faltó cambio ' })).toEqual({ diferencia: -300, queda: antes - 1_300 });
    const c = await caja();
    expect(c.hay).toBe(antes - 1_300);
    expect(c.cierres[0]).toMatchObject({ esperado: antes, contado: antes - 300, retirado: 1_000, nota: 'Faltó cambio', quien: 'Equipo' });
    expect(c.movimientos.slice(0, 2).map((x) => [x.tipo, x.monto, x.detalle]).sort()).toEqual([['ajuste', -300, 'Cierre de caja'], ['retiro', -1_000, 'Cierre de caja']]);
  });

  it('si coincide y no se retira nada, no hay movimientos: queda el cierre', async () => {
    const { hay, movimientos, cierres } = await caja();
    expect(await cerrar({ hay })).toEqual({ diferencia: 0, queda: hay });
    const despues = await caja();
    expect([despues.hay, despues.movimientos.length, despues.cierres.length]).toEqual([hay, movimientos.length, cierres.length + 1]);
  });

  it('tocado dos veces cierra una, no saca más de lo que hay, y avisa si entró plata mientras se contaba', async () => {
    const { hay, cierres } = await caja(), intento = randomUUID();
    await cerrar({ hay, habia: hay, retiro: 500, intento }); await cerrar({ hay, habia: hay, retiro: 500, intento });
    expect([(await caja()).hay, (await caja()).cierres.length]).toEqual([hay - 500, cierres.length + 1]);
    expect(await motivo(cerrar({ hay: 100, retiro: 101 }))).toBe('retiro_de_mas');
    expect(await motivo(cerrar({ hay: -1 }))).toBe('datos_incompletos');
    expect(await motivo(cerrar({ hay, habia: hay }))).toBe('caja_cambio');
    expect((await caja()).hay).toBe(hay - 500);
  });

  it('cerrada se sigue vendiendo, y lo cobrado entra en la cuenta siguiente', async () => {
    const { hay } = await caja();
    await cerrar({ hay, retiro: hay });
    const { id } = await panel.guardarPrenda({ id: null, slug: 'despues-de-cerrar', nombre: 'Después de cerrar', descripcion: '', tipo: 'Vestidos', color: 'Negro', precio: 100, combina: [], talles: [{ id: null, nombre: 'M', medidas: '', libres: 1, libresVistas: 0 }] });
    ids.Cerrada = { id, talle: (await panel.prenda(id))!.talles[0]!.id };
    await vender(['Cerrada'], [900_00]);
    expect((await caja()).hay).toBe(900_00);
  });
});

describe('exportar', () => {
  it('cada planilla tiene un título por columna y se abre bien en Excel', async () => {
    const o = await m.base.llamar<Creado>('crear_pedido', { ...compra([ids.Cuatro!.talle], { totalVisto: 500_00, nombre: '=Fórmula; "rara"' }) }, 'servidor').catch(() => null);
    expect(o).toBeNull(); // No está publicada: no se vende por la web.
    for (const cual of ['stock', 'ventas', 'prendas', 'clientas', 'cobros', 'gastos', 'caja'] as const) {
      const filas = await panel.exportar(cual);
      const texto = planilla(cual, filas);
      const titulos = texto.slice(1).split('\r\n')[0]!.split(';').length;
      expect([cual, filas.every((f) => f.length === titulos)]).toEqual([cual, true]);
      expect(texto.startsWith('\uFEFF')).toBe(true);
    }
    expect(planilla('gastos', await panel.exportar('gastos'))).toContain('2026-11-10;Mercadería;Mercadería;4200,00;Efectivo\r\n');
    expect(planilla('ventas', await panel.exportar('ventas'))).toContain(';Instagram;Cancelada;');
    expect(planilla('caja', [['2026-12-01', 'aporte', 1, '=1+1', 'a;"b"']])).toContain(`0,01;'=1+1;"a;""b"""`);
  });
});
