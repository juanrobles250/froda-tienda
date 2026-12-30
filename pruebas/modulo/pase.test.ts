// El pase de datos desde froda-sistema. Todo es inventado: acá nunca se usan datos de clientas de verdad.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Panel } from '../../app/aplicacion/puertos-panel.ts';
import { slugDe } from '../../app/dominio/texto.ts';
import { abrirPglite } from '../../app/infraestructura/pglite.server.ts';
import { correoEnMemoria } from '../../app/infraestructura/disco.server.ts';
import { identidadDe } from '../../app/infraestructura/identidad.server.ts';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { ensayar } from '../../pase/ensayar.ts';
import { leerDatos, pasar, type Pase } from '../../pase/pasar.ts';
import { noCoinciden } from './controles.ts';
import { motivo, mundoLocal, type Mundo } from './preparar.ts';
import { sistemaViejo, type Datos, type Viejo } from './sistema-viejo.ts';
import cuentas from '../../semilla/cuentas.json';

/** Lo mismo, mirado en los dos sistemas: en el viejo con sus vistas y en el nuevo con las funciones del panel. En centavos, para que no se cuele un redondeo. */
async function comparar(v: Viejo, panel: Panel, yaPagas: number[] = [], sinNegativo: number[] = []) {
  const c = (pesos: number) => Math.round(pesos * 100);
  const estado = await v.filas<{ codigo: string; nombre: string; stock: number; reservadas: number; vendidas: number; costo: number; precio: number }>('select * from public.prendas_estado order by numero');
  const nuevas = (await panel.prendas()).sort((a, b) => a.codigo.localeCompare(b.codigo));
  const suCodigo = (c: string) => `FR-${String(Number(c.slice(3))).padStart(3, '0')}`; // El mismo número, escrito como acá: FR-0012 es FR-012.
  // Lo que allá era una reserva ya paga, acá está vendido: juntos dan lo mismo.
  expect(nuevas.map((g) => [g.codigo, g.nombre, g.talles.reduce((n, t) => n + t.unidades - t.reservadas - t.vendidas, 0), g.talles.reduce((n, t) => n + t.reservadas + t.vendidas, 0), g.precio ?? 0]))
    .toEqual(estado.map((g) => [suCodigo(g.codigo), g.nombre.trim(), g.stock, g.reservadas + g.vendidas, c(g.precio)]));

  const resumen = await v.filas<{ numero: number; fecha: string; estado: string; subtotal: number; total: number; cobrado: number; saldo: number; envio_cobrado: number; prendas: number }>('select * from public.ventas_resumen order by numero');
  const ventas = (await panel.ventas({})).sort((a, b) => a.numero - b.numero);
  expect(ventas.map((o) => [o.numero, o.fecha, o.subtotal])).toEqual(resumen.map((o) => [o.numero, o.fecha, c(o.subtotal)]));
  for (const [i, o] of resumen.entries()) {
    const n = ventas[i]!;
    const total = Math.max(o.total, o.envio_cobrado);
    expect([o.numero, sinNegativo.includes(o.numero)]).toEqual([o.numero, total !== o.total]);
    expect([n.numero, n.total]).toEqual([o.numero, c(total)]);
    if (o.estado !== 'cancelada' && o.prendas > 0) expect([n.numero, n.saldo]).toEqual([o.numero, c(total - o.cobrado)]);
    expect([n.numero, ['pagado', 'entregado'].includes(n.estado)]).toEqual([o.numero, o.estado === 'confirmada' || yaPagas.includes(o.numero)]);
  }

  for (const mes of ['2026-10', '2026-11', '2026-12']) {
    const f = await panel.finanzas(mes);
    const plata = (await v.filas<{ ingresos: number; gastos: number }>(`select (select coalesce(sum(case when tipo = 'reintegro' then -monto else monto end), 0) from public.pagos where to_char(fecha, 'YYYY-MM') = $1) as ingresos,
      (select coalesce(sum(monto), 0) from public.gastos where to_char(fecha, 'YYYY-MM') = $1) as gastos`, [mes]))[0]!;
    const hechas = resumen.filter((o) => o.fecha.startsWith(mes) && (o.estado === 'confirmada' || yaPagas.includes(o.numero)));
    expect([mes, f.ingresos, f.gastos, f.ventas, f.prendas, f.vendido]).toEqual([mes, c(plata.ingresos), c(plata.gastos), hechas.length, hechas.reduce((n, o) => n + o.prendas, 0), c(hechas.reduce((n, o) => n + Math.max(o.total - o.envio_cobrado, 0), 0))]);
  }

  const cajas = await v.filas<{ medio: string; hay: number }>(`select coalesce(nullif(lower(btrim(medio)), ''), 'sin anotar') as medio, sum(monto) as hay from (
    select medio, case when tipo = 'reintegro' then -monto else monto end as monto from public.pagos union all select medio, -monto from public.gastos union all select medio, monto from public.caja_movimientos) x group by 1 order by 1`);
  const suyas = Object.fromEntries((await panel.caja()).medios.map((x) => [x.nombre.toLowerCase(), x.hay]));
  for (const { medio, hay } of cajas) expect([medio, suyas[medio] ?? 0]).toEqual([medio, c(hay)]);
}

