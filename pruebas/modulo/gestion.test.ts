import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { cambioEscrito, leerCambio } from '../../app/aplicacion/leer-venta.ts';
import type { VentaNueva } from '../../app/aplicacion/puertos-panel.ts';
import { telefonoWhatsApp } from '../../app/dominio/contacto.ts';
import { PLANILLAS } from '../../app/dominio/exportar.ts';
import { hoy, sumarDias } from '../../app/dominio/plazo.ts';
import { cuentaDeCambio } from '../../app/dominio/venta.ts';
import { noCoinciden } from './controles.ts';
import { CUALQUIERA, equipoDe, falla, PRECIO } from './equipo.ts';
import { motivo, mundoLocal } from './preparar.ts';

const m = await mundoLocal();
const { panel, efectivo, transferencia, venta, vista, cambio, cambiar, cancelar, cobrar, corregir, enLaWeb, idWeb, libres, seOfrece, formulario } = await equipoDe(m);
afterEach(async () => { await m.hora(null); expect(await noCoinciden(m.conexion)).toEqual({}); });
afterAll(() => m.cerrar());
const HOY = hoy(Date.now());

describe('R16 y R17 · un solo stock para el showroom y la web', () => {
  it('lo que se vende en el showroom deja de ofrecerse en la web en ese momento', async () => {
    const p = await m.prenda({ nombre: 'Se vende en persona' });
    expect((await m.base.llamar<{ id: string }[]>('catalogo')).some((g) => g.id === p.id)).toBe(true);
    const { id, numero } = await panel.registrar(venta(p.talles));
    expect((await m.base.llamar<{ id: string }[]>('catalogo')).some((g) => g.id === p.id)).toBe(false);
    expect(await motivo(enLaWeb(p.talles))).toBe('agotada');
    expect(await panel.venta(id)).toMatchObject({ numero, canal: 'showroom', estado: 'entregado', total: PRECIO, cobrado: PRECIO, saldo: 0, fecha: HOY, entregadaEl: HOY, cambioHasta: sumarDias(HOY, 10) });
  });

  it('lo que se reserva en la web figura reservado en el showroom, con quién y hasta cuándo, y no se puede vender', async () => {
    const p = await m.prenda({ nombre: 'Reservada en la web' });
    const o = await enLaWeb(p.talles, { nombre: 'Carla Prueba' });
    const enLista = (await panel.paraVender()).find((x) => x.id === p.id)!;
    expect(enLista.talles[0]).toMatchObject({ libres: 0, reservas: [{ numero: o.numero, nombre: 'Carla Prueba', canal: 'web', estado: 'reservado' }] });
    const f = await falla(panel.registrar(venta(p.talles)));
    expect(f!.motivo).toBe('ocupada');
    expect(f!.detalle).toMatchObject([{ prenda: 'Reservada en la web', ventas: [{ numero: o.numero, canal: 'web' }] }]);
    expect(Date.parse((f!.detalle as { ventas: { hasta: string }[] }[])[0]!.ventas[0]!.hasta)).toBeGreaterThan(Date.now());
  });

  it('si la reserva web venció, se vende en el momento aunque la limpieza no haya pasado', async () => {
    const p = await m.prenda();
    const o = await enLaWeb(p.talles);
    await m.hora(new Date(Date.now() + 61 * 60_000));
    expect((await panel.paraVender()).find((x) => x.id === p.id)!.talles[0]).toMatchObject({ libres: 1, reservas: [] });
    await panel.registrar(venta(p.talles));
    expect(await panel.venta(await idWeb(o.numero))).toMatchObject({ estado: 'vencido' });
  });

  it('una reserva con seña aparta la prenda en la web y no vence nunca sola', async () => {
    const p = await m.prenda();
    const { id } = await panel.registrar(venta(p.talles, { entrega: 'retira', pagos: [{ monto: 1_000_000, medio: transferencia }], hasta: HOY }));
    await m.hora(new Date(Date.now() + 90 * 86_400_000));
    await m.base.llamar('liberar_vencidas', {}, 'servidor');
    expect(await motivo(enLaWeb(p.talles))).toBe('agotada');
    expect(await panel.venta(id)).toMatchObject({ estado: 'reservado', saldo: PRECIO - 1_000_000, venceEn: null, pagos: [{ tipo: 'sena', monto: 1_000_000 }] });
  });

  it('una reserva sin seña se suelta sola al terminar el día elegido, y no antes', async () => {
    const p = await m.prenda();
    const manana = sumarDias(HOY, 1);
    const { id } = await panel.registrar(venta(p.talles, { entrega: 'retira', pagos: [], hasta: manana }));
    await m.hora(new Date(`${manana}T23:59:00-03:00`));
    expect(await panel.venta(id)).toMatchObject({ estado: 'reservado' });
    await m.hora(new Date(`${sumarDias(manana, 1)}T00:00:01-03:00`));
    expect(await panel.venta(id)).toMatchObject({ estado: 'vencido', saldo: 0 });
    expect(await motivo(enLaWeb(p.talles))).toBe('ok');
  });

  it('vende dos unidades del mismo talle, y no más de las que hay', async () => {
    const p = await m.prenda({ unidades: 2 });
    expect((await falla(panel.registrar(venta([p.talles[0]!, p.talles[0]!, p.talles[0]!]))))!.motivo).toBe('ocupada');
    expect(await libres(p.id)).toEqual([2]);
    await panel.registrar(venta([p.talles[0]!, p.talles[0]!]));
    expect(await libres(p.id)).toEqual([0]);
  });

  it('se puede vender una prenda que todavía no se publicó, y vendida deja de figurar entre las que faltan publicar', async () => {
    const sinPublicar = async () => (await panel.hoy()).borradores;
    const antes = await sinPublicar();
    const p = await m.prenda({ publicar: false, talles: ['S', 'M'] });
    expect(await sinPublicar()).toBe(antes + 1);
    expect(await motivo(panel.registrar(venta([p.talles[0]!])))).toBe('ok');
    expect(await sinPublicar()).toBe(antes + 1); // Todavía queda una para vender.
    const { id } = await panel.registrar(venta([p.talles[1]!]));
    expect(await sinPublicar()).toBe(antes);
    await cancelar(id, { monto: PRECIO, medio: efectivo });
    expect(await sinPublicar()).toBe(antes + 1);
  });

  it('una venta que se lleva debiendo una parte queda entregada, con su saldo', async () => {
    const { id } = await panel.registrar(venta((await m.prenda()).talles, { pagos: [{ monto: 2_000_000, medio: efectivo }] }));
    expect(await panel.venta(id)).toMatchObject({ estado: 'entregado', saldo: 2_500_000 });
    expect((await panel.hoy()).porCobrar.some((v) => v.id === id)).toBe(true);
    await cobrar(id, 2_500_000);
    expect(await panel.venta(id)).toMatchObject({ estado: 'entregado', saldo: 0 });
  });

  it('con envío y descuento, el total y el estado quedan bien', async () => {
    const p = await m.prenda();
    const { id } = await panel.registrar(venta(p.talles, { canal: 'instagram', entrega: 'envio', envio: 500_000, envioForma: 'Correo', descuento: 450_000, pagos: [{ monto: 2_000_000, medio: efectivo }, { monto: 2_550_000, medio: transferencia }] }));
    expect(await panel.venta(id)).toMatchObject({ estado: 'pagado', canal: 'instagram', entrega: 'coordinar', subtotal: PRECIO, descuento: 450_000, envio: 500_000, total: 4_550_000, saldo: 0, entregadaEl: null });
  });

  it('rechaza lo que no cierra: sin precio, descuento o cobro de más, fecha que no llegó, prenda que no existe', async () => {
    const { talles } = await m.prenda();
    const casos: [Partial<VentaNueva>, string][] = [
      [{ lineas: [] }, 'bolsa_vacia'], [{ lineas: [{ talle: talles[0]!, precio: 0 }] }, 'sin_precio'], [{ lineas: [{ talle: randomUUID(), precio: 100 }] }, 'no_existe'],
      [{ descuento: PRECIO + 1 }, 'descuento_de_mas'], [{ descuento: -1 }, 'descuento_de_mas'], [{ pagos: [{ monto: PRECIO + 1, medio: efectivo }] }, 'cobro_de_mas'],
      [{ pagos: [{ monto: 0, medio: efectivo }] }, 'datos_incompletos'], [{ pagos: [{ monto: 100, medio: randomUUID() }] }, 'medio_no_disponible'],
      [{ fecha: sumarDias(HOY, 1) }, 'fecha_invalida'], [{ canal: 'web' as never }, 'datos_incompletos'],
    ];
    for (const [c, esperado] of casos) expect([esperado, await motivo(panel.registrar(venta(talles, c)))]).toEqual([esperado, esperado]);
    expect(await motivo(panel.registrar(venta(talles)))).toBe('ok');
  });
});

