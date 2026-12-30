// Qué queda de una persona. Después de cada baja se la busca en toda la base, tabla por tabla, y no solo donde se supone que está.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { compra, motivo, mundoLocal, type Creado, type Mundo } from './preparar.ts';

const DIA = 86_400_000;
let m: Mundo;
beforeAll(async () => {
  m = await mundoLocal();
  const { version } = await m.base.llamar<{ version: string }>('panel_agenda', {}, m.duena);
  await m.base.llamar('guardar_agenda', { version, minutos: 45, lugares: 3, antesHoras: 2, dias: 30, semana: [1, 2, 3, 4, 5, 6, 7].map((dia) => ({ dia, desde: '10:00', hasta: '20:00' })), especiales: [] }, m.duena);
});
beforeEach(() => m.hora(null));
afterAll(() => m.cerrar());

/** En qué columnas de toda la base aparece alguna de estas palabras. */
async function dondeEsta(...palabras: string[]): Promise<string[]> {
  const tablas = await m.conexion.consultar<{ t: string }>(`select format('%I.%I', schemaname, tablename) as t from pg_tables where schemaname in ('tienda', 'cuentas') order by 1`);
  const donde = new Set<string>();
  for (const { t } of tablas) for (const { fila } of await m.conexion.consultar<{ fila: Record<string, unknown> }>(`select to_jsonb(x) as fila from ${t} x`))
    for (const [k, v] of Object.entries(fila)) if (palabras.some((p) => JSON.stringify(v)?.toLowerCase().includes(p.toLowerCase()))) donde.add(`${t}.${k}`);
  return [...donde];
}
/** Lleva el nombre en cada parte: buscándolo, aparece la dirección aunque haya quedado suelta. */
const casaDe = (nombre: string) => ({ calle: `Calle ${nombre} 742`, piso: '3B', localidad: `Localidad ${nombre}`, provincia: 'Tucumán', codigoPostal: '4000', indicaciones: `Timbre ${nombre}` });
interface Quien { nombre: string; mail: string; telefono: string; clienta?: string | null }
const idDe = async (o: Creado) => (await m.conexion.consultar<{ id: string }>('select id from tienda.pedidos where numero = $1', [o.numero]))[0]!.id;
const reservar = async (q: Quien) => m.base.llamar<Creado>('crear_pedido', compra((await m.prenda()).talles, { clienta: null, ...q, entrega: 'coordinar', direccion: casaDe(q.nombre) }), 'servidor');
const terminar = async (o: Creado) => { const id = await idDe(o); await m.base.llamar('marcar_pagado', { id }, m.duena); await m.conexion.consultar(`update tienda.pedidos set estado = 'entregado' where id = $1`, [id]); return id; };
const pedirCita = async (q: Quien) => m.base.llamar('pedir_cita', { intento: randomUUID(), inicio: (await m.base.llamar<{ dias: { horas: string[] }[] }>('citas_libres')).dias[0]!.horas[0], nombre: q.nombre, telefono: q.telefono, mensaje: `Soy ${q.nombre}`, prenda: null, clienta: q.clienta ?? null, conexion: randomUUID() }, 'servidor');
const arrepentirse = async (q: Quien, pedido = '') => { const { codigo } = await m.base.llamar<{ codigo: string }>('pedir_arrepentimiento', { ...q, pedido, detalle: `Soy ${q.nombre} y me quedó grande` }, 'servidor'); return (await m.conexion.consultar<{ id: string }>('select id from tienda.arrepentimientos where codigo = $1', [codigo]))[0]!.id; };
const resolver = (id: string) => m.base.llamar('resolver_arrepentimiento', { id }, m.duena);
const anotarEnLaVenta = async (id: string, notas: string) => { const v = await m.base.llamar<Record<string, unknown>>('panel_pedido', { id }, m.duena); await m.base.llamar('cambiar_venta', { id, version: v.version, canal: 'web', fecha: v.fecha, descuento: 0, envio: 0, envioForma: '', notas, entregadaEl: null, ficha: (v.ficha as { id: string } | null)?.id ?? null }, m.duena); };
const limpiar = (dias: number) => m.hora(new Date(Date.now() + dias * DIA + 2 * 3_600_000)).then(() => m.base.llamar('liberar_vencidas', {}, 'servidor'));
/** Todo lo que puede hacer una clienta: una compra con envío y notas del equipo, otra que dejó vencer, una cita y un arrepentimiento. */
async function vida(q: Quien) {
  const o = await reservar(q); const id = await idDe(o);
  await m.base.llamar('marcar_pagado', { id }, m.duena); await anotarEnLaVenta(id, `Llamar a ${q.nombre} al ${q.telefono}`); await m.conexion.consultar(`update tienda.pedidos set estado = 'entregado' where id = $1`, [id]);
  await resolver(await arrepentirse(q, String(o.numero)));
  await pedirCita(q);
  await reservar(q); await m.hora(new Date(Date.now() + 2 * 3_600_000)); await m.base.llamar('liberar_vencidas', {}, 'servidor'); await m.hora(null);
  return id;
}

