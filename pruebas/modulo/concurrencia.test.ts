// PGlite atiende de a un pedido por vez, así que acá se usa un PostgreSQL de verdad con muchas conexiones a la vez.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Conexion } from '../../app/infraestructura/base.server.ts';
import { momento } from '../../app/dominio/cita.ts';
import { loQueDebe, loQueTieneAFavor } from '../../app/dominio/cuenta.ts';
import { hoy, sumarDias } from '../../app/dominio/plazo.ts';
import { citasDe } from '../../app/infraestructura/almacen-sql.server.ts';
import type { Panel, VentaNueva } from '../../app/aplicacion/puertos-panel.ts';
import { pasar } from '../../pase/pasar.ts';
import { noCoinciden } from './controles.ts';
import { CUALQUIERA, equipoDe, PRECIO } from './equipo.ts';
import { compra, motivo, mundo, type Creado, type Mundo } from './preparar.ts';
import { crearEn, levantar } from './postgres.ts';
import { sistemaViejo } from './sistema-viejo.ts';

const CONEXIONES = 24;
/** Cuántas veces PostgreSQL tuvo que cortar una operación porque dos se esperaban entre sí. La tienda reintenta, así que sin contarlas no se notarían. */
let trabas = 0;
const contada = (c: Conexion): Conexion => ({ consultar: c.consultar, transaccion: (tarea) => c.transaccion(tarea).catch((e: unknown) => { if ((e as { code?: string }).code === '40P01') trabas += 1; throw e; }) });
let m: Mundo, equipo: Awaited<ReturnType<typeof equipoDe>>, panel: Panel, efectivo: string, servidor: Awaited<ReturnType<typeof levantar>>;

beforeAll(async () => {
  servidor = await levantar();
  const abierta = await crearEn(servidor, CONEXIONES);
  m = await mundo({ ...abierta, web: contada(abierta.web) });
  equipo = await equipoDe(m); ({ panel, efectivo } = equipo);
}, 90_000);
afterEach(() => { const n = trabas; trabas = 0; expect(n, 'operaciones que se trabaron entre sí').toBe(0); });
afterAll(async () => { await m?.cerrar(); await servidor?.apagar(); });

const crear = (datos: object) => m.base.llamar<Creado>('crear_pedido', datos, 'servidor');
const contar = (motivos: string[]) => Object.fromEntries([...new Set(motivos)].map((x) => [x, motivos.filter((y) => y === x).length]));