describe('R18 · cada operación, una sola vez', () => {
  it('una venta mandada tres veces, porque la respuesta no llegaba, entra una sola', async () => {
    const p = await m.prenda({ unidades: 3 });
    const v = venta(p.talles);
    const r = [await panel.registrar(v), await panel.registrar(v), await panel.registrar(v)];
    expect(new Set(r.map((x) => x.numero)).size).toBe(1);
    expect(await libres(p.id)).toEqual([2]);
    expect((await panel.venta(r[0]!.id))!.pagos).toHaveLength(1);
  });

  it('si la primera vez no se pudo, el mismo intento se puede repetir', async () => {
    const p = await m.prenda();
    const o = await enLaWeb(p.talles);
    const v = venta(p.talles);
    expect(await motivo(panel.registrar(v))).toBe('ocupada');
    await cancelar(await idWeb(o.numero));
    expect(await motivo(panel.registrar(v))).toBe('ok');
  });

  it('cobros, cambios, cancelaciones, gastos y caja repetidos cuentan una sola vez', async () => {
    const [a, b] = [await m.prenda(), await m.prenda()];
    const { id } = await panel.registrar(venta(a.talles, { entrega: 'retira', pagos: [] }));
    const veces = async (f: () => Promise<unknown>) => { await f(); await f(); await f(); };
    const cobro = { intento: randomUUID(), id, cobrado: 0, monto: 1_000_000, medio: efectivo, fecha: null };
    await veces(() => panel.cobrar(cobro));
    expect(await panel.venta(id)).toMatchObject({ cobrado: 1_000_000 });
    const c = await cambio(id, { devueltas: [{ linea: (await panel.venta(id))!.lineas[0]!.id, como: 'vuelve' }], nuevas: [{ talle: b.talles[0]!, precio: PRECIO }], cobro: { monto: 500_000, medio: efectivo } });
    await veces(() => panel.cambiarPrendas(c));
    expect(await panel.venta(id)).toMatchObject({ cobrado: 1_500_000, total: PRECIO });
    expect([await libres(a.id), await libres(b.id)]).toEqual([[1], [0]]);
    const baja = { intento: randomUUID(), id, cobrado: 1_500_000, fallas: [], reintegro: { monto: 1_500_000, medio: efectivo } };
    await veces(() => panel.cancelar(baja));
    expect(await panel.venta(id)).toMatchObject({ estado: 'cancelado', cobrado: 0, saldo: 0 });
    expect(await libres(b.id)).toEqual([1]);

    const hay = async () => (await panel.caja()).medios.find((x) => x.id === transferencia)!.hay;
    const antes = await hay();
    const [gasto, ingreso, aporte] = [{ intento: randomUUID(), id: null, version: null, fecha: null, categoria: 'Envíos', detalle: 'Correo', monto: 300, medio: transferencia },
      { intento: randomUUID(), fecha: null, detalle: 'Venta de perchas', monto: 1000, medio: transferencia }, { intento: randomUUID(), tipo: 'aporte' as const, monto: 5000, medio: transferencia, nota: '', fecha: null }];
    await veces(() => panel.guardarGasto(gasto)); await veces(() => panel.guardarIngreso(ingreso)); await veces(() => panel.moverCaja(aporte));
    expect(await hay() - antes).toBe(5000 + 1000 - 300);
  });

  it('si al reintentar cambió algo, no se da por hecho: avisa cuál había entrado y no toca nada', async () => {
    const [a, b] = [await m.prenda(), await m.prenda()];
    const v = venta(a.talles);
    const { id, numero } = await panel.registrar(v);
    // Se cortó la respuesta, sumó otra prenda y volvió a tocar: si contestara "ya está", esa prenda saldría sin venta.
    const otra = venta([...a.talles, ...b.talles], { intento: v.intento, pagos: [{ monto: PRECIO, medio: efectivo }] });
    const f = await falla(panel.registrar(otra));
    expect([f?.motivo, f?.detalle]).toEqual(['ya_habia_entrado', { id, numero }]);
    expect([await libres(a.id), await libres(b.id)]).toEqual([[0], [1]]);
    expect((await panel.venta(id))!.lineas).toHaveLength(1);

    const intento = randomUUID();
    const gasto = { intento, id: null, version: null, fecha: null, categoria: 'Envíos', detalle: 'Correo', monto: 300, medio: efectivo };
    await panel.guardarGasto(gasto);
    expect(await motivo(panel.guardarGasto({ ...gasto, monto: 900 }))).toBe('ya_habia_entrado');
  });

  it('un cambio que se reintenta es el mismo aunque la venta ya haya cambiado', async () => {
    const [a, b] = [await m.prenda(), await m.prenda()];
    const { id } = await panel.registrar(venta(a.talles));
    const linea = (await panel.venta(id))!.lineas[0]!.id;
    // Lo que manda la pantalla: la diferencia que mostró. Leído de nuevo, da exactamente lo mismo.
    const escrito = cambioEscrito(JSON.parse(JSON.stringify({ intento: randomUUID(), version: (await vista(id)).version, devueltas: [{ linea, como: 'vuelve' }], nuevas: [{ talle: b.talles[0]!, precio: '30.000' }], sale: 'llevada', saldo: 3_000_000 - PRECIO, medio: efectivo, monto: null })));
    const r = [leerCambio(escrito, id), leerCambio(escrito, id)];
    for (const x of r) { if ('errores' in x) throw new Error('no se leyó'); await panel.cambiarPrendas(x.cambio); }
    expect(await panel.venta(id)).toMatchObject({ total: 3_000_000, cobrado: 3_000_000, saldo: 0 });
    expect([await libres(a.id), await libres(b.id)]).toEqual([[1], [0]]);
  });

  it('una prenda y una clienta nuevas: lo mismo entra una vez, y con un dato corregido avisa cuál había entrado', async () => {
    const prenda = { id: null, nueva: randomUUID(), version: null, slug: 'saco-nuevo', nombre: 'Saco nuevo', descripcion: '', tipo: 'Sacos', color: 'Negro', precio: PRECIO, combina: [], talles: [{ id: null, nombre: 'M', medidas: '', libres: 1, libresVistas: 0 }] };
    const { id, slug } = await panel.guardarPrenda(prenda);
    expect(await panel.guardarPrenda(prenda)).toEqual({ id, slug });
    expect(await falla(panel.guardarPrenda({ ...prenda, precio: 5_400_000 }))).toMatchObject({ motivo: 'ya_habia_entrado', detalle: { id, slug } });
    expect([(await panel.prenda(id))!.precio, await libres(id)]).toEqual([PRECIO, [1]]);
    const clienta = { id: null, nueva: randomUUID(), version: null, nombre: 'Irma Prueba', telefono: '3814111222', instagram: '', mail: '', localidad: '', talles: '', notas: '', aceptaDatos: false };
    const ficha = await panel.guardarClienta(clienta);
    expect(await falla(panel.guardarClienta({ ...clienta, telefono: '3814111333' }))).toMatchObject({ motivo: 'ya_habia_entrado', detalle: { id: ficha.id } });
    expect((await panel.clienta(ficha.id))!.telefono).toBe('3814111222');
  });

  it('"Dar una hora más" tocado dos veces es una hora', async () => {
    const id = await idWeb((await enLaWeb((await m.prenda()).talles)).numero);
    const { venceEn } = await vista(id);
    const una = { intento: randomUUID(), id, minutos: 60 };
    const { hasta } = await panel.extender(una);
    expect(await panel.extender(una)).toEqual({ hasta });
    expect(Date.parse((await vista(id)).venceEn!) - Date.parse(venceEn!)).toBe(3_600_000);
    expect(await motivo(panel.extender({ ...una, minutos: 1440 }))).toBe('ya_habia_entrado');
  });

  it('sin número de intento, no se hace nada', async () => {
    expect(await motivo(panel.registrar({ ...venta((await m.prenda()).talles), intento: undefined as never }))).toBe('datos_incompletos');
  });
});