describe('el pase desde froda-sistema', () => {
  let viejo: Viejo, m: Mundo, panel: Panel, r: Pase, datos: Datos;
  const id: Record<string, string> = {};
  const venta: Record<string, string> = {};
  beforeAll(async () => {
    [viejo, m] = await Promise.all([sistemaViejo(), mundoLocal()]);
    panel = panelDe(m.base, m.duena.id);
    const prenda = async (clave: string, d: Record<string, unknown>) => { id[clave] = await viejo.meter('prendas', { nombre: clave, categoria: 'Vestidos', talle: 'M', color: 'Negro', proveedor: 'Proveedor de prueba', fecha_compra: '2026-10-05', costo: 10_000, precio: 30_000, stock: 1, ...d }); };
    await prenda('saten', { nombre: 'Vestido satén negro', costo: 18_250.5, precio: 45_000, foto: 'fotos/uno.webp' });
    await prenda('saten2', { nombre: 'Vestido satén negro ', talle: 'S' });
    await prenda('sinDatos', { nombre: 'Blusa ñandú “única”', categoria: null, talle: null, color: ' ', proveedor: null, fecha_compra: null, costo: 0, precio: 0, stock: 2, notas: 'Falta medirla' });
    await prenda('cinturon', { nombre: 'Cinturón', categoria: 'Accesorios', talle: null, costo: 2_000, precio: 9_999.99, stock: 6 });
    await prenda('archivada', { nombre: 'Campera vieja', archivada: true, stock: 0 });
    for (const n of ['camisa', 'pantalon', 'blazer', 'chaleco', 'short', 'top', 'pollera', 'musculosa']) await prenda(n, {});

    const clienta = async (clave: string, d: Record<string, unknown>) => { id[clave] = await viejo.meter('clientas', { nombre: clave, ...d }); };
    await clienta('Ana Prueba', { whatsapp: '+54 9 381 555-0001', instagram: '@ana.prueba', email: 'Ana@Prueba.TEST', localidad: 'Yerba Buena', talles: 'M y 28', notas: 'Le gustan los tonos tierra', acepta_datos: true });
    await clienta('Bea Prueba', { whatsapp: '381 555 0002 o 381 555 0003', instagram: 'bea', notas: null });
    await clienta('Caro Prueba', {});

    const hoy = '2026-12-01';
    const pago = (monto: number, d: Record<string, unknown> = {}) => ({ fecha: hoy, tipo: 'total', monto, medio: 'Efectivo', ...d });
    // Paga y entregada, con descuento. Después devolvió una de las dos.
    venta.devuelta = await viejo.vender({ fecha: '2026-10-20', clienta_id: id['Ana Prueba'], canal: 'Showroom', descuento: 5_000, fecha_entrega: '2026-10-21' }, [[id.saten!], [id.camisa!]], [pago(70_000, { fecha: '2026-10-20' })]);
    await viejo.devolver(venta.devuelta, id.camisa!, '2026-10-25');
    await viejo.meter('pagos', { venta_id: venta.devuelta, fecha: '2026-10-25', tipo: 'reintegro', monto: 30_000, medio: 'Efectivo' });
    // Confirmada y sin terminar de pagar.
    venta.debe = await viejo.vender({ fecha: '2026-11-10', clienta_id: id['Bea Prueba'], canal: 'Instagram' }, [[id.pantalon!]], [pago(10_000, { fecha: '2026-11-10', tipo: 'seña', medio: 'transferencia ' })]);
    // Paga, con envío, sin la entrega anotada. Un canal y un medio que no están en ninguna lista.
    venta.sinEntrega = await viejo.vender({ fecha: '2026-11-15', canal: 'Feria de prueba', envio_forma: 'Moto de prueba', envio_cobrado: 3_500, notas: 'Tocar timbre' }, [[id.cinturon!, 3]], [pago(33_499.97, { fecha: '2026-11-15', medio: null })]);
    venta.conSena = await viejo.vender({ fecha: hoy, estado: 'reservada', clienta_id: id['Ana Prueba'], canal: 'WhatsApp' }, [[id.blazer!]], [pago(8_000, { tipo: 'seña', medio: 'Mercado Pago' })]);
    venta.sinSena = await viejo.vender({ fecha: hoy, estado: 'reservada', clienta_id: id['Caro Prueba'], canal: 'WhatsApp' }, [[id.cinturon!, 1, 9_000]]);
    venta.reservaPaga = await viejo.vender({ fecha: '2026-11-28', estado: 'reservada', canal: 'Instagram' }, [[id.chaleco!]], [pago(20_000, { tipo: 'seña' }), pago(10_000, { tipo: 'saldo' })]);
    venta.cancelada = await viejo.vender({ fecha: '2026-11-20', clienta_id: id['Ana Prueba'], canal: 'Instagram' }, [[id.short!]], [pago(30_000, { fecha: '2026-11-20' })]);
    await viejo.cancelar(venta.cancelada);
    await viejo.meter('pagos', { venta_id: venta.cancelada, fecha: '2026-11-22', tipo: 'reintegro', monto: 30_000, medio: 'Efectivo' });
    venta.conSenaPerdida = await viejo.vender({ fecha: '2026-11-21', estado: 'reservada', canal: 'Instagram' }, [[id.top!]], [pago(5_000, { fecha: '2026-11-21', tipo: 'seña' })]);
    await viejo.cancelar(venta.conSenaPerdida);
    // Devolvió lo único que había llevado, y había tenido un descuento.
    venta.devolvioTodo = await viejo.vender({ fecha: '2026-11-25', canal: 'Showroom', descuento: 2_000 }, [[id.pollera!]], [pago(28_000, { fecha: '2026-11-25' })]);
    await viejo.devolver(venta.devolvioTodo, id.pollera!, '2026-11-26');
    await viejo.meter('pagos', { venta_id: venta.devolvioTodo, fecha: '2026-11-26', tipo: 'reintegro', monto: 28_000, medio: 'Efectivo' });

    await viejo.meter('pagos', { fecha: '2026-11-30', tipo: 'otro_ingreso', monto: 1_500, medio: 'EFECTIVO', descripcion: 'Perchas' });
    await viejo.meter('gastos', { fecha: '2026-10-05', categoria: 'Mercadería', descripcion: 'Viaje de compra', monto: 250_000.75, medio: 'Transferencia', notas: 'Con factura' });
    await viejo.meter('gastos', { fecha: '2026-12-01', categoria: null, descripcion: 'Bolsas', monto: 4_000, medio: null });
    await viejo.meter('caja_movimientos', { fecha: '2026-10-01', medio: 'Efectivo', tipo: 'aporte', monto: 50_000, nota: 'Para empezar' });
    await viejo.meter('caja_movimientos', { fecha: '2026-11-30', medio: 'Efectivo', tipo: 'retiro', monto: -20_000 });
    await viejo.meter('caja_movimientos', { fecha: '2026-11-30', medio: 'Efectivo', tipo: 'ajuste', monto: -350.25 });
    datos = await viejo.datos();
    await m.hora(new Date('2026-12-02T12:00:00-03:00'));
    r = await pasar(m.conexion, datos);
  });
  afterAll(async () => { await viejo.cerrar(); await m.cerrar(); });

  it('da lo mismo en los dos: prendas, ventas, meses y caja', async () => {
    await comparar(viejo, panel, [6], [9]);
    expect(await noCoinciden(m.conexion)).toEqual({});
  });

  it('avisa qué falta completar y qué ventas conviene mirar', () => {
    expect(r).toMatchObject({ prendas: 13, clientas: 3, ventas: 9, cobros: 13, gastos: 2, caja: 3, paraEntregar: 2, falta: { precio: 1, costo: 1, talle: 2, color: 1, tipo: 1 } });
    expect(r.revisar).toEqual([
      { venta: 6, por: 'Era una reserva y ya estaba paga. Ahora es una venta.' },
      { venta: 8, por: 'Está cancelada y no figura que se haya devuelto lo cobrado. Aparece a favor de la clienta.' },
      { venta: 8, por: 'Queda plata pendiente y no dice de quién es. Ponele la clienta, así aparece en su cuenta.' },
      { venta: 9, por: 'Tenía más descuento que lo que quedó después de una devolución. Ahora vale hasta ahí.' }]);
    expect(r.fotos).toEqual([{ codigo: 'FR-001', foto: 'fotos/uno.webp' }]);
    expect(r.equipo).toEqual([{ nombre: null, rol: 'admin' }]);
  });

  it('las prendas conservan su código, entran sin publicar y lo que falta queda a la vista', async () => {
    const g = await Promise.all((await panel.prendas()).sort((a, b) => a.codigo.localeCompare(b.codigo)).slice(0, 5).map(async (x) => (await panel.prenda(x.id))!));
    expect(g.map((x) => [x.codigo, x.slug, x.estado])).toEqual([['FR-001', 'vestido-saten-negro', 'borrador'], ['FR-002', 'vestido-saten-negro-2', 'borrador'], ['FR-003', 'blusa-nandu-unica', 'borrador'],
      ['FR-004', 'cinturon', 'borrador'], ['FR-005', 'campera-vieja', 'retirada']]);
    expect(await panel.prenda(id.sinDatos!)).toMatchObject({ tipo: '[TIPO]', color: '[COLOR]', precio: null, costo: null, notas: 'Falta medirla', talles: [{ nombre: null, unidades: 2 }] });
    expect(await panel.prenda(id.saten!)).toMatchObject({ precio: 45_000_00, costo: 18_250_50, proveedor: 'Proveedor de prueba', viaje: { nombre: 'Compra del 05/10/2026', fecha: '2026-10-05' } });
    // La tienda no las muestra hasta que tengan foto y las publiquen.
    expect((await m.base.llamar<{ prendas?: unknown[] } | unknown[]>('catalogo'))).toEqual([]);
  });

  it('las clientas pasan con sus datos, y se las reconoce por el teléfono aunque esté escrito distinto', async () => {
    expect(await panel.clienta(id['Ana Prueba']!)).toMatchObject({ telefono: '5493815550001', instagram: 'ana.prueba', mail: 'ana@prueba.test', localidad: 'Yerba Buena', talles: 'M y 28', notas: 'Le gustan los tonos tierra', aceptaDatos: true, compras: 1, comprado: 40_000_00 });
    expect(await panel.clienta(id['Bea Prueba']!)).toMatchObject({ telefono: '', instagram: 'bea', notas: 'WhatsApp: 381 555 0002 o 381 555 0003' });
    const talle = (await panel.prenda(id.musculosa!))!.talles[0]!.id;
    const nueva = await panel.registrar({ intento: randomUUID(), canal: 'showroom', fecha: null, lineas: [{ talle, precio: 30_000_00 }], descuento: 0, entrega: 'llevada', envio: null, envioForma: '', direccion: null, notas: '', ficha: null,
      clienta: { nombre: 'Ana', telefono: '3815550001', instagram: '', aceptaDatos: false }, pagos: [{ monto: 30_000_00, medio: (await panel.medios())[0]!.id }], hasta: null });
    expect((await panel.venta(nueva.id))!.ficha!.id).toBe(id['Ana Prueba']);
    // Y la numeración sigue donde corresponde.
    expect(nueva.numero).toBe(1001);
    expect((await panel.prenda((await m.prenda({ nombre: 'Prenda nueva' })).id))!.codigo).toBe('FR-014');
  });

  it('cada venta queda en el paso que corresponde', async () => {
    const de = async (cual: string) => (await panel.venta(venta[cual]!))!;
    expect(await de('devuelta')).toMatchObject({ estado: 'entregado', entregadaEl: '2026-10-21', canal: 'showroom', descuento: 5_000_00, total: 40_000_00, cobrado: 40_000_00, saldo: 0, lineas: [{ devolucion: null }, { devolucion: 'vuelve', devueltaEl: '2026-10-25' }] });
    expect(await de('debe')).toMatchObject({ estado: 'entregado', entregadaEl: null, canal: 'instagram', saldo: 20_000_00, historia: [{ que: 'vino del sistema anterior', quien: null }] });
    expect(await de('sinEntrega')).toMatchObject({ estado: 'pagado', canal: 'otro', notas: 'Tocar timbre\nCanal: Feria de prueba', envio: 3_500_00, envioForma: 'Moto de prueba', total: 33_499_97, saldo: 0 });
    expect((await de('sinEntrega')).lineas).toHaveLength(3);
    expect(await de('conSena')).toMatchObject({ estado: 'reservado', venceEn: null, saldo: 22_000_00 });
    expect(await de('sinSena')).toMatchObject({ estado: 'reservado', venceEn: null, saldo: 9_000_00 });
    expect(await de('reservaPaga')).toMatchObject({ estado: 'pagado', saldo: 0 });
    expect(await de('cancelada')).toMatchObject({ estado: 'cancelado', saldo: 0 });
    expect(await de('conSenaPerdida')).toMatchObject({ estado: 'cancelado', saldo: -5_000_00 });
    expect(await de('devolvioTodo')).toMatchObject({ estado: 'entregado', total: 0, saldo: 0 });
  });

  it('los medios de su lista quedan para usar, y los de cuentas viejas, apagados', async () => {
    expect((await panel.medios()).map((x) => [x.nombre, x.activo])).toEqual([['Efectivo', true], ['Transferencia', true], ['Mercado Pago', true], ['Sin anotar', false]]);
  });

  it('después del pase se sigue trabajando sobre lo que vino: cobrar, entregar, cambiar y cancelar', async () => {
    const efectivo = (await panel.medios()).find((x) => x.web === 'efectivo')!.id;
    const talle = async (cual: string) => (await panel.prenda(id[cual]!))!.talles[0]!;
    expect(await panel.cobrar({ intento: randomUUID(), id: venta.debe!, cobrado: (await panel.venta(venta.debe!))!.cobrado, monto: 20_000_00, medio: efectivo, fecha: null })).toEqual({ saldo: 0 });
    await panel.avanzar(venta.sinEntrega!, 'entregado');
    // Del cinturón que llevó tres, vuelve uno.
    const { version, lineas: [linea] } = (await panel.venta(venta.sinEntrega!))!;
    await panel.cambiarPrendas({ intento: randomUUID(), id: venta.sinEntrega!, version, devueltas: [{ linea: linea!.id, como: 'vuelve' }], nuevas: [], sale: 'llevada', cobro: null, reintegro: { monto: 9_999_99, medio: efectivo } });
    expect(await talle('cinturon')).toMatchObject({ unidades: 6, vendidas: 2, reservadas: 1 });
    await panel.cancelar({ intento: randomUUID(), id: venta.conSena!, cobrado: (await panel.venta(venta.conSena!))!.cobrado, fallas: [], reintegro: null });
    expect(await talle('blazer')).toMatchObject({ unidades: 1, vendidas: 0, reservadas: 0 });
    expect(await motivo(panel.registrar({ intento: randomUUID(), canal: 'showroom', fecha: null, lineas: [{ talle: (await talle('saten')).id, precio: 1_00 }], descuento: 0, entrega: 'llevada', envio: null, envioForma: '', direccion: null, notas: '',
      ficha: null, clienta: null, pagos: [], hasta: null }))).toBe('ocupada');
    expect(await noCoinciden(m.conexion)).toEqual({});
  });

  it('una segunda vez no entra: no duplica nada', async () => {
    const cuantas = async () => (await m.conexion.consultar('select (select count(*) from tienda.prendas) as prendas, (select count(*) from tienda.pedidos) as ventas, (select count(*) from tienda.pagos) as pagos'))[0];
    const habia = await cuantas();
    await expect(pasar(m.conexion, datos)).rejects.toThrow('La tienda ya tiene datos');
    expect(await cuantas()).toEqual(habia);
  });
});