describe('RNF11 · muchas a la vez', () => {
  it('40 clientas confirman la misma pieza única: una la consigue y 39 no', async () => {
    const p = await m.prenda();
    expect(contar(await Promise.all(Array.from({ length: 40 }, () => motivo(crear(compra(p.talles))))))).toEqual({ ok: 1, agotada: 39 });
  });

  it('con tres unidades, la consiguen exactamente tres', async () => {
    const p = await m.prenda({ unidades: 3 });
    expect(contar(await Promise.all(Array.from({ length: 40 }, () => motivo(crear(compra(p.talles))))))).toEqual({ ok: 3, agotada: 37 });
  });

  it('el mismo "Confirmar" mandado 12 veces a la vez crea un solo pedido', async () => {
    const datos = compra((await m.prenda()).talles);
    const r = await Promise.all(Array.from({ length: 12 }, () => crear(datos)));
    expect(new Set(r.map((x) => x.numero)).size).toBe(1);
    expect(r.filter((x) => !x.repetido)).toHaveLength(1);
  });

  it('el tope de prendas por conexión se cumple aunque lleguen todos los pedidos juntos', async () => {
    await m.prenda({ unidades: 40 }); // Con poco a la venta, el tope es la mitad de lo que hay.
    const pedidos = await Promise.all(Array.from({ length: 30 }, async () => compra((await m.prenda()).talles, { conexion: 'todos juntos' })));
    expect(contar(await Promise.all(pedidos.map((p) => motivo(crear(p)))))).toEqual({ ok: 20, demasiadas_en_la_conexion: 10 });
  });

  it('la misma foto mandada 12 veces a la vez queda una sola vez, y ninguna falla', async () => {
    const { id: prenda } = await m.prenda({ publicar: false });
    const foto = { prenda, clave: randomUUID().replaceAll('-', ''), formato: 'webp', ancho: 1080, alto: 1350, anchos: [320, 1080], alternativo: '' };
    const r = await Promise.all(Array.from({ length: 12 }, () => m.base.llamar<{ id: string }>('sumar_foto', foto, m.duena)));
    expect(new Set(r.map((x) => x.id)).size).toBe(1);
  });

  it('una reserva recién vencida la toma una sola, aunque la limpieza corra al mismo tiempo', async () => {
    const p = await m.prenda();
    const vieja = await crear(compra(p.talles));
    await m.conexion.consultar(`update tienda.pedidos set vence_en = now() - interval '1 second' where codigo = $1`, [vieja.codigo]);
    const limpieza = Array.from({ length: 6 }, () => motivo(m.base.llamar('liberar_vencidas', {}, 'servidor')));
    const compras = Array.from({ length: 30 }, () => motivo(crear(compra(p.talles))));
    expect(contar(await Promise.all(compras))).toEqual({ ok: 1, agotada: 29 });
    expect(contar(await Promise.all(limpieza))).toEqual({ ok: 6 });
  });

  it('un pago tardío y una compra nueva de la misma prenda: gana una de las dos, nunca las dos', async () => {
    for (let i = 0; i < 8; i++) {
      const p = await m.prenda();
      const o = await crear(compra(p.talles));
      await m.conexion.consultar(`update tienda.pedidos set vence_en = now() - interval '1 second' where codigo = $1`, [o.codigo]);
      const [f] = await m.conexion.consultar<{ id: string }>('select id from tienda.pedidos where codigo = $1', [o.codigo]);
      const r = await Promise.all([motivo(m.base.llamar('marcar_pagado', { id: f!.id, igual: true }, m.duena)), motivo(crear(compra(p.talles)))]);
      expect([['ok', 'agotada'], ['vencido_ocupado', 'ok']]).toContainEqual(r);
    }
  });

  it('bolsas mezcladas de varias prendas, con cancelaciones y limpieza en el medio: sin trabarse y sin vender de más', async () => {
    const prendas = await Promise.all(Array.from({ length: 8 }, (_, i) => m.prenda({ nombre: `Mezcla ${i}`, unidades: 1 + (i % 3) })));
    const talles = prendas.map((p) => p.talles[0]!);
    const alAzar = () => talles.filter(() => Math.random() < 0.4);
    const tareas = Array.from({ length: 160 }, async (_, i) => {
      if (i % 10 === 9) return motivo(m.base.llamar('liberar_vencidas', {}, 'servidor'));
      const elegidos = alAzar(); if (!elegidos.length) return 'ok';
      const o = await crear(compra(elegidos.sort(() => Math.random() - 0.5), { totalVisto: 4_500_000 * elegidos.length })).catch((e) => e);
      if (o instanceof Error) return (o as { motivo?: string }).motivo ?? `error: ${o.message}`;
      if (i % 3 === 0) await m.conexion.consultar(`update tienda.pedidos set vence_en = now() where codigo = $1`, [o.codigo]);
      if (i % 3 === 1) {
        const [f] = await m.conexion.consultar<{ id: string }>('select id from tienda.pedidos where codigo = $1', [o.codigo]);
        return motivo(m.base.llamar('cancelar_pedido', { id: f!.id, intento: randomUUID() }, m.duena));
      }
      return 'ok';
    });
    const r = contar(await Promise.all(tareas));
    expect(Object.keys(r).filter((k) => k !== 'ok' && k !== 'agotada')).toEqual([]);
    expect(r['ok']).toBeGreaterThan(20);
    const deMas = await m.conexion.consultar(`select t.id from tienda.talles t join tienda.reservas r on r.talle_id = t.id and r.liberada_en is null
      group by t.id having count(*) > t.unidades`);
    expect(deMas).toEqual([]);
  });

  it('con ocho pasadas a la vez, cada mail sale una sola vez', async () => {
    const tomar = () => m.base.llamar<{ id: string }[]>('tomar_avisos', {}, 'servidor');
    while ((await tomar()).length > 0);
    for (let i = 0; i < 12; i++) await crear(compra((await m.prenda()).talles));
    const ids = (await Promise.all(Array.from({ length: 8 }, tomar))).flat().map((a) => a.id);
    expect(ids).toHaveLength(12);
    expect(new Set(ids).size).toBe(12);
  });
});

const venta = (talles: string[], c: Partial<VentaNueva> = {}) => equipo.venta(talles, c);
const idDe = async (codigo: string) => (await m.conexion.consultar<{ id: string }>('select id from tienda.pedidos where codigo = $1', [codigo]))[0]!.id;