describe('RNF10 · quien pide que la borren no queda en ningún lado', () => {
  it('si borra su cuenta', async () => {
    const q = { nombre: 'Zulemasecreta', mail: 'zulemasecreta@prueba.test', telefono: '3817770001' };
    const cuenta = await m.persona(q.mail);
    await m.base.llamar('guardar_perfil', { nombre: q.nombre, telefono: q.telefono, direccion: casaDe(q.nombre) }, cuenta);
    const id = await vida({ ...q, clienta: cuenta.id });
    const suyo = [q.nombre, q.mail, q.telefono, cuenta.id];
    expect((await dondeEsta(...suyo)).length).toBeGreaterThan(10); // La prueba busca bien: antes, está en todos lados.
    await m.base.llamar('olvidarme', {}, cuenta); await m.conexion.consultar('delete from cuentas.personas where id = $1', [cuenta.id]);
    // Queda anotado que la cuenta se borró, con un número que ya no lleva a nadie.
    expect(await dondeEsta(...suyo)).toEqual(['tienda.registro.quien', 'tienda.registro.sobre']);
    expect(await m.conexion.consultar('select nombre, total from tienda.pedidos where id = $1', [id])).toEqual([{ nombre: 'Clienta', total: 4_500_000 }]);
  });

  it('si la borra el equipo: también lo que no llegó a su ficha', async () => {
    const q = { nombre: 'Yolandasecreta', mail: 'yolandasecreta@prueba.test', telefono: '3817770002' };
    const id = await vida(q);
    const [f] = await m.conexion.consultar<{ ficha_id: string }>('select ficha_id from tienda.pedidos where id = $1', [id]);
    const borrar = () => motivo(m.base.llamar('borrar_clienta', { id: f!.ficha_id }, m.duena));
    expect(await borrar()).toBe('cita_pendiente');
    await m.conexion.consultar(`update tienda.citas set inicio = now() - interval '1 day' where telefono = $1`, [q.telefono]);
    const otro = await arrepentirse(q); expect(await borrar()).toBe('arrepentimiento_pendiente'); await resolver(otro);
    const viva = await reservar(q); expect(await borrar()).toBe('pedido_en_curso');
    await m.base.llamar('cancelar_pedido', { id: await idDe(viva), intento: randomUUID() }, m.duena);
    expect(await borrar()).toBe('ok');
    expect(await dondeEsta(q.nombre, q.mail, q.telefono)).toEqual([]);
  });

  it('si reservó y no pagó, al mes no queda nada: tampoco lo que anotó el equipo ni de qué cuenta era', async () => {
    const q = { nombre: 'Ximenasecreta', mail: 'ximenasecreta@prueba.test', telefono: '3817770003' };
    const cuenta = await m.persona('otra-direccion@prueba.test');
    const o = await reservar({ ...q, clienta: cuenta.id }); await anotarEnLaVenta(await idDe(o), `Llamar a ${q.nombre}`);
    await reservar({ ...q, mail: `b-${q.mail}`, telefono: '3817770013' }); await pedirCita(q);
    const queda = () => dondeEsta(q.nombre, q.mail, q.telefono);
    await limpiar(0); expect((await queda()).length).toBeGreaterThan(4);
    await limpiar(29); expect((await queda()).length).toBeGreaterThan(4);
    await limpiar(33); expect(await queda()).toEqual([]);
    expect(await m.base.llamar('mis_pedidos', {}, cuenta)).toEqual([]);
    expect((await m.conexion.consultar('select 1 from tienda.intentos')).length).toBe(0);
  });
});