describe('R9 · pagos', () => {
  it('un pedido web que se paga por partes: con la primera deja de vencer, con la última queda pagado y sale un solo aviso', async () => {
    const o = await enLaWeb((await m.prenda()).talles);
    const id = await idWeb(o.numero);
    const avisos = async () => (await m.conexion.consultar(`select 1 from tienda.avisos where pedido_id = $1 and tipo = 'pagado'`, [id])).length;
    await cobrar(id, 1_000_000, { medio: transferencia });
    expect(await panel.venta(id)).toMatchObject({ estado: 'reservado', venceEn: null, saldo: PRECIO - 1_000_000 });
    expect(await avisos()).toBe(0);
    await cobrar(id, PRECIO - 1_000_000, { medio: transferencia });
    expect(await panel.venta(id)).toMatchObject({ estado: 'pagado', saldo: 0, pagos: [{ tipo: 'sena' }, { tipo: 'saldo' }] });
    expect(await avisos()).toBe(1);
    expect(await motivo(cobrar(id, 100))).toBe('cobro_de_mas');
  });

  it('marcar pagado anota el cobro entero con el medio que eligió la clienta', async () => {
    const o = await enLaWeb((await m.prenda()).talles, { pago: 'transferencia' });
    const id = await idWeb(o.numero);
    await panel.marcarPagado(id, false);
    expect(await panel.venta(id)).toMatchObject({ estado: 'pagado', pagos: [{ tipo: 'total', monto: PRECIO, medio: 'Transferencia', quien: 'Equipo' }] });
    expect(await motivo(panel.marcarPagado(id, false))).toBe('paso_no_permitido');
  });

  it('sacar un cobro mal cargado devuelve la venta a donde estaba, y no deja la caja en negativo', async () => {
    const p = await m.prenda();
    const o = await enLaWeb(p.talles);
    const id = await idWeb(o.numero);
    const avisos = async () => (await m.conexion.consultar<{ tipo: string }>('select tipo from tienda.avisos where pedido_id = $1 order by tipo', [id])).map((x) => x.tipo);
    await panel.marcarPagado(id, false);
    expect(await avisos()).toEqual(['confirmado', 'pagado']);
    await panel.quitarPago((await panel.venta(id))!.pagos[0]!.id);
    const v = (await panel.venta(id))!;
    expect(v).toMatchObject({ estado: 'reservado', cobrado: 0 });
    expect(Date.parse(v.venceEn!)).toBeGreaterThan(Date.now());
    expect(await avisos(), 'el mail que todavía no salió ya no sale').toEqual(['confirmado']);
    await panel.marcarPagado(id, false);
    await cancelar(id, { monto: PRECIO, medio: efectivo });
    const cobro = (await panel.venta(id))!.pagos.find((x) => x.tipo === 'total')!;
    expect(await motivo(panel.quitarPago(cobro.id))).toBe('primero_el_reintegro');
  });

  it('sin la seña mal cargada, la reserva de la web vuelve a tener plazo, y si nadie la paga se suelta', async () => {
    for (const senas of [[1_000_000], [2_000_000, PRECIO - 2_000_000]]) { // Una parte, o las dos con las que ya estaba paga.
      const p = await m.prenda();
      const id = await idWeb((await enLaWeb(p.talles)).numero);
      for (const x of senas) await cobrar(id, x);
      for (const x of (await vista(id)).pagos) { expect((await vista(id)).venceEn).toBeNull(); await panel.quitarPago(x.id); }
      const v = await vista(id);
      expect(v).toMatchObject({ estado: 'reservado', cobrado: 0 });
      expect(Date.parse(v.venceEn!)).toBeGreaterThan(Date.now());
      await m.hora(new Date(Date.now() + 30 * 86_400_000));
      await m.base.llamar('liberar_vencidas', {}, 'servidor');
      expect([(await vista(id)).estado, await seOfrece(p.id), (await panel.hoy()).porCobrar.some((x) => x.id === id)]).toEqual(['vencido', true, false]);
      await m.hora(null);
    }
  });

  it('si queda otra parte cobrada, sigue sin vencer; y una reserva con fecha vuelve a la fecha que tenía', async () => {
    const id = await idWeb((await enLaWeb((await m.prenda()).talles)).numero);
    await cobrar(id, 1_000_000); await cobrar(id, 500_000);
    await panel.quitarPago((await vista(id)).pagos[0]!.id);
    expect(await vista(id)).toMatchObject({ estado: 'reservado', venceEn: null });
    const guardada = await panel.registrar(venta((await m.prenda()).talles, { entrega: 'retira', pagos: [], hasta: sumarDias(HOY, 3) }));
    const { venceEn } = await vista(guardada.id);
    await cobrar(guardada.id, 1_000_000);
    await panel.quitarPago((await vista(guardada.id)).pagos[0]!.id);
    expect((await vista(guardada.id)).venceEn).toBe(venceEn);
    // También si en el medio estuvo paga, con el envío cobrado aparte.
    const conEnvio = await panel.registrar(venta((await m.prenda()).talles, { entrega: 'envio', pagos: [], hasta: sumarDias(HOY, 3) }));
    await cobrar(conEnvio.id, PRECIO); await corregir(conEnvio.id, { envio: 500_000 }); await cobrar(conEnvio.id, 500_000);
    for (const x of (await vista(conEnvio.id)).pagos) await panel.quitarPago(x.id);
    expect(await vista(conEnvio.id)).toMatchObject({ estado: 'reservado', venceEn });
  });

  it('si se saca una devolución de plata mal cargada y con eso queda paga, vuelve a contar como venta', async () => {
    const { id } = await panel.registrar(venta([...(await m.prenda()).talles, ...(await m.prenda()).talles], { entrega: 'retira', pagos: [{ monto: PRECIO, medio: efectivo }, { monto: PRECIO, medio: transferencia }] }));
    await cambiar(id, { devueltas: [{ linea: (await vista(id)).lineas[0]!.id, como: 'vuelve' }], reintegro: { monto: PRECIO, medio: efectivo } });
    const [uno, , devuelto] = (await vista(id)).pagos;
    await panel.quitarPago(uno!.id);
    expect(await vista(id)).toMatchObject({ estado: 'reservado', cobrado: 0 });
    await panel.quitarPago(devuelto!.id);
    expect(await vista(id)).toMatchObject({ estado: 'pagado', cobrado: PRECIO });
    expect((await panel.hoy()).ventas.some((v) => v.id === id)).toBe(true);
  });

  it('lo que la clienta ya tiene no vuelve a la tienda por sacar un cobro: queda por cobrar', async () => {
    const [vestido, remera, otra] = [await m.prenda({ nombre: 'Vestido que se queda' }), await m.prenda({ nombre: 'Remera que vuelve' }), await m.prenda()];
    const id = await idWeb((await enLaWeb([...vestido.talles, ...remera.talles])).numero);
    await panel.marcarPagado(id, false); await panel.avanzar(id, 'entregado');
    const linea = (await vista(id)).lineas.find((l) => l.nombre === 'Remera que vuelve')!.id;
    await cambiar(id, { devueltas: [{ linea, como: 'vuelve' }], nuevas: [{ talle: otra.talles[0]!, precio: PRECIO }], sale: 'envio' });
    await panel.quitarPago((await vista(id)).pagos[0]!.id);
    await m.hora(new Date(Date.now() + 30 * 86_400_000));
    await m.base.llamar('liberar_vencidas', {}, 'servidor');
    expect([(await vista(id)).estado, await seOfrece(vestido.id), (await panel.hoy()).porCobrar.some((x) => x.id === id)]).toEqual(['pagado', false, true]);
  });

  it('un pago que llega cuando otra ya se la llevó queda a favor de la clienta, y se le puede devolver', async () => {
    const p = await m.prenda();
    const id = await idWeb((await enLaWeb(p.talles)).numero);
    await m.hora(new Date(Date.now() + 2 * 3_600_000));
    await panel.registrar(venta(p.talles));
    expect(await motivo(cobrar(id, PRECIO))).toBe('vencido_ocupado');
    expect(await motivo(cobrar(id, PRECIO, { igual: true }))).toBe('vencido_ocupado');
    await cobrar(id, PRECIO, { aFavor: true });
    expect(await vista(id)).toMatchObject({ estado: 'vencido', cobrado: PRECIO, saldo: -PRECIO });
    expect((await panel.hoy()).aFavor.map((x) => x.id)).toContain(id);
    expect(await libres(p.id)).toEqual([0]);
    await cobrar(id, PRECIO, { reintegro: true });
    expect(await vista(id)).toMatchObject({ estado: 'vencido', cobrado: 0, saldo: 0 });
  });

  it('el envío que se acordó después se suma al total y se cobra aparte', async () => {
    const o = await enLaWeb((await m.prenda()).talles, { entrega: 'coordinar', direccion: { calle: 'Calle 1', localidad: 'Localidad', provincia: 'Provincia' } });
    const id = await idWeb(o.numero);
    await panel.marcarPagado(id, false);
    const v = (await panel.venta(id))!;
    expect(v).toMatchObject({ envio: null, saldo: 0 });
    const correccion = { id, version: v.version, canal: v.canal, fecha: null, descuento: 0, envio: 600_000, envioForma: 'Correo', notas: '', entregadaEl: null, ficha: v.ficha?.id ?? null, clienta: null };
    await panel.corregir(correccion);
    expect(await panel.venta(id)).toMatchObject({ estado: 'pagado', envio: 600_000, total: PRECIO + 600_000, saldo: 600_000 });
    expect(await motivo(panel.corregir(correccion))).toBe('cambio_en_el_medio');
    await panel.avanzar(id, 'preparado');
    expect(await motivo(panel.avanzar(id, 'enviado'))).toBe('con_saldo');
    await cobrar(id, 600_000);
    await panel.avanzar(id, 'enviado');
    expect(await panel.venta(id)).toMatchObject({ estado: 'enviado', saldo: 0 });
  });

  it('entregar algo que todavía se debe pide confirmarlo', async () => {
    const { id } = await panel.registrar(venta((await m.prenda()).talles, { entrega: 'retira', pagos: [{ monto: 100_000, medio: efectivo }] }));
    expect((await falla(panel.avanzar(id, 'entregado')))).toMatchObject({ motivo: 'con_saldo', detalle: PRECIO - 100_000 });
    await panel.avanzar(id, 'entregado', true);
    expect(await panel.venta(id)).toMatchObject({ estado: 'entregado', entregadaEl: HOY, saldo: PRECIO - 100_000 });
  });
});