describe('R16, R18 y R19 · el showroom y la web a la vez', () => {
  it('una clienta en el showroom y otra en la web quieren la misma prenda en el mismo momento: la tiene una sola', async () => {
    const ganadoras = { showroom: 0, web: 0 };
    for (let i = 0; i < 24; i++) {
      const p = await m.prenda();
      const tareas = [() => motivo(panel.registrar(venta(p.talles))), () => motivo(crear(compra(p.talles)))];
      const orden = i % 2 ? [1, 0] : [0, 1];
      const r = await Promise.all(orden.map((k) => tareas[k]!()));
      const [enPersona, enLaWeb] = [r[orden.indexOf(0)], r[orden.indexOf(1)]];
      expect([['ok', 'agotada'], ['ocupada', 'ok']]).toContainEqual([enPersona, enLaWeb]);
      ganadoras[enPersona === 'ok' ? 'showroom' : 'web'] += 1;
    }
    expect(Math.min(ganadoras.showroom, ganadoras.web)).toBeGreaterThan(0); // Si ganara siempre la misma, no estarían a la vez.
    expect(await noCoinciden(m.conexion)).toEqual({});
  });

  it('dos vendedoras y diez clientas de la web por tres unidades: se venden tres', async () => {
    const p = await m.prenda({ unidades: 3 });
    const r = await Promise.all([...Array.from({ length: 4 }, () => motivo(panel.registrar(venta(p.talles)))), ...Array.from({ length: 10 }, () => motivo(crear(compra(p.talles))))]);
    expect(contar(r)['ok']).toBe(3);
  });

  it('la misma venta mandada 12 veces a la vez entra una sola', async () => {
    const p = await m.prenda({ unidades: 12 });
    const v = venta(p.talles);
    const r = await Promise.all(Array.from({ length: 12 }, () => panel.registrar(v)));
    expect(new Set(r.map((x) => x.numero)).size).toBe(1);
    expect((await panel.prenda(p.id))!.talles[0]).toMatchObject({ vendidas: 1 });
    expect((await panel.venta(r[0]!.id))!.pagos).toHaveLength(1);
  });

  it('dos personas del equipo devuelven la misma prenda a la vez: vuelve una sola', async () => {
    for (let i = 0; i < 8; i++) {
      const [p, otra] = [await m.prenda({ unidades: 2 }), await m.prenda({ unidades: 2 })];
      const { id } = await panel.registrar(venta(p.talles));
      const { version, lineas: [l] } = (await panel.venta(id))!;
      const linea = l!.id;
      const cambiar = () => motivo(panel.cambiarPrendas({ intento: randomUUID(), id, version, devueltas: [{ linea, como: 'vuelve' }], nuevas: [{ talle: otra.talles[0]!, precio: PRECIO }], sale: 'llevada', cobro: null, reintegro: null }));
      expect(contar(await Promise.all([cambiar(), cambiar()]))).toEqual({ ok: 1, cambio_en_el_medio: 1 });
      expect([(await panel.prenda(p.id))!.talles[0]!.vendidas, (await panel.prenda(otra.id))!.talles[0]!.vendidas]).toEqual([0, 1]);
    }
  });

  it('dos cobros del mismo saldo a la vez, o una cancelación y un cambio: se hace uno', async () => {
    for (let i = 0; i < 8; i++) {
      const [p, otra] = [await m.prenda(), await m.prenda()];
      const { id } = await panel.registrar(venta(p.talles, { entrega: 'retira', pagos: [] }));
      const cobrar = () => motivo(panel.cobrar({ intento: randomUUID(), id, cobrado: 0, monto: PRECIO, medio: efectivo, fecha: null }));
      expect(contar(await Promise.all([cobrar(), cobrar()]))).toEqual({ ok: 1, cambio_en_el_medio: 1 });
      const { version, lineas: [linea] } = (await panel.venta(id))!;
      const [a, b] = await Promise.all([
        motivo(panel.cancelar({ intento: randomUUID(), id, cobrado: PRECIO, fallas: [], reintegro: { monto: PRECIO, medio: efectivo } })),
        motivo(panel.cambiarPrendas({ intento: randomUUID(), id, version, devueltas: [{ linea: linea!.id, como: 'vuelve' }], nuevas: [{ talle: otra.talles[0]!, precio: PRECIO }], sale: 'llevada', cobro: null, reintegro: null }))]);
      expect(a).toBe('ok'); // Cancelar siempre se puede. El cambio entra solo si llegó primero.
      expect(['ok', 'paso_no_permitido']).toContain(b);
      expect(await panel.venta(id)).toMatchObject({ estado: 'cancelado', cobrado: 0 });
      expect([(await panel.prenda(p.id))!.talles[0]!.vendidas, (await panel.prenda(otra.id))!.talles[0]!.vendidas]).toEqual([0, 0]);
    }
    expect(await noCoinciden(m.conexion)).toEqual({});
  });

  it('la cuenta de una clienta, cobrada y usada por varias a la vez: la plata entra una vez y lo que tenía a favor se usa una vez (R27)', async () => {
    for (let i = 0; i < 6; i++) {
      const prendas = await Promise.all(Array.from({ length: 6 }, () => m.prenda()));
      const { id: ficha } = await panel.guardarClienta({ id: null, nueva: null, version: null, nombre: 'Cuenta Compartida', telefono: '', mail: '', instagram: '', localidad: '', talles: '', notas: '', aceptaDatos: false });
      const [favor] = await Promise.all(prendas.slice(0, 1).map((p) => panel.registrar(venta(p.talles, { ficha }))));
      await equipo.cancelar(favor!.id);
      for (const p of prendas.slice(1, 5)) await panel.registrar(venta(p.talles, { ficha, entrega: 'retira', pagos: [] }));
      const debe = 4 * PRECIO, antes = await equipo.hayEn(efectivo);
      const cobrar = () => motivo(panel.cobrarCuenta({ intento: randomUUID(), ficha, monto: debe - PRECIO, medio: efectivo, fecha: null, debe }));
      const usar = () => motivo(panel.usarAFavor({ intento: randomUUID(), ficha, debe, aFavor: PRECIO }));
      const registrar = () => motivo(panel.registrar(venta(prendas[5]!.talles, { ficha, aFavor: PRECIO, pagos: [] })));
      const r = await Promise.all([cobrar(), usar(), registrar(), cobrar(), usar(), cobrar(), usar()]);
      // Lo que tenía a favor lo usó una sola. Cobrar entró una vez, o ninguna si la cuenta ya había cambiado.
      const [cobros, usos] = [[r[0], r[3], r[5]], [r[1], r[2], r[4], r[6]]].map((l) => l.filter((x) => x === 'ok').length);
      expect(usos).toBe(1);
      expect(cobros).toBeLessThanOrEqual(1);
      expect(r.filter((x) => !['ok', 'cambio_en_el_medio'].includes(x))).toEqual([]);
      expect(await equipo.hayEn(efectivo) - antes).toBe(cobros! * (debe - PRECIO));
      const { ventas } = (await panel.cuenta(ficha))!;
      expect(ventas.reduce((n, v) => n + v.saldo!, 0)).toBe(debe - PRECIO - cobros! * (debe - PRECIO) + (r[2] === 'ok' ? PRECIO : 0));
    }
    expect(await noCoinciden(m.conexion)).toEqual({});
  });

  it('un día entero mezclado, todo a la vez: ventas, compras web, cobros, cuentas, cambios, devoluciones y reservas que vencen. Al final, todo coincide', async () => {
    const prendas = await Promise.all(Array.from({ length: 10 }, (_, i) => m.prenda({ nombre: `Día ${i}`, unidades: 1 + (i % 3) })));
    const talles = prendas.map((p) => p.talles[0]!);
    const uno = <T,>(l: T[]) => l[Math.floor(Math.random() * l.length)]!;
    const permitidas = ['ok', 'cambio_en_el_medio', 'agotada', 'ocupada', 'paso_no_permitido', 'ya_devuelta', 'cobro_de_mas', 'devuelve_todo', 'reintegro_de_mas', 'vencido_ocupado'];
    const hechas: string[] = [];
    // Dos clientas para todas las ventas: así sus cuentas cambian mientras otra las está cobrando.
    const fichas = await Promise.all([1, 2].map(async (n) => (await panel.guardarClienta({ id: null, nueva: null, version: null, nombre: `Clienta del día ${n}`, telefono: '', mail: '', instagram: '', localidad: '', talles: '', notas: '', aceptaDatos: false })).id));
    const deLaCuenta = async (i: number): Promise<string> => {
      const ficha = uno(fichas), { ventas } = (await panel.cuenta(ficha))!, [debe, aFavor] = [loQueDebe(ventas), loQueTieneAFavor(ventas)];
      return i % 2 ? motivo(panel.cobrarCuenta({ intento: randomUUID(), ficha, monto: Math.max(1, Math.floor(debe / 2)), medio: efectivo, fecha: null, debe })) : motivo(panel.usarAFavor({ intento: randomUUID(), ficha, debe, aFavor }));
    };
    const tareas = Array.from({ length: 180 }, async (_, i) => {
      const elegidas = [...new Set([uno(talles), uno(talles)])];
      if (i >= 140) return deLaCuenta(i);
      if (i % 7 === 6) return motivo(m.base.llamar('liberar_vencidas', {}, 'servidor'));
      if (i % 7 < 3) {
        const o = await panel.registrar(venta(elegidas, i % 2 ? { entrega: 'retira', pagos: i % 4 === 1 ? [{ monto: 1000, medio: efectivo }] : [], ficha: uno(fichas) } : { ficha: uno(fichas) })).catch((e: { motivo?: string; message: string }) => e.motivo ?? e.message);
        if (typeof o === 'string') return o;
        hechas.push(o.id);
        return 'ok';
      }
      if (i % 7 === 3) {
        const o = await crear(compra(elegidas, { totalVisto: PRECIO * elegidas.length })).catch((e: { motivo?: string; message: string }) => e.motivo ?? e.message);
        if (typeof o === 'string') return o;
        const id = await idDe(o.codigo);
        if (i % 2) await m.conexion.consultar('update tienda.pedidos set vence_en = now() where id = $1', [id]);
        return motivo(panel.marcarPagado(id, true));
      }
      const id = hechas.length ? uno(hechas) : null;
      const v = id && await panel.venta(id);
      if (!v) return 'ok';
      const linea = v.lineas.find((l) => !l.devueltaEl);
      if (i % 7 === 4 && linea) return motivo(panel.cambiarPrendas({ intento: randomUUID(), id, version: v.version, devueltas: [{ linea: linea.id, como: i % 3 ? 'vuelve' : 'falla' }], nuevas: i % 2 ? [{ talle: uno(talles), precio: PRECIO }] : [], sale: 'llevada', cobro: null, reintegro: null }));
      return i % 2 ? motivo(panel.cancelar({ intento: randomUUID(), id, cobrado: v.cobrado, fallas: [], reintegro: null })) : motivo(panel.cobrar({ intento: randomUUID(), id, cobrado: v.cobrado, monto: 500, medio: efectivo, fecha: null }));
    });
    const r = contar(await Promise.all(tareas));
    expect(Object.keys(r).filter((k) => !permitidas.includes(k))).toEqual([]);
    expect(r['ok']).toBeGreaterThan(20);
    expect(await noCoinciden(m.conexion)).toEqual({});
    const [caja] = (await panel.caja()).medios.filter((x) => x.id === efectivo);
    const [pagos] = await m.conexion.consultar<{ n: number }>('select sum(neto)::bigint as n from tienda.pagos where medio_id = $1', [efectivo]);
    expect(caja!.hay).toBe(pagos!.n);
  });
});

