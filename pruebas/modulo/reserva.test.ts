import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { compra, motivo, mundoLocal, type Creado, type Mundo } from './preparar.ts';
import type { Falla } from '../../app/dominio/falla.ts';

let m: Mundo;
beforeAll(async () => { m = await mundoLocal(); });
afterAll(() => m.cerrar());
beforeEach(() => m.hora(null));

const crear = (datos: object) => m.base.llamar<Creado>('crear_pedido', datos, 'servidor');
const estado = async (codigo: string) => (await m.base.llamar<{ estado: string }>('ver_pedido', { codigo }, 'servidor')).estado;
const idDe = async (codigo: string) => (await m.conexion.consultar<{ id: string }>('select id from tienda.pedidos where codigo = $1', [codigo]))[0]!.id;
const enMinutos = (n: number) => new Date(Date.now() + n * 60_000);

describe('R7 · reserva', () => {
  it('reserva la prenda una hora y la siguiente clienta no la consigue', async () => {
    const p = await m.prenda();
    const o = await crear(compra(p.talles));
    expect(o.numero).toBeGreaterThan(1000);
    expect(o.codigo).toMatch(/^[0-9a-f]{32}$/);
    expect(await motivo(crear(compra(p.talles)))).toBe('agotada');
    const [f] = await m.conexion.consultar<{ minutos: number }>('select extract(epoch from vence_en - creado_en) / 60 as minutos from tienda.pedidos where codigo = $1', [o.codigo]);
    expect(Number(f!.minutos)).toBe(60);
  });

  it('una reserva vencida ya cuenta como libre, aunque la limpieza no haya corrido', async () => {
    const p = await m.prenda();
    const o = await crear(compra(p.talles));
    await m.hora(enMinutos(59));
    expect(await estado(o.codigo)).toBe('reservado');
    expect(await motivo(crear(compra(p.talles)))).toBe('agotada');
    await m.hora(enMinutos(61));
    expect(await estado(o.codigo)).toBe('vencido');
    const f = await m.base.llamar<{ talles: object[] }>('ficha', { slug: p.slug });
    expect(f.talles[0]).toMatchObject({ libres: 1, reservada: false });
    expect(await motivo(crear(compra(p.talles)))).toBe('ok');
  });

  it('la limpieza libera las vencidas y no toca las demás', async () => {
    const [a, b] = [await m.prenda(), await m.prenda()];
    const vieja = await crear(compra(a.talles));
    await m.hora(enMinutos(40));
    const nueva = await crear(compra(b.talles));
    await m.hora(enMinutos(61));
    expect(await m.base.llamar<number>('liberar_vencidas', {}, 'servidor')).toBeGreaterThanOrEqual(1);
    expect(await estado(vieja.codigo)).toBe('vencido');
    expect(await estado(nueva.codigo)).toBe('reservado');
  });

  it('usa el plazo aparte de efectivo solo si está cargado', async () => {
    const plazo = async () => {
      const o = await crear(compra((await m.prenda()).talles, { pago: 'efectivo' }));
      return Number((await m.conexion.consultar<{ n: number }>('select extract(epoch from vence_en - creado_en) / 60 as n from tienda.pedidos where codigo = $1', [o.codigo]))[0]!.n);
    };
    expect(await plazo()).toBe(60);
    await m.conexion.consultar('update tienda.ajustes set reserva_efectivo_minutos = 1440');
    expect(await plazo()).toBe(1440);
    await m.conexion.consultar('update tienda.ajustes set reserva_efectivo_minutos = null');
  });

  it('con dos unidades vende dos y no tres, aunque después se baje la cantidad', async () => {
    const p = await m.prenda({ unidades: 2 });
    expect(await motivo(crear(compra(p.talles)))).toBe('ok');
    expect(await motivo(crear(compra(p.talles)))).toBe('ok');
    expect(await motivo(crear(compra(p.talles)))).toBe('agotada');
  });

  it('tocar dos veces "Confirmar" no crea dos pedidos', async () => {
    const datos = compra((await m.prenda()).talles);
    const [a, b] = [await crear(datos), await crear(datos)];
    expect(b).toEqual({ ...a, repetido: true, distinto: false });
    // Lo vio en otra pestaña, y eso vació la bolsa: la clienta no cambió nada.
    expect(await crear({ ...datos, talles: [] })).toEqual(b);
  });

  it('si el primer intento se había guardado y después corrigió algo, avisa que el pedido es el de antes', async () => {
    const [z] = await m.conexion.consultar<{ id: string }>(`insert into tienda.zonas (nombre, precio) values ('Zona del reintento', 100000) returning id`);
    const direccion = { calle: 'Calle 1', localidad: 'Localidad', provincia: 'Provincia' };
    const datos = compra((await m.prenda()).talles, { entrega: 'zona', zona: z!.id, direccion, totalVisto: 4_600_000 });
    const a = await crear(datos);
    expect(await crear(datos)).toEqual({ ...a, repetido: true, distinto: false });
    for (const cambio of [{ mail: 'otro@prueba.test' }, { telefono: '3815550001' }, { nombre: 'Otra' }, { direccion: { ...direccion, calle: 'Calle 2' } }, { entrega: 'coordinar', zona: null }, { entrega: 'retiro', zona: null, pago: 'efectivo' }]) {
      expect(await crear({ ...datos, ...cambio }), JSON.stringify(cambio)).toEqual({ ...a, repetido: true, distinto: true });
    }
    const retira = compra((await m.prenda()).talles, { direccion }); // Al retirar, la dirección no se guarda: mandarla de nuevo no es un cambio.
    const b = await crear(retira);
    expect(await crear(retira)).toEqual({ ...b, repetido: true, distinto: false });
  });

  it('si en el medio sumó otra prenda, avisa que el pedido es el de antes y la otra se puede comprar', async () => {
    const [a, b] = [await m.prenda(), await m.prenda()];
    const datos = compra(a.talles);
    const primero = await crear(datos);
    expect(await crear({ ...datos, talles: [...a.talles, ...b.talles], totalVisto: 9_000_000 })).toEqual({ ...primero, repetido: true, distinto: true });
    expect(await motivo(crear(compra(b.talles)))).toBe('ok');
  });

  it('si se cortó internet al confirmar, con el número de la compra se encuentra el pedido, y dice si sigue en pie', async () => {
    const buscar = (intento: string) => m.base.llamar('pedido_del_intento', { intento }, 'servidor');
    const datos = compra((await m.prenda()).talles);
    expect(await buscar(datos.intento)).toBeNull();
    const { codigo } = await crear(datos);
    expect(await buscar(datos.intento)).toEqual({ codigo, sigue: true, talles: datos.talles });
    await m.hora(enMinutos(61));
    expect(await buscar(datos.intento)).toMatchObject({ codigo, sigue: false });
    await m.hora(null);
  });

  it('si una de las prendas se agotó, no se reserva ninguna y dice cuál', async () => {
    const [a, b] = [await m.prenda(), await m.prenda()];
    await crear(compra(b.talles));
    const falla = await crear(compra([...a.talles, ...b.talles], { totalVisto: 9_000_000 })).catch((e: Falla) => e) as Falla;
    expect(falla.motivo).toBe('agotada');
    expect(falla.detalle).toEqual(b.talles);
    expect(await motivo(crear(compra(a.talles)))).toBe('ok');
  });

  it('una persona no puede reservar todo el catálogo: tope por persona y por conexión', async () => {
    const mail = 'acapara@prueba.test';
    const datos = async (extra: object) => compra((await m.prenda()).talles, { ...extra });
    expect(await motivo(crear(await datos({ mail })))).toBe('ok');
    expect(await motivo(crear(await datos({ mail: 'ACAPARA@prueba.test' })))).toBe('ok');
    expect(await motivo(crear(await datos({ mail })))).toBe('demasiadas_reservas');
    await m.prenda({ unidades: 40 }); // Con bastante a la venta, el tope por conexión es el de siempre.
    for (let i = 0; i < 20; i++) expect(await motivo(crear(await datos({ conexion: 'misma' })))).toBe('ok');
    expect(await motivo(crear(await datos({ conexion: 'misma' })))).toBe('demasiadas_en_la_conexion');
  });

  it('el tope cuenta prendas, no pedidos: ni una persona ni una conexión se llevan de a diez por pedido', async () => {
    const varias = async (n: number, extra: object) => {
      const talles: string[] = [];
      for (let i = 0; i < n; i++) talles.push((await m.prenda()).talles[0]!);
      return compra(talles, { totalVisto: n * 4_500_000, ...extra });
    };
    const mail = 'de-a-muchas@prueba.test';
    expect(await motivo(crear(await varias(8, { mail })))).toBe('ok');
    expect(await motivo(crear(await varias(3, { mail })))).toBe('demasiadas_reservas');
    expect(await motivo(crear(await varias(2, { mail })))).toBe('ok');
    expect(await motivo(crear(await varias(10, { conexion: 'barre' })))).toBe('ok');
    expect(await motivo(crear(await varias(10, { conexion: 'barre' })))).toBe('ok');
    expect(await motivo(crear(await varias(1, { conexion: 'barre' })))).toBe('demasiadas_en_la_conexion');
    // Cuando vencen puede volver a intentar una vez. A la tercera, ya no hasta el otro día.
    const vuelta = async (minutos: number, n: number) => { await m.hora(enMinutos(minutos)); await m.base.llamar('liberar_vencidas', {}, 'servidor'); return motivo(crear(await varias(n, { conexion: 'barre' }))); };
    expect(await vuelta(61, 10)).toBe('ok');
    expect(await motivo(crear(await varias(10, { conexion: 'barre' })))).toBe('ok');
    expect(await vuelta(122, 1)).toBe('demasiadas_en_la_conexion');
    expect(await vuelta(24 * 60 + 2, 1)).toBe('ok');
  });

  it('con poco a la venta, una conexión no se lleva más de la mitad; un pedido entero entra siempre', async () => {
    const chico = await mundoLocal();
    try {
      const talles: string[] = [];
      for (let i = 0; i < 15; i++) talles.push(...(await chico.prenda({ nombre: `Prenda ${i}` })).talles);
      const reservar = (t: string[], conexion: string) => motivo(chico.base.llamar('crear_pedido', compra(t, { conexion, totalVisto: 4_500_000 * t.length }), 'servidor'));
      const quedan = async () => (await chico.base.llamar<{ talles: { libres: number }[] }[]>('catalogo')).filter((p) => p.talles.some((t) => t.libres)).length;
      expect(await reservar(talles.slice(0, 10), 'una')).toBe('ok');
      expect(await reservar(talles.slice(10, 11), 'una')).toBe('demasiadas_en_la_conexion');
      expect(await quedan()).toBe(5);
      expect(await reservar(talles.slice(10, 12), 'otra')).toBe('ok');
      // Con 30, la mitad son 15: de a dos clientas en la misma conexión, entran las dos.
      for (let i = 0; i < 15; i++) talles.push(...(await chico.prenda({ nombre: `Más ${i}` })).talles);
      expect(await reservar(talles.slice(15, 20), 'una')).toBe('ok');
      expect(await reservar(talles.slice(20, 21), 'una')).toBe('demasiadas_en_la_conexion');
    } finally { await chico.cerrar(); }
  });

  it('lo que se paga no cuenta para el tope de la conexión: el showroom puede vender todo el día', async () => {
    for (let i = 0; i < 45; i++) {
      const o = await crear(compra((await m.prenda()).talles, { conexion: 'showroom' }));
      await m.base.llamar('marcar_pagado', { id: await idDe(o.codigo) }, m.duena);
    }
    expect(await motivo(crear(compra((await m.prenda()).talles, { conexion: 'showroom' })))).toBe('ok');
  });

  it('que otra persona reserve con mi mail no me impide comprar desde mi cuenta', async () => {
    const mail = 'gia@prueba.test';
    const gia = await m.persona(mail);
    for (let i = 0; i < 2; i++) expect(await motivo(crear(compra((await m.prenda()).talles, { mail })))).toBe('ok');
    expect(await motivo(crear(compra((await m.prenda()).talles, { mail })))).toBe('demasiadas_reservas');
    for (let i = 0; i < 2; i++) expect(await motivo(crear(compra((await m.prenda()).talles, { mail, clienta: gia.id })))).toBe('ok');
    expect(await motivo(crear(compra((await m.prenda()).talles, { mail, clienta: gia.id })))).toBe('demasiadas_reservas');
  });
});