describe('R19 · cambios, devoluciones y cancelaciones', () => {
  const vendida = async (cuantas = 1, c: Partial<VentaNueva> = {}) => {
    const prendas = await Promise.all(Array.from({ length: cuantas }, () => m.prenda()));
    const { id } = await panel.registrar(venta(prendas.map((p) => p.talles[0]!), c));
    return { id, prendas, lineas: (await panel.venta(id))!.lineas };
  };

  it('devolver una de dos: vuelve al stock una vez, el descuento baja en proporción y se devuelve lo que se pagó por esa', async () => {
    const { id, prendas, lineas } = await vendida(2, { descuento: 900_000, pagos: [{ monto: 8_100_000, medio: efectivo }] });
    const { saldo } = await cambiar(id, { devueltas: [{ linea: lineas[0]!.id, como: 'vuelve' }], reintegro: { monto: 4_050_000, medio: efectivo } });
    expect(saldo).toBe(0);
    expect(await panel.venta(id)).toMatchObject({ estado: 'entregado', subtotal: PRECIO, descuento: 450_000, total: 4_050_000, cobrado: 4_050_000 });
    expect([await libres(prendas[0]!.id), await libres(prendas[1]!.id)]).toEqual([[1], [0]]);
    expect(await motivo(cambiar(id, { devueltas: [{ linea: lineas[0]!.id, como: 'vuelve' }], nuevas: [{ talle: (await m.prenda()).talles[0]!, precio: 100 }] }))).toBe('ya_devuelta');
    expect(await libres(prendas[0]!.id)).toEqual([1]);
    expect(await motivo(enLaWeb(prendas[0]!.talles))).toBe('ok');
  });

  it('cambiar por una más cara: vuelve una, sale la otra, se cobra la diferencia y corren de nuevo los días de cambio', async () => {
    const { id, prendas, lineas } = await vendida(1, { fecha: sumarDias(HOY, -5) });
    const otra = await m.prenda({ precio: 6_000_000 });
    expect(await panel.venta(id)).toMatchObject({ cambioHasta: sumarDias(HOY, 5) });
    await cambiar(id, { devueltas: [{ linea: lineas[0]!.id, como: 'vuelve' }], nuevas: [{ talle: otra.talles[0]!, precio: 6_000_000 }], cobro: { monto: 1_500_000, medio: transferencia } });
    expect(await panel.venta(id)).toMatchObject({ estado: 'entregado', total: 6_000_000, saldo: 0, fecha: sumarDias(HOY, -5), entregadaEl: HOY, cambioHasta: sumarDias(HOY, 10) });
    expect([await libres(prendas[0]!.id), await libres(otra.id)]).toEqual([[1], [0]]);
  });

  it('cambiar por una más barata: la diferencia se devuelve o queda a favor, y nunca se devuelve de más', async () => {
    const { id, lineas } = await vendida(1, { clienta: CUALQUIERA });
    const otra = await m.prenda({ precio: 3_000_000 });
    const c = { devueltas: [{ linea: lineas[0]!.id, como: 'vuelve' as const }], nuevas: [{ talle: otra.talles[0]!, precio: 3_000_000 }] };
    expect(await motivo(cambiar(id, { ...c, reintegro: { monto: 1_500_001, medio: efectivo } }))).toBe('reintegro_de_mas');
    expect(await cambiar(id, c)).toEqual({ saldo: -1_500_000 });
    expect((await panel.hoy()).aFavor.map((v) => v.id)).toContain(id);
    expect(await motivo(cobrar(id, 1_500_001, { reintegro: true }))).toBe('reintegro_de_mas');
    await cobrar(id, 1_500_000, { reintegro: true });
    expect(await panel.venta(id)).toMatchObject({ saldo: 0, cobrado: 3_000_000 });
  });

  it('si la prenda nueva ya la tiene otra, no se cambia nada: ni la que volvía ni la plata', async () => {
    const { id, prendas, lineas } = await vendida();
    const ocupada = await m.prenda();
    await enLaWeb(ocupada.talles);
    const antes = await panel.venta(id);
    expect(await motivo(cambiar(id, { devueltas: [{ linea: lineas[0]!.id, como: 'vuelve' }], nuevas: [{ talle: ocupada.talles[0]!, precio: PRECIO }] }))).toBe('ocupada');
    expect(await panel.venta(id)).toEqual(antes);
    expect(await libres(prendas[0]!.id)).toEqual([0]);
  });

  it('la que vuelve con una falla se da de baja y no se vuelve a ofrecer; se cambia por otra igual', async () => {
    const p = await m.prenda({ unidades: 2 });
    const { id } = await panel.registrar(venta(p.talles));
    const linea = (await panel.venta(id))!.lineas[0]!.id;
    await cambiar(id, { devueltas: [{ linea, como: 'falla' }], nuevas: [{ talle: p.talles[0]!, precio: PRECIO }] });
    expect(await libres(p.id)).toEqual([0]);
    expect((await panel.prenda(p.id))!.talles[0]).toMatchObject({ unidades: 1, vendidas: 1 });
    expect(await panel.venta(id)).toMatchObject({ saldo: 0, lineas: [{ devolucion: 'falla' }, { devolucion: null }] });
  });

  it('si la nueva se manda por correo, la venta vuelve a estar para preparar', async () => {
    const { id, lineas } = await vendida(1, { entrega: 'envio', envio: 0 });
    await panel.avanzar(id, 'preparado'); await panel.avanzar(id, 'enviado'); await panel.avanzar(id, 'entregado');
    await cambiar(id, { devueltas: [{ linea: lineas[0]!.id, como: 'vuelve' }], nuevas: [{ talle: (await m.prenda()).talles[0]!, precio: PRECIO }], sale: 'envio' });
    expect(await panel.venta(id)).toMatchObject({ estado: 'pagado', entregadaEl: null, cambioHasta: null, saldo: 0 });
    await panel.avanzar(id, 'preparado');
  });

  it('"Se la mandamos" en una compra que era para retirar: pasa a ser un envío, se cobra, sale y el mail lo dice', async () => {
    const id = await idWeb((await enLaWeb((await m.prenda()).talles)).numero);
    await panel.marcarPagado(id, false); await panel.avanzar(id, 'entregado');
    await cambiar(id, { devueltas: [{ linea: (await vista(id)).lineas[0]!.id, como: 'vuelve' }], nuevas: [{ talle: (await m.prenda()).talles[0]!, precio: PRECIO }], sale: 'envio' });
    expect(await vista(id)).toMatchObject({ estado: 'pagado', entrega: 'coordinar', envio: null, huboEntrega: true });
    await corregir(id, { envio: 500_000, envioForma: 'Correo' });
    await cobrar(id, 500_000);
    await panel.avanzar(id, 'preparado'); await panel.avanzar(id, 'enviado');
    const mails = (await m.conexion.consultar<{ tipo: string }>('select tipo from tienda.avisos where pedido_id = $1', [id])).map((x) => x.tipo);
    expect([mails.includes('enviado'), mails.includes('listo')]).toEqual([true, false]);
  });

  it('la que volvió con una falla y se arregla vuelve al stock una vez, y no cuenta como otra compra', async () => {
    const p = await m.prenda();
    await panel.guardarPrenda(formulario((await panel.prenda(p.id))!, { costo: 1_000_000, viajeNuevo: { nombre: 'De diciembre', fecha: '2026-12-01' } }));
    const invertido = async () => (await panel.inversion()).find((c) => c.viaje?.nombre === 'De diciembre')!.invertido;
    const { id, numero } = await panel.registrar(venta(p.talles));
    await cancelar(id, { monto: PRECIO, medio: efectivo }, [(await vista(id)).lineas[0]!.id]);
    expect([await libres(p.id), await invertido()]).toEqual([[0], 1_000_000]);
    const [mala] = (await panel.prenda(p.id))!.fallas;
    expect(mala).toMatchObject({ talle: 'M', volvio: HOY, venta: id, numero });
    await panel.arreglarFalla(mala!.linea);
    expect([await libres(p.id), await invertido(), (await panel.prenda(p.id))!.fallas]).toEqual([[1], 1_000_000, []]);
    await panel.arreglarFalla(mala!.linea); // Tocado dos veces, es una.
    expect(await libres(p.id)).toEqual([1]);
    expect(await motivo(enLaWeb(p.talles))).toBe('ok');
  });

  it('en una reserva se puede cambiar o sumar una prenda antes de terminar de pagarla', async () => {
    const { id, prendas, lineas } = await vendida(1, { entrega: 'retira', pagos: [{ monto: 1_000_000, medio: efectivo }] });
    const [b, c] = [await m.prenda(), await m.prenda()];
    await cambiar(id, { devueltas: [{ linea: lineas[0]!.id, como: 'vuelve' }], nuevas: [{ talle: b.talles[0]!, precio: 1_000_000 }] });
    expect(await panel.venta(id)).toMatchObject({ estado: 'pagado', saldo: 0 }); // Con la seña ya alcanza.
    await cambiar(id, { nuevas: [{ talle: c.talles[0]!, precio: 500_000 }] });
    expect(await panel.venta(id)).toMatchObject({ total: 1_500_000, saldo: 500_000 });
    expect(await libres(prendas[0]!.id)).toEqual([1]);
  });

  it('devolver todo es cancelar: las prendas vuelven una vez, y la plata sale de la caja ese día', async () => {
    const { id, prendas, lineas } = await vendida(2);
    expect(await motivo(cambiar(id, { devueltas: lineas.map((l) => ({ linea: l.id, como: 'vuelve' })) }))).toBe('devuelve_todo');
    expect(await motivo(cancelar(id, { monto: 2 * PRECIO + 1, medio: efectivo }))).toBe('reintegro_de_mas');
    expect(await cancelar(id, { monto: 2 * PRECIO, medio: efectivo }, [lineas[1]!.id])).toEqual({ saldo: 0 });
    expect([await libres(prendas[0]!.id), await libres(prendas[1]!.id)]).toEqual([[1], [0]]);
    expect(await motivo(cancelar(id))).toBe('paso_no_permitido');
    expect(await libres(prendas[0]!.id)).toEqual([1]);
  });

  it('cancelar sin devolver la plata la deja a favor de la clienta, a la vista', async () => {
    const { id } = await vendida(1, { clienta: CUALQUIERA });
    expect(await cancelar(id)).toEqual({ saldo: -PRECIO });
    expect((await panel.hoy()).aFavor.map((v) => v.id)).toContain(id);
  });

  it('una compra web que se devuelve en el showroom sigue el mismo camino', async () => {
    const p = await m.prenda();
    const o = await enLaWeb(p.talles);
    const id = await idWeb(o.numero);
    await panel.marcarPagado(id, false);
    for (const paso of ['preparado', 'listo', 'entregado'] as const) await panel.avanzar(id, paso);
    await cancelar(id, { monto: PRECIO, medio: transferencia });
    expect(await m.base.llamar('ver_pedido', { codigo: o.codigo }, 'servidor')).toMatchObject({ estado: 'cancelado', saldo: 0 });
    expect(await motivo(enLaWeb(p.talles))).toBe('ok');
  });

  it('la cuenta que muestra la pantalla es la misma que hace la base', async () => {
    const azar = (n: number) => 1 + Math.floor(Math.random() * n);
    for (let i = 0; i < 25; i++) {
      const [a, b, c] = [await m.prenda(), await m.prenda(), await m.prenda()];
      const precios = [azar(900_000), azar(900_000)]; const nuevo = azar(1_900_000);
      const subtotal = precios[0]! + precios[1]!; const descuento = azar(subtotal);
      const cobrado = azar(subtotal - descuento + 1) - 1;
      const { id } = await panel.registrar(venta([], { lineas: [{ talle: a.talles[0]!, precio: precios[0]! }, { talle: b.talles[0]!, precio: precios[1]! }], descuento, pagos: cobrado ? [{ monto: cobrado, medio: efectivo }] : [] }));
      const salen = i % 2 ? [nuevo] : [];
      const esperada = cuentaDeCambio({ subtotal, descuento, envio: 0, cobrado }, [precios[0]!], salen);
      const { saldo } = await cambiar(id, { devueltas: [{ linea: (await panel.venta(id))!.lineas[0]!.id, como: 'vuelve' }], nuevas: salen.map((precio) => ({ talle: c.talles[0]!, precio })) });
      const v = (await panel.venta(id))!;
      expect({ subtotal: v.subtotal, descuento: v.descuento, total: v.total, saldo }).toEqual(esperada);
    }
  });
});