describe('RNF10 · y a las demás no las toca', () => {
  it('dos personas con el mismo teléfono: la baja de una no borra la compra de la otra', async () => {
    const telefono = '3815554321';
    const madre = await m.persona('madre@prueba.test');
    const [suya, dela] = [await terminar(await reservar({ nombre: 'Marta Prueba', mail: 'madre@prueba.test', telefono, clienta: madre.id })), await terminar(await reservar({ nombre: 'Julia Prueba', mail: 'hija@prueba.test', telefono }))];
    await m.base.llamar('olvidarme', {}, madre);
    const ver = async (id: string) => (await m.conexion.consultar('select nombre, mail, telefono from tienda.pedidos where id = $1', [id]))[0];
    expect(await ver(suya)).toEqual({ nombre: 'Clienta', mail: '', telefono: '' });
    expect(await ver(dela)).toEqual({ nombre: 'Julia Prueba', mail: 'hija@prueba.test', telefono });
  });

  it('su ficha del showroom, sin mail, también es suya; la de otra con el mismo teléfono, no', async () => {
    const enElShowroom = async (nombre: string, telefono: string) => (await m.base.llamar<{ id: string }>('guardar_clienta', { nueva: randomUUID(), nombre, telefono, mail: '', instagram: 'algo', talles: '', notas: 'Prefiere azules' }, m.duena)).id;
    const queda = async (id: string) => (await m.conexion.consultar('select 1 from tienda.fichas where id = $1', [id])).length === 1;
    for (const [ficha, quien, telefono, esperado] of [['María Olga Prueba', 'Maria Olga', '3815559876', false], ['Norma Prueba', 'Sofía Prueba', '3815559877', true]] as const) {
      const cuenta = await m.persona(); const [{ mail }] = await m.conexion.consultar<{ mail: string }>('select mail from cuentas.personas where id = $1', [cuenta.id]) as [{ mail: string }];
      const id = await enElShowroom(ficha, telefono);
      const venta = await terminar(await reservar({ nombre: quien, mail, telefono, clienta: cuenta.id }));
      expect((await m.conexion.consultar<{ ficha_id: string }>('select ficha_id from tienda.pedidos where id = $1', [venta]))[0]!.ficha_id).toBe(id);
      await m.base.llamar('olvidarme', {}, cuenta);
      expect([ficha, await queda(id)]).toEqual([ficha, esperado]);
    }
  });

  it('nadie le frena la baja a otra: una reserva sin pagar o un arrepentimiento con su mail los puede mandar cualquiera', async () => {
    const q = { nombre: 'Irma Prueba', mail: 'irma@prueba.test', telefono: '3815556001' };
    const irma = await m.persona(q.mail);
    await reservar(q); const pedido = await arrepentirse(q, 'no me acuerdo');
    expect(await motivo(m.base.llamar('olvidarme', {}, irma))).toBe('ok');
    // El arrepentimiento, por si era de ella, sigue hasta que el equipo lo resuelva. Ahí se borran los datos.
    expect((await dondeEsta(q.nombre, q.mail)).filter((x) => x.includes('arrepentimientos'))).not.toEqual([]);
    await resolver(pedido);
    expect((await dondeEsta(q.nombre, q.mail)).filter((x) => x.includes('arrepentimientos'))).toEqual([]);
    await limpiar(0); await limpiar(33); expect(await dondeEsta(q.nombre, q.mail)).toEqual(['cuentas.personas.mail']); // La cuenta la borra la tienda en el paso siguiente.
  });

  it('con plata pendiente, la baja espera: si debe o si tiene a favor', async () => {
    const q = { nombre: 'Lidia Prueba', mail: 'lidia@prueba.test', telefono: '3815556002' };
    const lidia = await m.persona(q.mail);
    const id = await idDe(await reservar({ ...q, clienta: lidia.id }));
    await m.conexion.consultar(`update tienda.pedidos set estado = 'entregado' where id = $1`, [id]);
    expect(await motivo(m.base.llamar('olvidarme', {}, lidia))).toBe('pedido_en_curso');
    const medio = (await m.base.llamar<{ id: string }[]>('panel_medios', {}, m.duena))[0]!.id;
    const pagar = (tipo: string, monto: number) => m.conexion.consultar(`insert into tienda.pagos (pedido_id, medio_id, tipo, monto, fecha, detalle) values ($1, $2, $3, $4, tienda.hoy(), '')`, [id, medio, tipo, monto]);
    await pagar('total', 5_000_000); expect(await motivo(m.base.llamar('olvidarme', {}, lidia))).toBe('pedido_en_curso');
    await pagar('reintegro', 500_000); expect(await motivo(m.base.llamar('olvidarme', {}, lidia))).toBe('ok');
  });

  it('quien es del equipo no borra su cuenta sin salir antes: la última administradora no deja el panel cerrado', async () => {
    expect(await motivo(m.base.llamar('olvidarme', {}, m.duena))).toBe('es_del_equipo');
    expect(await m.base.llamar('mi_rol', {}, m.duena)).toBe('administradora');
  });
});