describe('R16 y R18 · editar mientras se vende', () => {
  it('guardar una prenda en el momento en que la compran: salen las compras y queda lo guardado', async () => {
    const r: string[] = [];
    for (let i = 0; i < 40; i++) {
      const p = await m.prenda({ talles: ['S', 'M', 'L'], unidades: 2 });
      const abierta = equipo.formulario((await panel.prenda(p.id))!, { descripcion: 'Con un dato nuevo.' });
      r.push(...await Promise.all([...p.talles.map((t) => motivo(equipo.enLaWeb([t]))), motivo(panel.guardarPrenda(abierta))]));
      expect((await panel.prenda(p.id))!.talles.map((t) => [t.unidades, t.reservadas])).toEqual([[2, 1], [2, 1], [2, 1]]);
    }
    expect(contar(r)).toEqual({ ok: 160 });
  });

  it('corregir la clienta de una compra, o borrar su ficha, en el momento en que se la cobra', async () => {
    const r: string[] = [];
    for (let i = 0; i < 30; i++) {
      const id = await equipo.idWeb((await equipo.enLaWeb((await m.prenda()).talles)).numero);
      const clienta = { nombre: `Ana ${i}`, telefono: String(3_815_000_000 + i), instagram: '', aceptaDatos: false };
      r.push(...await Promise.all([motivo(panel.marcarPagado(id, false)), motivo(equipo.corregir(id, { clienta }))]));
      const suya = (await panel.venta(id))!.ficha;
      if (suya) r.push(...await Promise.all([motivo(panel.borrarClienta(suya.id)), motivo(equipo.corregir(id, { notas: 'Otra nota' })), motivo(panel.avanzar(id, 'entregado'))]));
    }
    expect(Object.keys(contar(r)).filter((x) => !['ok', 'cambio_en_el_medio', 'pedido_en_curso', 'no_existe'].includes(x))).toEqual([]);
    expect(await noCoinciden(m.conexion)).toEqual({});
  });

  it('todo mezclado, con unidades que se suman en el medio: las que hay son exactamente las que se cargaron', async () => {
    const prendas = await Promise.all(Array.from({ length: 6 }, (_, i) => m.prenda({ nombre: `Suma ${i}`, unidades: 2 })));
    const sumadas = new Map(prendas.map((p) => [p.id, 0]));
    const uno = <T,>(l: T[]) => l[Math.floor(Math.random() * l.length)]!;
    const ventas: string[] = [];
    const una = async (que: number): Promise<string> => {
      const [p, id] = [uno(prendas), uno(ventas)];
      if (que === 0) return motivo(equipo.enLaWeb(p.talles));
      if (que === 1) return motivo(panel.registrar(venta(p.talles, uno([{ clienta: CUALQUIERA }, { entrega: 'retira', pagos: [{ monto: 1_000_000, medio: efectivo }] }]))).then((x) => { ventas.push(x.id); }));
      if (que === 2) return id ? motivo(equipo.cancelar(id)) : 'ok';
      if (que === 3) {
        const linea = id && (await equipo.vista(id)).lineas.find((l) => !l.devueltaEl);
        return linea ? motivo(equipo.cambiar(id, { devueltas: [{ linea: linea.id, como: 'vuelve' }], nuevas: [{ talle: p.talles[0]!, precio: PRECIO }] })) : 'ok';
      }
      if (que === 4) {
        const f = equipo.formulario((await panel.prenda(p.id))!);
        return motivo(panel.guardarPrenda({ ...f, talles: f.talles.map((t) => ({ ...t, libres: t.libres + 1 })) }).then(() => { sumadas.set(p.id, sumadas.get(p.id)! + 1); }));
      }
      return motivo(m.base.llamar('liberar_vencidas', {}, 'servidor'));
    };
    const r: string[] = [];
    for (let i = 0; i < 25; i++) r.push(...await Promise.all(Array.from({ length: 12 }, () => una(Math.floor(Math.random() * 6)))));
    expect(Object.keys(contar(r)).filter((x) => !['ok', 'agotada', 'ocupada', 'cambio_en_el_medio', 'paso_no_permitido', 'ya_devuelta', 'unidades_tomadas'].includes(x))).toEqual([]);
    for (const p of prendas) expect((await panel.prenda(p.id))!.talles[0]!.unidades).toBe(2 + sumadas.get(p.id)!);
    expect(await noCoinciden(m.conexion)).toEqual({});
  });
});