describe('R21 y R22 · que la plata del mes y la caja no se desarmen', () => {
  const MES = HOY.slice(0, 7);
  it('el costo que se carga después de vender entra en el margen del mes', async () => {
    const antes = await panel.finanzas(MES);
    const p = await m.prenda();
    await panel.registrar(venta(p.talles));
    expect((await panel.finanzas(MES)).sinCosto - antes.sinCosto).toBe(1);
    await panel.guardarPrenda(formulario((await panel.prenda(p.id))!, { costo: 2_000_000 }));
    const f = await panel.finanzas(MES);
    expect([f.costo - antes.costo, f.sinCosto - antes.sinCosto]).toEqual([2_000_000, 0]);
  });

  it('al corregir el descuento y la fecha juntos, queda la fecha que se escribió', async () => {
    const { id } = await panel.registrar(venta((await m.prenda()).talles, { entrega: 'retira', fecha: sumarDias(HOY, -40), pagos: [{ monto: PRECIO - 500_000, medio: efectivo }] }));
    await corregir(id, { descuento: 500_000, fecha: sumarDias(HOY, -35) });
    expect(await vista(id)).toMatchObject({ estado: 'pagado', fecha: sumarDias(HOY, -35), saldo: 0 });
  });

  it('en la planilla de cobros, lo que se devolvió resta: suma lo mismo que Finanzas', async () => {
    const { id } = await panel.registrar(venta((await m.prenda()).talles));
    await cancelar(id, { monto: PRECIO, medio: efectivo });
    const [fecha, monto] = ['Fecha', 'Monto'].map((t) => PLANILLAS.cobros.columnas.findIndex(([titulo]) => titulo === t));
    const suma = (await panel.exportar('cobros')).filter((f) => String(f[fecha!]).startsWith(MES)).reduce((n, f) => n + Number(f[monto!]), 0);
    expect(suma).toBe((await panel.finanzas(MES)).ingresos);
  });
});