describe('el pase, con datos que no están bien', () => {
  let viejo: Viejo, m: Mundo, datos: Datos;
  beforeAll(async () => {
    [viejo, m] = await Promise.all([sistemaViejo(), mundoLocal()]);
    const prenda = await viejo.meter('prendas', { nombre: 'Blusa', stock: 1, precio: 100, costo: 40 });
    await viejo.vender({ fecha: '2026-11-01' }, [[prenda]], [{ fecha: '2026-11-01', monto: 100, tipo: 'total', medio: 'Efectivo' }]);
    datos = await viejo.datos();
  });
  afterAll(async () => { await viejo.cerrar(); await m.cerrar(); });
  const con = (cambios: (d: Datos) => void) => { const d = structuredClone(datos); cambios(d); return pasar(m.conexion, d); };
  const vacia = async () => expect(await m.conexion.consultar('select (select count(*) from tienda.prendas) + (select count(*) from tienda.pedidos) + (select count(*) from tienda.pagos) + (select count(*) from tienda.medios) as n')).toEqual([{ n: 2 }]);

  it('si algo no da igual, dice qué y no pasa nada', async () => {
    await expect(con((d) => { d.prendas[0]!.codigo = 'FR-0099'; })).rejects.toThrow(/No da igual y no se pasó nada.*FR-099/);
    // Un cobro de una venta que no vino.
    await expect(con((d) => { d.pagos[0]!.venta_id = randomUUID(); })).rejects.toThrow();
    await vacia();
  });
  it('lo que no entra se avisa con nombre, todo junto, y no se corta nada', async () => {
    const tarea = con((d) => { d.prendas[0]!.color = 'x'.repeat(41); d.gastos.push({ id: randomUUID(), fecha: '2026-11-02', descripcion: 'Alquiler', monto: 1, notas: 'n'.repeat(200), creado: '2026-11-02T10:00:00Z' });
      d.pagos.push({ id: randomUUID(), venta_id: null, fecha: '2026-11-03', tipo: 'reintegro', monto: 50, creado: '2026-11-03T10:00:00Z' }); });
    await expect(tarea).rejects.toThrow(/Cobro del 03\/11\/2026: es un reintegro de \$ 50 que no dice de qué venta.*FR-0001: el color ocupa 41 letras y entran 40.*Gasto del 02\/11\/2026, «Alquiler»: el detalle con su nota ocupa 208 letras y entran 197/);
    await vacia();
  });
  it('si el archivo está incompleto o trae dos negocios, no empieza', async () => {
    await expect(con((d) => { delete (d as Partial<Datos>).gastos; })).rejects.toThrow('Al archivo le faltan datos');
    await expect(con((d) => { d.negocios.push(d.negocios[0]!); })).rejects.toThrow('un solo negocio');
    await expect(pasar(m.conexion, leerDatos('[]') ?? {})).rejects.toThrow('Al archivo le faltan datos');
    await vacia();
  });
  it('lee el archivo como lo copia Supabase, y otro negocio de la misma base no viene', async () => {
    const otro = (await viejo.filas<{ id: string }>(`insert into public.negocios (nombre, prefijo) values ('Otra pyme', 'OT') returning id`))[0]!.id;
    await viejo.filas(`insert into public.prendas (negocio_id, nombre) values ($1, 'De otra pyme')`, [otro]);
    expect((await viejo.datos()).prendas.map((x) => x.nombre)).toEqual(['Blusa']);
    for (const t of [datos, { datos }, [{ datos }], [{ datos: JSON.stringify(datos) }]]) expect(leerDatos(`\uFEFF${JSON.stringify(t)}`)).toEqual(datos);
  });
  it('la tienda que se arma para mirarlo no tiene contraseñas conocidas y no se abre a la red', async () => {
    const carpeta = mkdtempSync(join(tmpdir(), 'froda-pase-'));
    try {
      const archivo = join(carpeta, 'datos.json'); writeFileSync(archivo, JSON.stringify([{ datos }]));
      const dice = await ensayar(carpeta, archivo);
      expect(dice).toContain('Pasó todo y las cuentas dan igual: 1 prenda'); expect(existsSync(join(carpeta, 'datos-reales'))).toBe(true);
      const [, mail, clave] = dice.match(/entrar al panel: (\S+), contraseña ([a-z2-9]{4}(?:-[a-z2-9]{4}){3})\./)!;
      const { db, conexion } = await abrirPglite(join(carpeta, 'base'));
      try {
        const yo = identidadDe(conexion, correoEnMemoria());
        for (const c of [cuentas.equipo, cuentas.clienta]) expect(await yo.ingresar(c.mail, c.clave)).toBeNull();
        expect(await yo.ingresar(mail!, clave!)).not.toBeNull();
        expect(await conexion.consultar('select count(*)::int as n from cuentas.personas')).toEqual([{ n: 1 }]);
      } finally { await db.close(); }
      const r = spawnSync(process.execPath, ['servidor/iniciar.mjs', '--celular'], { env: { ...process.env, TIENDA_DATOS: carpeta, PORT: '0' }, encoding: 'utf8', timeout: 20_000 });
      expect([r.status, r.stderr]).toEqual([1, expect.stringContaining('se mira solo en esta computadora')]);
    } finally { rmSync(carpeta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  });
  it('con una fecha, las ventas pagas sin entrega anotada se dan por entregadas ese día', async () => {
    expect(await pasar(m.conexion, datos, '2026-11-30')).toMatchObject({ ventas: 1, paraEntregar: 0, revisar: [] });
    expect((await panelDe(m.base, m.duena.id).ventas({})).map((x) => [x.numero, x.estado, x.entregadaEl])).toEqual([[1, 'entregado', '2026-11-01']]);
  });
});

it('el pase con cientos de operaciones al azar: da lo mismo en los dos', async () => {
  // Al azar, pero siempre iguales: si falla, vuelve a fallar.
  let semilla = 20261224;
  const azar = () => { semilla = (semilla * 48271) % 2147483647; return semilla / 2147483647; };
  const uno = <T>(l: readonly T[]) => l[Math.floor(azar() * l.length)]!;
  const [viejo, m] = await Promise.all([sistemaViejo(), mundoLocal()]);
  const dia = () => `2026-${uno(['10', '11', '12'])}-${String(1 + Math.floor(azar() * 28)).padStart(2, '0')}`;
  const nombres = ['Vestido', 'Blusa rosa', 'Pantalón ancho', 'Ñandú', '¡Top!', 'Vestido 2'];
  const prendas: string[] = [], clientas: string[] = [];
  for (let i = 0; i < 60; i++) prendas.push(await viejo.meter('prendas', { nombre: uno(nombres), talle: uno(['S', 'M', null]), stock: 1 + Math.floor(azar() * 6), costo: Math.floor(azar() * 2_000_000) / 100, precio: Math.floor(1 + azar() * 6_000_000) / 100, fecha_compra: dia(), archivada: azar() < 0.1 }));
  for (let i = 0; i < 12; i++) clientas.push(await viejo.meter('clientas', { nombre: `Clienta ${i}`, whatsapp: `38155500${10 + i}` }));
  const hechas: string[] = [];
  let rechazos = 0;
  for (let i = 0; i < 400; i++) {
    const que = azar();
    try {
      if (que < 0.45 || !hechas.length) {
        const llevan = [...new Set([uno(prendas), uno(prendas), uno(prendas)].slice(0, 1 + Math.floor(azar() * 3)))];
        hechas.push(await viejo.vender({ fecha: dia(), clienta_id: azar() < 0.7 ? uno(clientas) : null, canal: uno(['Showroom', 'Instagram', 'WhatsApp', null]), estado: uno(['reservada', 'confirmada', 'confirmada']), descuento: azar() < 0.3 ? Math.floor(azar() * 100_000) / 100 : 0,
          envio_cobrado: azar() < 0.2 ? 2_500 : 0, fecha_entrega: azar() < 0.4 ? dia() : null }, llevan.map((x) => [x, azar() < 0.15 ? 2 : 1] as [string, number]), azar() < 0.8 ? [{ fecha: dia(), tipo: uno(['seña', 'total', 'saldo']), monto: Math.floor(1 + azar() * 5_000_000) / 100, medio: uno(['Efectivo', 'Transferencia', 'Mercado Pago', null]) }] : []));
      } else if (que < 0.6) await viejo.meter('pagos', { venta_id: uno(hechas), fecha: dia(), tipo: uno(['saldo', 'saldo', 'reintegro']), monto: Math.floor(1 + azar() * 1_000_000) / 100, medio: uno(['Efectivo', 'Transferencia']) });
      else if (que < 0.7) await viejo.cancelar(uno(hechas));
      else if (que < 0.85) await viejo.filas('select public.devolver_item((select id from public.venta_items where venta_id = $1 order by id limit 1), $2::date)', [uno(hechas), dia()]);
      else if (que < 0.93) await viejo.meter('gastos', { fecha: dia(), descripcion: 'Gasto', monto: Math.floor(1 + azar() * 900_000) / 100, medio: uno(['Efectivo', 'Transferencia']) });
      else await viejo.meter('caja_movimientos', { fecha: dia(), medio: 'Efectivo', tipo: 'ajuste', monto: 1 + Math.floor(azar() * 5_000) });
    } catch { rechazos += 1; }
  }
  expect(hechas.length).toBeGreaterThan(100); expect(rechazos).toBeGreaterThan(5);
  const r = await pasar(m.conexion, await viejo.datos());
  const panel = panelDe(m.base, m.duena.id);
  const cuales = (parte: string) => r.revisar.filter((x) => x.por.includes(parte)).map((x) => x.venta);
  await comparar(viejo, panel, cuales('ya estaba paga'), cuales('más descuento'));
  const mal = await noCoinciden(m.conexion);
  delete mal['nunca se devuelve más de lo que se cobró']; // Allá se podía. Esas ventas se avisan.
  expect(mal).toEqual({});
  expect(cuales('Se devolvió más').length).toBeGreaterThan(0);
  const enlaces = (await m.conexion.consultar<{ slug: string }>('select slug from tienda.prendas')).map((g) => g.slug);
  expect(new Set(enlaces).size).toBe(60);
  for (const n of nombres) expect(enlaces).toContain(slugDe(n));
  await viejo.cerrar(); await m.cerrar();
}, 60_000);