describe('R32, R33, R34 y R36 · dos personas del equipo sobre lo mismo', () => {
  const cargar = (c: object = {}) => panel.guardarPrenda({ id: null, slug: 'a-la-vez', nombre: 'A la vez', descripcion: '', tipo: 'Tops', color: 'Blanco', precio: null, combina: [], talles: [{ id: null, nombre: 'M', medidas: '', libres: 1, libresVistas: 0 }], ...c });

  it('doce prendas cargadas juntas con el mismo viaje nuevo: queda un viaje, con las doce', async () => {
    const viajeNuevo = { nombre: 'Todas juntas', fecha: '2026-10-05' };
    expect(contar(await Promise.all(Array.from({ length: 12 }, () => motivo(cargar({ viajeNuevo })))))).toEqual({ ok: 12 });
    expect((await panel.viajes()).filter((v) => v.nombre === 'Todas juntas')).toMatchObject([{ prendas: 12 }]);
  });

  it('borrar un viaje mientras se le suma una prenda: gana una de las dos, y la prenda nunca queda con un viaje que no está', async () => {
    for (let i = 0; i < 12; i++) {
      const { id } = await panel.guardarViaje({ id: null, version: null, nombre: `Para borrar ${i}`, fecha: '2026-10-05' }), p = await cargar(), f = equipo.formulario((await panel.prenda(p.id))!, { viaje: id });
      expect([['ok', 'viaje_con_prendas'], ['no_esta_el_viaje', 'ok']]).toContainEqual(await Promise.all([motivo(panel.guardarPrenda(f)), motivo(panel.borrarViaje(id))]));
    }
  });

  it('unir, separar y cambiar el color de las mismas prendas, todo junto: sin trabarse y sin dos del mismo color en un modelo', async () => {
    const ids = await Promise.all(['Blanco', 'Negro', 'Rojo', 'Blanco', 'Verde', 'Negro'].map(async (color) => (await cargar({ color })).id)), alguna = () => ids[Math.floor(Math.random() * ids.length)]!;
    const r = contar(await Promise.all(Array.from({ length: 90 }, async (_, i) => {
      if (i % 3 === 0) return motivo(panel.unirColor(alguna(), alguna()));
      if (i % 9 === 1) return motivo(panel.separarColor(alguna()));
      const g = (await panel.prenda(alguna()))!;
      return motivo(panel.guardarPrenda(equipo.formulario(g, { color: ['Blanco', 'Negro', 'Rojo', 'Azul'][i % 4]! })));
    })));
    expect(Object.keys(r).filter((x) => !['ok', 'color_repetido', 'cambio_en_el_medio'].includes(x))).toEqual([]);
    const repetidos = await m.conexion.consultar('select modelo from tienda.prendas group by modelo, lower(btrim(color)) having count(*) > 1');
    expect(repetidos).toEqual([]);
  });

  it('dos ponen precio a las mismas a la vez: vale el de una y a la otra se le avisa', async () => {
    const ids = await Promise.all(Array.from({ length: 5 }, async () => (await cargar()).id)), poner = (precio: number, l: string[]) => motivo(panel.ponerPrecios({ intento: randomUUID(), precios: l.map((id) => ({ id, precio })) }));
    expect((await Promise.all([poner(100, ids), poner(200, [...ids].reverse())])).sort()).toEqual(['cambio_en_el_medio', 'ok']);
    expect(new Set((await panel.prendas()).filter((p) => ids.includes(p.id)).map((p) => p.precio)).size).toBe(1);
  });

  it('la caja se cierra una vez aunque las dos cuenten a la vez, y con ventas entrando la cuenta sigue dando', async () => {
    const hay = () => equipo.hayEn(efectivo), cerrar = (habia: number, intento = randomUUID()) => motivo(panel.cerrarCaja({ intento, hay: habia, habia, retiro: 0, nota: '' })), cuantos = async () => (await panel.caja()).cierres.length;
    const [habia, antes] = [await hay(), await cuantos()], intento = randomUUID();
    expect(contar(await Promise.all(Array.from({ length: 8 }, () => cerrar(habia, intento))))).toEqual({ ok: 8 });
    expect(await cuantos()).toBe(antes + 1);
    const prendas = await Promise.all(Array.from({ length: 10 }, () => m.prenda()));
    const r = await Promise.all([...prendas.map((p) => motivo(panel.registrar(equipo.venta(p.talles)))), ...Array.from({ length: 4 }, async () => { const h = await hay(); return motivo(panel.cerrarCaja({ intento: randomUUID(), hay: h + 100, habia: h, retiro: 100, nota: '' })); })]);
    expect([r.slice(0, 10).every((x) => x === 'ok'), r.slice(10).every((x) => ['ok', 'caja_cambio'].includes(x))]).toEqual([true, true]);
    expect(await hay()).toBe(habia + 10 * PRECIO);
    expect(await noCoinciden(m.conexion)).toEqual({});
  });
});