describe('R20 · clientas', () => {
  it('el teléfono se entiende igual en la base que en la aplicación, lo escriban como lo escriban', async () => {
    const formas = ['3865 68-7508', '03865 15 68-7508', '+54 9 3865 687508', '549 3865 687508', '0054 9 3865 687508', '3865 15 687508', '11 5555-1234', '011 15 5555-1234', '381 555 1234', '0381 15 555 1234', '+54 381 5551234', '123', '', 'sin teléfono', '9999999999', '15 5551234'];
    for (const f of formas) {
      const [r] = await m.conexion.consultar<{ t: string }>('select tienda.telefono_corto($1) as t', [f]);
      expect([f, r!.t]).toEqual([f, telefonoWhatsApp(f)?.slice(3) ?? '']);
    }
  });

  it('una clienta que compra por dos canales tiene una sola ficha, con todo lo que compró', async () => {
    const [a, b, c] = [await m.prenda(), await m.prenda(), await m.prenda()];
    await panel.registrar(venta(a.talles, { clienta: { nombre: 'Elena Prueba', telefono: '381 15 444-0001', instagram: 'elena', aceptaDatos: true } }));
    await panel.registrar(venta(b.talles, { canal: 'whatsapp', clienta: { nombre: 'Elena P.', telefono: '+54 9 381 4440001', instagram: '', aceptaDatos: false } }));
    const o = await enLaWeb(c.talles, { nombre: 'Elena Prueba', telefono: '0381 4440001', mail: 'elena@prueba.test' });
    const mias = async () => (await panel.clientas()).filter((x) => x.nombre.startsWith('Elena'));
    expect(await mias()).toMatchObject([{ nombre: 'Elena Prueba', compras: 2, comprado: 2 * PRECIO }]);
    // La lista lleva lo que hace falta para encontrarla. El mail, las notas y lo demás, solo al abrir su ficha.
    expect(Object.keys((await mias())[0]!).sort()).toEqual(['aFavor', 'comprado', 'compras', 'debe', 'id', 'instagram', 'nombre', 'telefono', 'ultima']);
    expect(await panel.clienta((await mias())[0]!.id)).toMatchObject({ aceptaDatos: true, mail: '' });
    await panel.marcarPagado(await idWeb(o.numero), false);
    expect(await mias()).toMatchObject([{ compras: 3, comprado: 3 * PRECIO, ultima: HOY }]);
    expect((await panel.clienta((await mias())[0]!.id))!.ventas.map((v) => v.canal)).toEqual(['web', 'whatsapp', 'showroom']);
  });

  it('una reserva web que nadie pagó no carga una clienta', async () => {
    await enLaWeb((await m.prenda()).talles, { nombre: 'Curiosa Prueba' });
    expect((await panel.clientas()).some((x) => x.nombre === 'Curiosa Prueba')).toBe(false);
  });

  it('no deja cargar dos veces a la misma, y dice cuál es', async () => {
    const ficha = { id: null, nueva: randomUUID(), version: null, nombre: 'Flora Prueba', telefono: '3814440002', instagram: '', mail: 'flora@prueba.test', localidad: '', talles: '', notas: '', aceptaDatos: false };
    const { id } = await panel.guardarClienta(ficha);
    expect(await panel.guardarClienta(ficha)).toEqual({ id });
    for (const otra of [{ telefono: '0381 15 444-0002', mail: '' }, { telefono: '', mail: 'FLORA@prueba.test' }]) {
      expect(await falla(panel.guardarClienta({ ...ficha, nueva: randomUUID(), nombre: 'Flora', ...otra }))).toMatchObject({ motivo: 'clienta_repetida', detalle: { id, nombre: 'Flora Prueba' } });
    }
    const v = (await panel.clienta(id))!;
    await panel.guardarClienta({ ...ficha, id, version: v.version, localidad: 'Localidad' });
    expect(await motivo(panel.guardarClienta({ ...ficha, id, version: v.version, localidad: 'Otra' }))).toBe('cambio_en_el_medio');
  });

  it('borrar una clienta saca sus datos y deja las ventas; con algo pendiente, no se puede', async () => {
    const { id } = await panel.registrar(venta((await m.prenda()).talles, { clienta: { nombre: 'Gina Prueba', telefono: '3814440003', instagram: '', aceptaDatos: true }, pagos: [] }));
    const ficha = (await panel.venta(id))!.ficha!.id;
    expect(await motivo(panel.borrarClienta(ficha))).toBe('pedido_en_curso');
    await cobrar(id, PRECIO);
    await panel.borrarClienta(ficha);
    expect(await panel.venta(id)).toMatchObject({ nombre: 'Clienta', telefono: '', ficha: null, total: PRECIO });
    expect(await panel.clienta(ficha)).toBeNull();
  });

  it('quien borra su cuenta también sale de las fichas del equipo', async () => {
    const mail = 'hilda-ficha@prueba.test';
    const hilda = await m.persona(mail);
    const o = await enLaWeb((await m.prenda()).talles, { nombre: 'Hilda Prueba', mail, clienta: hilda.id });
    const id = await idWeb(o.numero);
    await panel.marcarPagado(id, false); await panel.avanzar(id, 'entregado');
    const suya = async () => (await panel.clientas()).filter((x) => x.nombre === 'Hilda Prueba').length;
    expect(await suya()).toBe(1);
    await m.base.llamar('olvidarme', {}, hilda);
    expect(await suya()).toBe(0);
    expect(await panel.venta(id)).toMatchObject({ nombre: 'Clienta', mail: '', total: PRECIO });
  });
});