describe('precio, entrega y pago: decide la base, no el navegador', () => {
  it('no acepta un total distinto del real', async () => {
    const p = await m.prenda({ precio: 4_500_000 });
    const falla = await crear(compra(p.talles, { totalVisto: 100 })).catch((e: Falla) => e) as Falla;
    expect([falla.motivo, falla.detalle]).toEqual(['cambio_el_precio', 4_500_000]);
  });

  it('suma el envío de la zona, y a coordinar lo deja sin sumar', async () => {
    const [z] = await m.conexion.consultar<{ id: string }>(`insert into tienda.zonas (nombre, precio) values ('Zona de prueba', 500000) returning id`);
    const direccion = { calle: 'Calle 1', localidad: 'Localidad', provincia: 'Provincia' };
    const a = await crear(compra((await m.prenda()).talles, { entrega: 'zona', zona: z!.id, direccion, totalVisto: 5_000_000 }));
    expect(await m.base.llamar('ver_pedido', { codigo: a.codigo }, 'servidor')).toMatchObject({ envio: 500_000, total: 5_000_000, zona: 'Zona de prueba' });
    const b = await crear(compra((await m.prenda()).talles, { entrega: 'coordinar', direccion }));
    expect(await m.base.llamar('ver_pedido', { codigo: b.codigo }, 'servidor')).toMatchObject({ envio: null, total: 4_500_000 });
  });

  it.each([
    ['direccion_incompleta', { entrega: 'coordinar' }],
    ['entrega_no_disponible', { entrega: 'paloma' }],
    ['entrega_no_disponible', { entrega: 'zona', zona: '00000000-0000-4000-8000-000000000000' }],
    ['pago_no_disponible', { pago: 'tarjeta' }],
    ['pago_no_disponible', { pago: null }],
    ['pago_no_disponible', { pago: 'efectivo', entrega: 'coordinar', direccion: { calle: 'a', localidad: 'b', provincia: 'c' } }],
    ['datos_incompletos', { mail: 'no-es-un-mail' }],
    ['datos_incompletos', { telefono: '123' }],
    ['datos_incompletos', { nombre: ' ' }],
    ['bolsa_vacia', { talles: [] }],
  ])('rechaza con %s: %j', async (esperado, cambios) => {
    const p = await m.prenda();
    expect(await motivo(crear(compra(p.talles, cambios)))).toBe(esperado);
  });

  it('no se puede comprar una prenda sacada de la tienda ni una sin precio', async () => {
    const p = await m.prenda();
    await m.base.llamar('retirar_prenda', { id: p.id }, m.duena);
    expect(await motivo(crear(compra(p.talles)))).toBe('agotada');
    expect(await motivo(m.prenda({ precio: null }))).toBe('falta');
  });

  it('en modo de prueba sí funciona sin precio, con el total vacío', async () => {
    await m.conexion.consultar('update tienda.ajustes set modo_prueba = true');
    const p = await m.prenda({ precio: null, talles: [null] });
    const o = await crear(compra(p.talles, { totalVisto: null }));
    expect(await m.base.llamar('ver_pedido', { codigo: o.codigo }, 'servidor')).toMatchObject({ total: null, estado: 'reservado' });
    await m.conexion.consultar('update tienda.ajustes set modo_prueba = false');
  });
});