describe('R24 y R26 · muchas personas sobre un mismo horario', () => {
  // Horarios inventados: todos los días, de 9 a 21, con citas de 30 minutos.
  const TODOS = [1, 2, 3, 4, 5, 6, 7].map((dia) => ({ dia, desde: '09:00', hasta: '21:00' }));
  const poner = async (lugares: number) => panel.guardarAgenda({ minutos: 30, lugares, antesHoras: 0, dias: 30, semana: TODOS, especiales: [], version: (await panel.agenda()).version });
  const elDia = (n: number) => sumarDias(hoy(Date.now()), n);
  const a = (dia: number, hora: string) => momento(elDia(dia), hora)!;
  let citas: ReturnType<typeof citasDe>, telefono = 3_815_000_000;
  beforeAll(() => { citas = citasDe(m.base); });
  const pedida = (inicio: string, cambios: object = {}) => ({ intento: randomUUID(), inicio, nombre: 'Carla Prueba', telefono: String(telefono++), mensaje: '', prenda: null, clienta: null, conexion: randomUUID(), ...cambios });
  const cargada = (inicio: string, cambios: object = {}) => ({ intento: randomUUID(), id: null, version: null, inicio, nombre: 'Lucía Prueba', telefono: '', canal: 'whatsapp' as const, notas: '', ...cambios });

  it('40 clientas y 5 del equipo quieren la misma hora: la tiene una sola', async () => {
    await poner(1);
    const inicio = a(3, '17:00');
    const r = contar(await Promise.all([...Array.from({ length: 40 }, () => motivo(citas.pedir(pedida(inicio)))), ...Array.from({ length: 5 }, () => motivo(panel.guardarCita(cargada(inicio))))]));
    expect(r.ok).toBe(1);
    expect((r.hora_tomada ?? 0) + (r.hora_con_citas ?? 0)).toBe(44);
    expect((await panel.citas('proximas')).filter((c) => Date.parse(c.inicio) === Date.parse(inicio))).toHaveLength(1);
  });

  it('con tres lugares entran exactamente tres, y cada una en el suyo', async () => {
    await poner(3);
    const inicio = a(4, '17:00');
    expect(contar(await Promise.all(Array.from({ length: 30 }, () => motivo(citas.pedir(pedida(inicio))))))).toEqual({ ok: 3, hora_tomada: 27 });
    expect(await m.conexion.consultar('select lugar from tienda.citas where inicio = $1 order by lugar', [inicio])).toEqual([{ lugar: 1 }, { lugar: 2 }, { lugar: 3 }]);
  });

  it('la misma cita mandada 12 veces a la vez es una, y doce pedidos con el mismo teléfono dan dos', async () => {
    const p = pedida(a(5, '10:00'));
    expect(new Set((await Promise.all(Array.from({ length: 12 }, () => citas.pedir(p)))).map((c) => c.codigo)).size).toBe(1);
    const mismas = Array.from({ length: 12 }, (_, i) => pedida(a(6, `${9 + i}:00`.padStart(5, '0')), { telefono: '3814440000' }));
    expect(contar(await Promise.all(mismas.map((x) => motivo(citas.pedir(x)))))).toEqual({ ok: 2, demasiadas_citas: 10 });
  });

  it('un rato de todo mezclado: piden, mueven, cancelan y cambian los horarios. Nunca hay más clientas que lugares', async () => {
    await poner(2);
    const azar = (n: number) => Math.floor(Math.random() * n);
    const algunaHora = () => a(10 + azar(2), `${String(9 + azar(12)).padStart(2, '0')}:${azar(2) ? '00' : '30'}`);
    const hechas: string[] = [];
    const motivos = await Promise.all(Array.from({ length: 160 }, async (_, i) => {
      if (i % 40 === 39) return motivo(poner(2));
      if (i % 5 === 4) return motivo(panel.guardarCita(cargada(algunaHora())).then(({ id }) => panel.cita(id)).then((c) => panel.guardarCita(cargada(algunaHora(), { id: c!.id, version: c!.version }))));
      return motivo(citas.pedir(pedida(algunaHora())).then(({ codigo }) => { hechas.push(codigo); return azar(3) ? undefined : citas.cancelar(codigo); }));
    }));
    expect(motivos.filter((x) => x.startsWith('error'))).toEqual([]);
    expect(hechas.length).toBeGreaterThan(20);
    // En cada momento, las que se superponen no pasan de los lugares que hay.
    const [peor] = await m.conexion.consultar<{ n: number }>(`select max(n)::integer as n from (select count(*) as n from tienda.citas c join tienda.citas o on o.cancelada_en is null and o.inicio <= c.inicio
      and o.inicio + make_interval(mins => o.minutos) > c.inicio where c.cancelada_en is null and c.inicio >= $1 group by c.id) x`, [a(10, '00:00')]);
    expect(peor!.n).toBe(2);
    // Y lo que se ofrece es lo que de verdad queda: el resto está tomado.
    const { dias } = await citas.libres();
    for (const d of [elDia(10), elDia(11)]) {
      const libres = new Set((dias.find((x) => x.dia === d)?.horas ?? []).map((h) => Date.parse(h)));
      for (const { t, n } of await m.conexion.consultar<{ t: Date; n: number }>('select inicio as t, count(*)::integer as n from tienda.citas where cancelada_en is null and tienda.dia(inicio) = $1 group by inicio', [d])) expect([n, libres.has(new Date(t).getTime())]).toEqual([n, n < 2]);
    }
  });
});