describe('R23 · quién puede qué en el panel', () => {
  const SOLO_ADMINISTRADORAS = ['abrir_tienda', 'borrar_clienta', 'borrar_gasto', 'cerrar_caja', 'dar_acceso', 'guardar_ajustes', 'guardar_gasto', 'guardar_ingreso', 'guardar_medios', 'guardar_persona', 'mover_caja', 'panel_ajustes', 'panel_caja',
    'panel_equipo', 'panel_exportar', 'panel_finanzas', 'panel_inversion', 'poner_precios', 'quitar_pago', 'sacar_persona'];
  it('quien solo vende no entra a las finanzas, la caja, los ajustes ni el equipo, y sí a todo lo demás', async () => {
    const vende = await m.persona();
    await panel.guardarPersona({ mail: (await m.conexion.consultar<{ mail: string }>('select mail from cuentas.personas where id = $1', [vende.id]))[0]!.mail, nombre: 'Vende', rol: 'ventas' });
    const suyo = panelDe(m.base, vende.id);
    const filas = await m.conexion.consultar<{ f: string; admin: boolean }>(`select p.proname as f, pg_get_functiondef(p.oid) like '%tienda.exigir_administradora()%' as admin from pg_proc p
      where p.pronamespace = 'tienda'::regnamespace and pg_get_functiondef(p.oid) ~ 'perform tienda.exigir_(equipo|administradora)\\(\\)' and p.proname not like 'exigir%' order by 1`);
    expect(filas.filter((x) => x.admin).map((x) => x.f)).toEqual(SOLO_ADMINISTRADORAS);
    for (const { f, admin } of filas) {
      const r = await motivo(m.base.llamar(f, { id: vende.id }, vende));
      expect([f, r === 'solo_administradora']).toEqual([f, admin]);
      expect([f, r]).not.toEqual([f, 'sin_permiso']);
    }
    expect(await motivo(suyo.registrar(venta((await m.prenda()).talles)))).toBe('ok');
    await panel.sacarPersona(vende.id);
    expect(await motivo(suyo.ventas({}))).toBe('sin_permiso');
  });

  it('cada planilla que se baja queda anotada: quién y cuál', async () => {
    const bajadas = () => m.conexion.consultar(`select quien, datos ->> 'cual' as cual from tienda.registro where que = 'planilla bajada' order by id desc limit 2`);
    await panel.exportar('ventas'); await panel.exportar('clientas');
    expect(await bajadas()).toEqual([{ quien: m.duena.id, cual: 'clientas' }, { quien: m.duena.id, cual: 'ventas' }]);
  });

  it('quien solo vende no ve el costo de una prenda, y si la corrige no lo borra', async () => {
    const vende = await m.persona();
    await panel.guardarPersona({ mail: (await m.conexion.consultar<{ mail: string }>('select mail from cuentas.personas where id = $1', [vende.id]))[0]!.mail, nombre: 'Vende', rol: 'ventas' });
    const suyo = panelDe(m.base, vende.id);
    const { id } = await m.prenda({ nombre: 'Con costo' });
    await m.conexion.consultar('update tienda.prendas set costo = 1234567 where id = $1', [id]);
    expect((await panel.prenda(id))!.costo).toBe(1_234_567);
    const vista = (await suyo.prenda(id))!;
    expect(vista.costo).toBeNull();
    // Ningún listado de los que puede abrir lo trae.
    const o = await suyo.registrar(venta([vista.talles[0]!.id]));
    for (const [f, p] of [['panel_prendas', {}], ['panel_prenda', { id }], ['panel_para_vender', {}], ['panel_hoy', {}], ['panel_pedidos', {}], ['panel_pedido', { id: o.id }], ['panel_clientas', {}]] as const) {
      expect([f, JSON.stringify(await m.base.llamar(f, p, vende)).includes('1234567')]).toEqual([f, false]);
    }
    const talles = vista.talles.map((t) => ({ id: t.id, nombre: t.nombre, medidas: t.medidas, libres: 3, libresVistas: 0 }));
    const datos = { id, nueva: null, version: vista.version, nombre: 'Con costo y otro nombre', slug: vista.slug, descripcion: '', tipo: vista.tipo, color: vista.color, precio: vista.precio, talles, combina: [], costo: null, proveedor: '', viaje: null, notas: '' };
    await suyo.guardarPrenda(datos);
    expect(await panel.prenda(id)).toMatchObject({ nombre: 'Con costo y otro nombre', costo: 1_234_567 });
    await panel.sacarPersona(vende.id);
  });

  it('siempre queda una administradora', async () => {
    expect(await motivo(panel.sacarPersona(m.duena.id))).toBe('ultima_administradora');
    expect(await motivo(panel.guardarPersona({ id: m.duena.id, nombre: 'Equipo', rol: 'ventas' }))).toBe('ultima_administradora');
  });

  it('los medios de pago: uno usado no se borra, deja de ofrecerse, y lo que se movió hoy sigue en la caja; los dos de la web quedan siempre', async () => {
    const base = (await panel.medios()).map(({ id, nombre, activo }) => ({ id, nombre, activo }));
    const guardar = async (medios: { id: string | null; nombre: string; activo: boolean }[]) => panel.guardarMedios(medios, await panel.medios());
    await guardar([...base, { id: null, nombre: 'Usado', activo: true }, { id: null, nombre: 'Sin usar', activo: true }]);
    const usado = (await panel.medios()).find((x) => x.nombre === 'Usado')!.id;
    await panel.registrar(venta((await m.prenda()).talles, { pagos: [{ monto: PRECIO, medio: usado }] }));
    await panel.moverCaja({ intento: randomUUID(), tipo: 'retiro', monto: PRECIO, medio: usado, nota: '', fecha: null });
    await guardar([]);
    expect((await panel.medios()).map((x) => [x.nombre, x.activo])).toEqual([['Efectivo', false], ['Transferencia', false], ['Usado', false]]);
    expect((await panel.caja()).medios.find((x) => x.id === usado)).toMatchObject({ activo: false, entro: PRECIO, salio: PRECIO, hay: 0 });
    await guardar([...base, { id: null, nombre: 'usado', activo: true }]);
    expect((await panel.medios()).find((x) => x.id === usado)).toMatchObject({ nombre: 'Usado', activo: true });
    expect(await motivo(guardar([...base, { id: null, nombre: ' EFECTIVO', activo: true }]))).toBe('medio_repetido');
    await guardar(base);
  });
});