describe('RNF10 · lo que se publica y lo que se puede escribir', () => {
  it('de cada talle se publica cuántos quedan, hasta cuatro, y nunca cuántos entraron ni cuántos se vendieron', async () => {
    const [muchas, dos, una] = [await m.prenda({ unidades: 9 }), await m.prenda({ unidades: 2 }), await m.prenda()];
    const ver = async (slug: string) => { const f = await m.base.llamar<{ unica: boolean; talles: Record<string, unknown>[] }>('ficha', { slug }); return [f.unica, f.talles[0]!.libres, f.talles[0]!.reservada]; };
    expect(Object.keys((await m.base.llamar<{ talles: object[] }>('ficha', { slug: muchas.slug })).talles[0]!).sort()).toEqual(['id', 'libres', 'medidas', 'nombre', 'reservada']);
    expect([await ver(muchas.slug), await ver(dos.slug), await ver(una.slug)]).toEqual([[false, 4, false], [false, 2, false], [true, 1, false]]);
    await terminar(await m.base.llamar<Creado>('crear_pedido', compra(dos.talles), 'servidor'));
    expect(await ver(dos.slug)).toEqual([false, 1, false]); // Queda una, pero no era única.
    await m.base.llamar('crear_pedido', compra(una.talles), 'servidor');
    expect(await ver(una.slug)).toEqual([true, 0, true]);
    for (const f of [m.base.llamar('catalogo'), m.base.llamar('ficha', { slug: dos.slug }), m.base.llamar('lineas', { talles: dos.talles })]) expect(JSON.stringify(await f)).not.toMatch(/unidades|vendid|proveedor|costo/);
  });

  it('lo que cada clienta guarda en su cuenta tiene un largo máximo, también si se saltea la tienda', async () => {
    const p = await m.persona();
    const guardar = (d: object) => motivo(m.base.llamar('guardar_perfil', { nombre: 'Ana', telefono: '3815550000', direccion: casaDe('Ana'), ...d }, p));
    expect(await guardar({})).toBe('ok');
    expect(await guardar({ direccion: { calle: 'x'.repeat(5_000_000) } })).toMatch(/clientas_direccion_check/);
    for (const [campo, valor] of [['nombre', 'x'.repeat(121)], ['telefono', '<b>']]) expect(await motivo(m.conexion.consultar(`update tienda.clientas set ${campo} = $1 where id = $2`, [valor, p.id]))).toMatch(/violates check constraint/);
  });

  it('una función que se agregue y no se anote en la lista de permisos nace cerrada', async () => {
    await m.conexion.consultar(`create function tienda.olvidada(p jsonb default '{}') returns jsonb language sql security definer set search_path = '' as $$ select to_jsonb(1) $$`);
    for (const rol of ['tienda_publica', 'tienda_persona', 'tienda_servidor']) expect(await m.conexion.consultar(`select has_function_privilege($1, 'tienda.olvidada(jsonb)', 'execute') as puede`, [rol])).toEqual([{ puede: false }]);
    await m.conexion.consultar('drop function tienda.olvidada(jsonb)');
  });

  it('queda anotado cuántas unidades había y cuántas quedaron cuando alguien las cambia', async () => {
    const p = await m.prenda({ unidades: 3 });
    const v = await m.base.llamar<Record<string, unknown> & { talles: { id: string }[] }>('panel_prenda', { id: p.id }, m.duena);
    await m.base.llamar('guardar_prenda', { id: p.id, version: v.version, nombre: v.nombre, tipo: v.tipo, color: v.color, precio: v.precio, talles: [{ id: v.talles[0]!.id, nombre: 'M', medidas: '', libres: 1, libresVistas: 3 }] }, m.duena);
    expect(await m.conexion.consultar(`select datos -> 'antes' ->> 'unidades' as antes, datos -> 'ahora' ->> 'unidades' as ahora from tienda.registro where sobre = $1 and que = 'prenda cambiada'`, [p.id])).toEqual([{ antes: '3', ahora: '1' }]);
  });
});