describe('R9 y R10 · pago y estados', () => {
  const avanzar = (id: string, hacia: string) => m.base.llamar('avanzar_pedido', { id, hacia }, m.duena);
  const pagar = (id: string, igual = false) => m.base.llamar('marcar_pagado', { id, igual }, m.duena);

  it('recorre retiro y envío, y rechaza saltearse pasos', async () => {
    for (const [entrega, medio] of [['retiro', 'listo'], ['coordinar', 'enviado']] as const) {
      const o = await crear(compra((await m.prenda()).talles, { entrega, direccion: { calle: 'a', localidad: 'b', provincia: 'c' } }));
      const id = await idDe(o.codigo);
      expect(await motivo(avanzar(id, 'preparado'))).toBe('paso_no_permitido');
      await pagar(id);
      expect(await motivo(pagar(id))).toBe('paso_no_permitido');
      expect(await motivo(avanzar(id, medio))).toBe('paso_no_permitido');
      await avanzar(id, 'preparado');
      expect(await motivo(avanzar(id, medio === 'listo' ? 'enviado' : 'listo'))).toBe('paso_no_permitido');
      await avanzar(id, medio);
      await avanzar(id, 'entregado');
      expect(await estado(o.codigo)).toBe('entregado');
      expect(await motivo(avanzar(id, 'cancelado'))).toBe('paso_no_permitido'); // Cancelar es otra operación.
    }
  });

  it('una prenda pagada no se libera con el tiempo', async () => {
    const p = await m.prenda();
    const o = await crear(compra(p.talles));
    await pagar(await idDe(o.codigo));
    await m.hora(enMinutos(60 * 24 * 30));
    await m.base.llamar('liberar_vencidas', {}, 'servidor');
    expect(await motivo(crear(compra(p.talles)))).toBe('agotada');
  });

  it('un pago que llega tarde no se marca solo: avisa si la prenda sigue libre o si ya la tomó otra', async () => {
    const [libre, tomada] = [await m.prenda(), await m.prenda()];
    const a = await crear(compra(libre.talles)); const b = await crear(compra(tomada.talles));
    await m.hora(enMinutos(61));
    const otra = await crear(compra(tomada.talles));
    const [ida, idb] = [await idDe(a.codigo), await idDe(b.codigo)];
    expect(await motivo(pagar(ida))).toBe('vencido_libre');
    expect(await estado(a.codigo)).toBe('vencido');
    expect(await motivo(pagar(ida, true))).toBe('ok');
    expect(await motivo(crear(compra(libre.talles)))).toBe('agotada');
    expect(await motivo(pagar(idb, true))).toBe('vencido_ocupado');
    expect(await estado(otra.codigo)).toBe('reservado');
  });

  it('cancelar devuelve la prenda a la tienda', async () => {
    const p = await m.prenda();
    const o = await crear(compra(p.talles));
    await m.base.llamar('cancelar_pedido', { id: await idDe(o.codigo), intento: randomUUID() }, m.duena);
    expect(await motivo(crear(compra(p.talles)))).toBe('ok');
  });

  it('se puede extender una reserva viva, no una vencida', async () => {
    const o = await crear(compra((await m.prenda()).talles));
    const id = await idDe(o.codigo);
    const extender = () => m.base.llamar('extender_reserva', { intento: randomUUID(), id, minutos: 120 }, m.duena);
    await extender();
    await m.hora(enMinutos(170));
    expect(await estado(o.codigo)).toBe('reservado');
    await m.hora(enMinutos(181));
    expect(await motivo(extender())).toBe('paso_no_permitido');
  });
});