it('los datos de froda-sistema también entran en un PostgreSQL de verdad, y una sola vez aunque se corra dos a la vez', async () => {
  const v = await sistemaViejo();
  const prendas = await Promise.all(Array.from({ length: 6 }, (_, i) => v.meter('prendas', { nombre: `Prenda ${i}`, talle: 'M', costo: 10_000.5, precio: 30_000, stock: 2 })));
  const clienta = await v.meter('clientas', { nombre: 'Ana Prueba', whatsapp: '3815550001' });
  const pago = { fecha: '2026-12-01', tipo: 'total', monto: 30_000, medio: 'Efectivo' };
  await v.vender({ fecha: '2026-12-01', clienta_id: clienta, canal: 'Showroom', fecha_entrega: '2026-12-01' }, [[prendas[0]!]], [pago]);
  await v.vender({ fecha: '2026-12-01', canal: 'WhatsApp', estado: 'reservada' }, [[prendas[1]!, 2]], [{ ...pago, tipo: 'seña', monto: 8_000.25, medio: 'Transferencia' }]);
  await v.cancelar(await v.vender({ fecha: '2026-12-01', canal: 'Instagram' }, [[prendas[2]!]]));
  await v.meter('gastos', { fecha: '2026-12-01', categoria: 'Envíos', descripcion: 'Moto', monto: 2_500, medio: 'Efectivo' });
  const datos = await v.datos();
  await v.cerrar();

  const { conexion, cerrar } = await crearEn(servidor, 3);
  try {
    const veces = await Promise.all([1, 2].map(() => pasar(conexion, datos).then((r) => r, (e: Error) => e.message)));
    expect(veces.filter((x) => typeof x === 'object')).toEqual([expect.objectContaining({ prendas: 6, paraVender: 9, clientas: 1, ventas: 3, cobros: 2, gastos: 1 })]);
    expect(veces.filter((x) => typeof x === 'string')).toHaveLength(1);
    expect(await noCoinciden(conexion)).toEqual({});
  } finally { await cerrar(); }
});