describe('panel y stock', () => {
  it('guardar la prenda no pisa una reserva que entró mientras la editaban', async () => {
    const p = await m.prenda();
    await crear(compra(p.talles));
    const guardar = (libres: number, vistas: number) => m.base.llamar('guardar_prenda', { id: p.id, nombre: 'Vestido de prueba', tipo: 'Vestidos', color: 'Negro', precio: 4_500_000,
      talles: [{ id: p.talles[0], nombre: 'M', libres, libresVistas: vistas }] }, m.duena);
    await guardar(1, 1);
    expect(await motivo(crear(compra(p.talles)))).toBe('agotada');
    expect(await motivo(guardar(0, 1))).toBe('unidades_tomadas');
    await guardar(1, 0);
    expect(await motivo(crear(compra(p.talles)))).toBe('ok');
  });

  it('no borra una prenda ni un talle con pedidos, y el pedido conserva sus datos', async () => {
    const p = await m.prenda({ nombre: 'Prenda con historia', talles: ['S', 'M'] });
    const o = await crear(compra([p.talles[0]!]));
    expect(await motivo(m.base.llamar('borrar_prenda', { id: p.id }, m.duena))).toBe('prenda_con_pedidos');
    const guardar = (talles: object[]) => m.base.llamar('guardar_prenda', { id: p.id, nombre: 'Otro nombre', tipo: 'Vestidos', color: 'Rojo', precio: 1, talles }, m.duena);
    expect(await motivo(guardar([{ id: p.talles[1], nombre: 'M', libres: 1, libresVistas: 1 }]))).toBe('talle_con_pedidos');
    await guardar([{ id: p.talles[0], nombre: 'S', libres: 0, libresVistas: 0 }]);
    const v = await m.base.llamar<{ prendas: object[] }>('ver_pedido', { codigo: o.codigo }, 'servidor');
    expect(v.prendas[0]).toMatchObject({ nombre: 'Prenda con historia', color: 'Negro', talle: 'S', precio: 4_500_000 });
  });

  it('dos prendas con el mismo nombre tienen direcciones distintas', async () => {
    const [a, b] = [await m.prenda({ nombre: 'Blazer rosa' }), await m.prenda({ nombre: 'Blazer rosa' })];
    expect([a.slug, b.slug]).toEqual(['blazer-rosa', 'blazer-rosa-2']);
  });

  it('una vendida sale del catálogo, una reservada se queda, y las dos fichas siguen abriendo', async () => {
    const [vendida, reservada] = [await m.prenda(), await m.prenda()];
    const o = await crear(compra(vendida.talles)); await crear(compra(reservada.talles));
    await m.base.llamar('marcar_pagado', { id: await idDe(o.codigo) }, m.duena);
    const ids = (await m.base.llamar<{ id: string }[]>('catalogo')).map((g) => g.id);
    expect([ids.includes(vendida.id), ids.includes(reservada.id)]).toEqual([false, true]);
    expect(await m.base.llamar('ficha', { slug: vendida.slug })).toMatchObject({ id: vendida.id });
  });
});
