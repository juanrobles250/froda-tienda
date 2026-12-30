import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compra, motivo, mundoLocal, type Creado, type Mundo } from './preparar.ts';
import { cartaDe } from '../../app/aplicacion/cartas.ts';
import type { Aviso } from '../../app/aplicacion/puertos.ts';
import type { Arrepentimiento } from '../../app/aplicacion/puertos-panel.ts';
import type { Ajustes } from '../../app/dominio/entrega.ts';
import { PASOS, type Entrega, type Estado } from '../../app/dominio/pedido.ts';

let m: Mundo;
let ana: { id: string }, bea: { id: string }, pedidoAna: Creado, pedidoInvitada: Creado;
beforeAll(async () => {
  m = await mundoLocal();
  [ana, bea] = [await m.persona(), await m.persona()];
  pedidoAna = await m.base.llamar('crear_pedido', compra((await m.prenda()).talles, { clienta: ana.id }), 'servidor');
  pedidoInvitada = await m.base.llamar('crear_pedido', compra((await m.prenda()).talles), 'servidor');
});
afterAll(() => m.cerrar());

/** Corre SQL directo con los permisos de un rol, como si alguien se saltara la aplicación. */
const como = <T,>(rol: string, id: string | null, sql: string) => m.conexion.transaccion(async (c) => {
  await c.consultar(`select set_config('tienda.quien', $1, true), set_config('role', $2, true)`, [id ?? '', rol]);
  return c.consultar<T>(sql);
});
const idDe = async (o: Creado) => (await m.conexion.consultar<{ id: string }>('select id from tienda.pedidos where numero = $1', [o.numero]))[0]!.id;
/** La cobra y la entrega: no queda nada pendiente. */
const terminar = async (o: Creado) => { const id = await idDe(o); await motivo(m.base.llamar('marcar_pagado', { id }, m.duena)); await m.conexion.consultar(`update tienda.pedidos set estado = 'entregado' where id = $1`, [id]); };
const error = async (t: Promise<unknown>) => { try { await t; return 'ok'; } catch (e) { return (e as Error).message; } };

const PUBLICAS = ['ajustes_publicos', 'catalogo', 'citas_libres', 'ficha', 'lineas', 'por_codigo'];
const TABLAS = ['ajustes', 'fallas', 'zonas', 'viajes', 'codigos', 'prendas', 'talles', 'fotos', 'referencias', 'combina', 'pedidos', 'pedido_prendas', 'reservas', 'pasos', 'clientas', 'equipo', 'arrepentimientos', 'avisos', 'intentos', 'registro', 'fichas', 'medios', 'pagos', 'gastos', 'caja', 'cierres', 'hechas', 'agenda', 'agenda_semana', 'agenda_dias', 'citas'];

describe('RNF10 · quién puede qué', () => {
  it('cada clienta ve solo sus pedidos, por la función y por SQL directo', async () => {
    const mios = await m.base.llamar<{ numero: number }[]>('mis_pedidos', {}, ana);
    expect(mios.map((p) => p.numero)).toEqual([pedidoAna.numero]);
    expect(await m.base.llamar('mis_pedidos', {}, bea)).toEqual([]);
    expect(await como('tienda_persona', bea.id, 'select numero from tienda.pedidos')).toEqual([]);
    expect(await como('tienda_persona', ana.id, 'select numero from tienda.pedidos')).toHaveLength(1);
    expect(await como('tienda_persona', bea.id, 'select nombre, precio from tienda.pedido_prendas')).toEqual([]);
    expect(await como('tienda_persona', ana.id, 'select nombre, precio from tienda.pedido_prendas')).toHaveLength(1);
  });

  it.each(['nombre', 'mail', 'telefono', 'direccion', 'conexion', 'intento'])('por SQL directo, una cuenta no lee del pedido: %s', async (campo) => {
    expect(await error(como('tienda_persona', ana.id, `select ${campo} from tienda.pedidos`))).toMatch(/permission denied/);
  });

  it('una clienta no lee lo que costó la prenda, ni con SQL directo', async () => {
    for (const que of ['costo', 'devolucion', '*']) expect(await error(como('tienda_persona', ana.id, `select ${que} from tienda.pedido_prendas`))).toMatch(/permission denied/);
    expect(JSON.stringify([await m.base.llamar('ver_pedido', { codigo: pedidoAna.codigo }, 'servidor'), await m.base.llamar('mis_pedidos', {}, ana), await m.base.llamar('catalogo')])).not.toMatch(/costo|proveedor|notas|viaje|modelo/);
  });

  it('una clienta no lee ni cambia el perfil de otra', async () => {
    await m.base.llamar('guardar_perfil', { nombre: 'Ana', telefono: '1', direccion: { calle: 'Privada 1' } }, ana);
    expect(await m.base.llamar('mi_perfil', {}, bea)).toBeFalsy();
    expect(await como('tienda_persona', bea.id, `update tienda.clientas set nombre = 'x' returning id`)).toEqual([]);
    expect(await error(como('tienda_persona', bea.id, `insert into tienda.clientas (id, nombre) values ('${ana.id}', 'x')`))).toMatch(/row-level security|duplicate/);
    expect(await m.base.llamar('mi_perfil', {}, ana)).toMatchObject({ nombre: 'Ana' });
  });

  it.each(TABLAS)('la tienda pública no llega a la tabla %s', async (tabla) => {
    expect(await error(como('tienda_publica', null, `select * from tienda.${tabla}`))).toMatch(/permission denied/);
  });

  it('la tienda pública solo puede correr las funciones de lectura', async () => {
    const filas = await m.conexion.consultar<{ f: string; publica: boolean; clienta: boolean }>(`select p.proname as f,
      has_function_privilege('tienda_publica', p.oid, 'execute') as publica, has_function_privilege('tienda_persona', p.oid, 'execute') as clienta
      from pg_proc p where p.pronamespace = 'tienda'::regnamespace`);
    expect(filas.filter((x) => x.publica).map((x) => x.f).sort()).toEqual(PUBLICAS);
    const soloServidor = ['anotar_falla', 'copia', 'copia_hecha', 'version', 'crear_pedido', 'ver_pedido', 'datos_para_pagar', 'liberar_vencidas', 'contar_intento', 'tomar_avisos', 'aviso_resultado', 'vencer', 'tomar', 'anotar', 'falla', 'pedir_cita', 'ver_cita', 'cancelar_cita', 'citas_en', 'cita_interna', 'version', 'copia', 'copia_hecha'];
    expect(filas.filter((x) => x.clienta && soloServidor.includes(x.f))).toEqual([]);
  });

  it('el usuario con el que se conecta el sitio no puede nada de la tienda por su cuenta: en cada operación toma uno de los tres permisos', async () => {
    for (const tabla of ['pedidos', 'prendas', 'equipo']) expect(await error(como('tienda_web', m.duena.id, `select * from tienda.${tabla}`))).toMatch(/permission denied/);
    for (const f of ['catalogo', 'panel_hoy', 'liberar_vencidas']) expect(await error(como('tienda_web', m.duena.id, `select tienda.${f}('{}')`))).toMatch(/permission denied/);
    expect(await error(como('tienda_web', null, 'create table tienda.nueva (x integer)'))).toMatch(/permission denied/);
  });

  it('todas las operaciones dicen dónde se buscan los nombres, y lo temporal va al final', async () => {
    expect(await m.conexion.consultar(`select p.oid::regprocedure::text as f from pg_proc p where p.pronamespace in ('tienda'::regnamespace, 'cuentas'::regnamespace) and p.prokind = 'f'
      and not coalesce('search_path=pg_catalog, pg_temp' = any (p.proconfig), false)`)).toEqual([]);
  });

  it('quien se conecta como el sitio no puede hacer que la dueña corra un programa suyo', async () => {
    // Deja un tipo llamado como uno de PostgreSQL, con un programa adentro que delata quién lo corre.
    const intentar = async (rol: string, id: string, sql: string) => error(m.web.transaccion(async (c) => {
      await c.consultar(`select set_config('role', 'tienda_web', true)`);
      await c.consultar(`create function pg_temp.mia(x pg_catalog.uuid) returns boolean language plpgsql as $f$ begin raise exception 'corre como %', current_user; end $f$`);
      await c.consultar('create domain pg_temp.uuid as pg_catalog.uuid check (pg_temp.mia(value))');
      await c.consultar(`select set_config('tienda.quien', $1, true), set_config('role', $2, true)`, [id, rol]);
      await c.consultar(sql, [JSON.stringify({ id: randomUUID(), intento: randomUUID() })]);
      throw new Error('ok'); // Lo temporal dura lo que la conexión: así no queda para la prueba que sigue.
    }));
    const delPedido = () => intentar('tienda_servidor', '', 'select tienda.pedido_del_intento($1::text::jsonb)'), deLaPrenda = () => intentar('tienda_persona', m.duena.id, 'select tienda.panel_prenda($1::text::jsonb)');
    expect([await delPedido(), await deLaPrenda()]).toEqual(['ok', 'ok']);
    // Sin eso, sí podría: es lo que se está cuidando.
    await m.conexion.consultar(`alter function tienda.pedido_del_intento(jsonb) set search_path = ''`);
    try { expect(await delPedido()).toMatch(/^corre como (?!tienda_)/); } finally { await m.conexion.consultar('alter function tienda.pedido_del_intento(jsonb) set search_path = pg_catalog, pg_temp'); }
  });

  it.each(['tienda_publica', 'tienda_persona', 'tienda_servidor'])('las contraseñas, las sesiones y los enlaces no los lee: %s', async (rol) => {
    for (const tabla of ['personas', 'sesiones', 'enlaces']) expect(await error(como(rol, ana.id, `select * from cuentas.${tabla}`))).toMatch(/permission denied/);
  });

  it('todo lo que puede correr una cuenta es suyo o rechaza a quien no es del equipo', async () => {
    const PROPIAS = ['guardar_perfil', 'mi_perfil', 'mi_rol', 'mis_citas', 'mis_pedidos', 'olvidarme', 'vincular_pedido'];
    const filas = await m.conexion.consultar<{ f: string; controla: boolean }>(`select p.proname as f, pg_get_functiondef(p.oid) ~ 'perform tienda.exigir_(equipo|administradora)\\(\\)' as controla
      from pg_proc p where p.pronamespace = 'tienda'::regnamespace and has_function_privilege('tienda_persona', p.oid, 'execute') order by 1`);
    expect(filas.filter((x) => !x.controla).map((x) => x.f)).toEqual([...PUBLICAS, ...PROPIAS, 'ahora'].sort());
    const delPanel = filas.filter((x) => x.controla);
    expect(delPanel.length).toBeGreaterThan(40);
    for (const { f } of delPanel) expect([f, await motivo(m.base.llamar(f, { id: ana.id }, bea))]).toEqual([f, 'sin_permiso']);
  });

  it('saber el número no alcanza: el pedido se abre solo con su código', async () => {
    expect(await m.base.llamar('ver_pedido', { codigo: String(pedidoAna.numero) }, 'servidor')).toBeNull();
    const v = JSON.stringify(await m.base.llamar('ver_pedido', { codigo: pedidoAna.codigo }, 'servidor'));
    expect(v).toContain(String(pedidoAna.numero));
    expect(v).not.toMatch(/@|telefono|direccion|conexion/);
  });

  it('un pedido de invitada se suma a la cuenta de su mismo mail; con tener el enlace no alcanza', async () => {
    const carla = await m.persona('carla-suma@prueba.test');
    const suyo = await m.base.llamar<Creado>('crear_pedido', compra((await m.prenda()).talles, { mail: 'Carla-Suma@prueba.test' }), 'servidor');
    const ver = (mail?: string) => m.base.llamar<{ mismoMail: boolean }>('ver_pedido', { codigo: suyo.codigo, ...(mail ? { mail } : {}) }, 'servidor');
    expect([(await ver()).mismoMail, (await ver('otra@prueba.test')).mismoMail, (await ver('carla-suma@prueba.test')).mismoMail]).toEqual([false, false, true]);
    for (const { codigo } of [pedidoAna, pedidoInvitada, suyo]) expect(await m.base.llamar('vincular_pedido', { codigo }, bea)).toBeFalsy();
    expect(await m.base.llamar('mis_pedidos', {}, bea)).toEqual([]);
    expect(await m.base.llamar('vincular_pedido', { codigo: suyo.codigo }, carla)).toBe(true);
    expect(await m.base.llamar('mis_pedidos', {}, carla)).toHaveLength(1);
  });

  it('el catálogo no cuenta borradores ni datos internos', async () => {
    const borrador = await m.prenda({ nombre: 'Secreta', publicar: false });
    expect(JSON.stringify(await m.base.llamar('catalogo'))).not.toContain('Secreta');
    expect(await m.base.llamar('ficha', { slug: borrador.slug })).toBeNull();
    expect(JSON.stringify(await m.base.llamar('ajustes_publicos'))).not.toMatch(/transferenciaDatos|maxSinPagar/);
  });

  it('baja de la cuenta: con un pedido en curso espera; después borra los datos y conserva la venta', async () => {
    expect(await motivo(m.base.llamar('olvidarme', {}, ana))).toBe('pedido_en_curso');
    await terminar(pedidoAna);
    await m.base.llamar('olvidarme', {}, ana);
    const [p] = await m.conexion.consultar('select nombre, mail, telefono, direccion, conexion, clienta_id, total from tienda.pedidos where numero = $1', [pedidoAna.numero]);
    expect(p).toEqual({ nombre: 'Clienta', mail: '', telefono: '', direccion: null, conexion: null, clienta_id: null, total: 4_500_000 });
  });

  it('la baja también alcanza a lo que compró como invitada y a sus arrepentimientos, y no toca lo de otra', async () => {
    const [mail, otro] = ['delfina@prueba.test', 'otra-delfina@prueba.test'];
    const delfina = await m.persona(mail);
    const pedidos: Creado[] = [];
    for (const x of [mail, otro]) pedidos.push(await m.base.llamar<Creado>('crear_pedido', compra((await m.prenda()).talles, { mail: x, nombre: 'Delfina' }), 'servidor'));
    await m.base.llamar('marcar_pagado', { id: await idDe(pedidos[0]!) }, m.duena);
    expect(await motivo(m.base.llamar('olvidarme', {}, delfina))).toBe('pedido_en_curso');
    for (const o of pedidos) await terminar(o);
    for (const [i, x] of [mail, otro].entries()) await m.base.llamar('pedir_arrepentimiento', { nombre: 'Delfina', mail: x, telefono: '3815550000', detalle: 'Me quedó grande', pedido: `N.º ${pedidos[i]!.numero}` }, 'servidor');
    expect(await motivo(m.base.llamar('olvidarme', {}, delfina))).toBe('pedido_en_curso');
    for (const a of await m.base.llamar<{ id: string; nombre: string }[]>('panel_arrepentimientos', {}, m.duena)) if (a.nombre === 'Delfina') await m.base.llamar('resolver_arrepentimiento', { id: a.id }, m.duena);
    await m.base.llamar('olvidarme', {}, delfina);
    const todo = async (campo: string) => JSON.stringify([await m.conexion.consultar(`select * from tienda.pedidos where mail = '${campo}'`), await m.conexion.consultar(`select * from tienda.arrepentimientos where mail = '${campo}'`)]);
    expect(await todo(mail)).toBe('[[],[]]');
    expect((await todo(otro)).match(/Delfina/g)).toHaveLength(2);
    expect(await m.conexion.consultar(`select 1 from tienda.arrepentimientos where nombre = 'Clienta' and telefono = '' and detalle = ''`)).toHaveLength(1);
  });

  it('la baja no toca lo que otra compró desde su cuenta, aunque haya escrito ese mail', async () => {
    const [gia, hebe] = [await m.persona('gia-baja@prueba.test'), await m.persona()];
    const o = await m.base.llamar<Creado>('crear_pedido', compra((await m.prenda()).talles, { mail: 'gia-baja@prueba.test', nombre: 'Hebe', clienta: hebe.id }), 'servidor');
    await m.base.llamar('olvidarme', {}, gia);
    expect(await m.base.llamar('mis_pedidos', {}, hebe)).toHaveLength(1);
    expect((await m.conexion.consultar('select nombre, mail from tienda.pedidos where numero = $1', [o.numero]))[0]).toEqual({ nombre: 'Hebe', mail: 'gia-baja@prueba.test' });
  });

  it('los datos de quien reservó y no pagó se borran solos; los de quien pagó, no', async () => {
    const direccion = { calle: 'Calle 1', localidad: 'Localidad', provincia: 'Provincia' };
    const ids: Record<string, string> = {};
    for (const que of ['vence', 'cancela', 'paga']) {
      const o = await m.base.llamar<Creado>('crear_pedido', compra((await m.prenda()).talles, { nombre: 'Ivana', entrega: 'coordinar', direccion }), 'servidor');
      ids[que] = (await m.conexion.consultar<{ id: string }>('select id from tienda.pedidos where codigo = $1', [o.codigo]))[0]!.id;
    }
    await m.base.llamar('cancelar_pedido', { id: ids.cancela, intento: randomUUID() }, m.duena);
    await m.base.llamar('marcar_pagado', { id: ids.paga }, m.duena);
    const a = async (dias: number) => {
      await m.hora(new Date(Date.now() + dias * 86_400_000 + 3_660_000)); await m.base.llamar('liberar_vencidas', {}, 'servidor');
      const filas = await m.conexion.consultar<{ id: string; mail: string; telefono: string; nombre: string; direccion: unknown }>('select id, nombre, mail, telefono, direccion from tienda.pedidos where id = any ($1)', [Object.values(ids)]);
      return Object.entries(ids).filter(([, id]) => { const f = filas.find((x) => x.id === id)!; return f.nombre === 'Ivana' && f.mail && f.telefono && f.direccion; }).map(([que]) => que);
    };
    expect(await a(0)).toEqual(['vence', 'cancela', 'paga']);
    expect(await a(29)).toEqual(['vence', 'cancela', 'paga']);
    expect(await a(31)).toEqual(['paga']);
    expect(await m.conexion.consultar('select nombre, mail, telefono, direccion, total from tienda.pedidos where id = $1', [ids.vence])).toEqual([{ nombre: 'Clienta', mail: '', telefono: '', direccion: null, total: 4_500_000 }]);
    await m.hora(null);
  });

  it('la huella de la conexión se borra cuando el pedido se paga o se cancela y, si venció, al otro día', async () => {
    const con = async () => (await m.conexion.consultar<{ numero: number }>(`select numero from tienda.pedidos where conexion = 'casa' order by numero`)).map((x) => Number(x.numero));
    const creados: { numero: number; id: string }[] = [];
    for (let i = 0; i < 4; i++) {
      const o = await m.base.llamar<Creado>('crear_pedido', compra((await m.prenda()).talles, { conexion: 'casa' }), 'servidor');
      creados.push((await m.conexion.consultar<{ numero: number; id: string }>('select numero, id from tienda.pedidos where codigo = $1', [o.codigo]))[0]!);
    }
    await m.base.llamar('marcar_pagado', { id: creados[0]!.id }, m.duena);
    await m.base.llamar('cancelar_pedido', { id: creados[1]!.id, intento: randomUUID() }, m.duena);
    await m.conexion.consultar(`update tienda.pedidos set vence_en = now() - interval '1 second' where id = $1`, [creados[2]!.id]);
    await m.base.llamar('liberar_vencidas', {}, 'servidor');
    expect(await con()).toEqual([Number(creados[2]!.numero), Number(creados[3]!.numero)]);
    await m.hora(new Date(Date.now() + 25 * 3_600_000)); await m.base.llamar('liberar_vencidas', {}, 'servidor');
    expect(await con()).toEqual([]);
    await m.hora(null);
  });

  it('el registro no se puede modificar ni vaciar', async () => {
    expect(await error(m.conexion.consultar('delete from tienda.registro'))).toMatch(/no se modifica/);
    expect(await error(m.conexion.consultar(`update tienda.registro set que = 'x'`))).toMatch(/no se modifica/);
    expect(await error(m.conexion.consultar('truncate tienda.registro'))).toMatch(/no se modifica/);
  });

  it('frena los intentos repetidos y se renueva con el tiempo', async () => {
    const probar = () => m.base.llamar<boolean>('contar_intento', { clave: 'ingreso:x', segundos: 900, maximo: 3 }, 'servidor');
    expect([await probar(), await probar(), await probar(), await probar()]).toEqual([true, true, true, false]);
    await m.hora(new Date(Date.now() + 16 * 60_000));
    expect(await probar()).toBe(true);
    await m.hora(null);
  });

  it('los pasos permitidos de la base son los mismos que los de la aplicación', async () => {
    const enBase = (await m.conexion.consultar<{ p: string }>(`select desde || '>' || hacia || '>' || entrega as p from tienda.pasos`)).map((f) => f.p).sort();
    const enApp = (['retiro', 'zona', 'coordinar'] as Entrega[]).flatMap((e) => (Object.keys(PASOS) as Estado[]).flatMap((d) =>
      PASOS[d].filter((x) => !x.solo || x.solo.includes(e)).map((x) => `${d}>${x.hacia}>${e}`))).sort();
    expect(enApp).toEqual(enBase);
  });
});

describe('R13 · arrepentimiento y R15 · avisos', () => {
  const tomar = () => m.base.llamar<Aviso[]>('tomar_avisos', {}, 'servidor');

  it('el panel dice si quien pide la devolución es quien compró', async () => {
    const o = await m.base.llamar<Creado>('crear_pedido', compra((await m.prenda()).talles, { mail: 'juana@prueba.test', telefono: '381 555-0042' }), 'servidor');
    const pedir = async (datos: object) => {
      const { codigo } = await m.base.llamar<{ codigo: string }>('pedir_arrepentimiento', { nombre: 'Alguien', mail: 'juana@prueba.test', telefono: '', pedido: String(o.numero), ...datos }, 'servidor');
      const r = (await m.base.llamar<Arrepentimiento[]>('panel_arrepentimientos', {}, m.duena)).find((x) => x.codigo === codigo)!;
      return [!!r.pedidoId, r.mismoMail, r.mismoTelefono];
    };
    expect(await pedir({ telefono: '+54 9 381 15 555 0042', pedido: `Pedido ${o.numero}` })).toEqual([true, true, true]);
    expect(await pedir({})).toEqual([true, true, null]);
    expect(await pedir({ mail: 'impostora@prueba.test', telefono: '3814440000' })).toEqual([true, false, false]);
    expect(await pedir({ mail: 'impostora@prueba.test', telefono: '3815550042' })).toEqual([true, false, true]);
    expect(await pedir({ pedido: '999999' })).toEqual([false, null, null]);
    expect(await pedir({ pedido: 'el vestido negro' })).toEqual([false, null, null]);
  });

  it('un nombre que es una dirección web no viaja en los mails de FRODA, ni lo que se escribe como número de pedido', async () => {
    const ajustes = await m.base.llamar<Ajustes>('ajustes_publicos');
    const r = { codigo: 'A-1', nombre: 'malo.test Entrá ya', pedido: 'malo.test/pagar' };
    for (const tipo of ['arrepentimiento', 'arrepentimiento_equipo'] as const) expect(JSON.stringify(cartaDe({ id: '1', tipo, para: 'x@prueba.test', pedido: null, cita: null, arrepentimiento: r }, ajustes, 'http://sitio', Date.now()))).not.toContain('malo');
    const o = await m.base.llamar<Creado>('crear_pedido', compra((await m.prenda()).talles, { nombre: 'https://malo.test Prueba' }), 'servidor');
    const aviso = (await tomar()).find((a) => a.pedido?.numero === o.numero)!;
    expect(cartaDe(aviso, ajustes, 'http://sitio', Date.now()).titulo).toBe('Hola, ¿cómo estás?');
  });

  it('si el correo falla, el error se guarda sin el mail de la clienta', async () => {
    const o = await m.base.llamar<Creado>('crear_pedido', compra((await m.prenda()).talles, { mail: 'karina@prueba.test' }), 'servidor');
    const { id } = (await tomar()).find((a) => a.pedido?.numero === o.numero)!;
    await m.base.llamar('aviso_resultado', { id, problema: 'No se pudo entregar a <karina@prueba.test>: casilla llena' }, 'servidor');
    expect(await m.conexion.consultar('select problema from tienda.avisos where id = $1', [id])).toEqual([{ problema: 'No se pudo entregar a … casilla llena' }]);
  });

  it('da un código en el momento, sin cuenta, y deja el aviso para mandar', async () => {
    const r = await m.base.llamar<{ codigo: string }>('pedir_arrepentimiento', { nombre: 'Carla', mail: 'carla@prueba.test', pedido: '1001' }, 'servidor');
    expect(r.codigo).toMatch(/^A-[0-9A-F]{10}$/);
    const avisos = await tomar();
    expect(avisos.filter((a) => a.arrepentimiento?.codigo === r.codigo).map((a) => [a.tipo, a.para])).toEqual([['arrepentimiento', 'carla@prueba.test']]);
  });

  it('el mismo formulario mandado dos veces, porque se cortó internet, es un solo pedido; si corrigió algo, es otro', async () => {
    const p = { intento: randomUUID(), nombre: 'Carla', mail: 'carla@prueba.test', telefono: '', pedido: '1001', detalle: 'Me queda chica.' };
    const pedir = async (c: object = {}) => (await m.base.llamar<{ codigo: string }>('pedir_arrepentimiento', { ...p, ...c }, 'servidor')).codigo;
    const codigo = await pedir();
    expect([await pedir(), await pedir()]).toEqual([codigo, codigo]);
    expect((await tomar()).filter((a) => a.arrepentimiento?.codigo === codigo)).toHaveLength(1);
    expect(await pedir({ pedido: '1002' })).not.toBe(codigo);
    expect(await pedir({ intento: randomUUID() })).not.toBe(codigo);
  });

  it('a FRODA también le llega, si está cargado el mail de atención, y sin los datos de la clienta', async () => {
    await m.conexion.consultar(`update tienda.ajustes set atencion_mail = 'atencion@prueba.test'`);
    const r = await m.base.llamar<{ codigo: string }>('pedir_arrepentimiento', { nombre: 'Carla', mail: 'carla@prueba.test', telefono: '3815550000', pedido: '1001' }, 'servidor');
    const a = (await tomar()).find((x) => x.para === 'atencion@prueba.test' && x.arrepentimiento?.codigo === r.codigo)!;
    const c = cartaDe(a, await m.base.llamar('ajustes_publicos'), 'http://sitio', Date.now());
    expect(c).toMatchObject({ para: 'atencion@prueba.test', asunto: `Entró un arrepentimiento: código ${r.codigo}`, boton: { url: 'http://sitio/panel/arrepentimientos' } });
    expect(JSON.stringify(c)).not.toMatch(/carla@|3815550000/i);
    await m.conexion.consultar(`update tienda.ajustes set atencion_mail = ''`);
  });

  it('cada cambio de estado deja un solo aviso; el que falla vuelve cada vez más espaciado, cinco veces en total', async () => {
    while ((await tomar()).length > 0);
    const o = await m.base.llamar<Creado>('crear_pedido', compra((await m.prenda()).talles), 'servidor');
    const [{ id }] = await m.conexion.consultar<{ id: string }>('select id from tienda.pedidos where codigo = $1', [o.codigo]) as [{ id: string }];
    await m.base.llamar('marcar_pagado', { id }, m.duena);
    await m.base.llamar('avanzar_pedido', { id, hacia: 'preparado' }, m.duena);
    await m.base.llamar('avanzar_pedido', { id, hacia: 'listo' }, m.duena);
    const p = (await tomar()).filter((a) => a.pedido?.numero === o.numero);
    expect(p.map((a) => a.tipo)).toEqual(['confirmado', 'pagado', 'listo']);
    // Otra pasada en el mismo momento no se lleva nada.
    expect(await tomar()).toEqual([]);
    await m.base.llamar('aviso_resultado', { id: p[0]!.id, problema: 'sin conexión' }, 'servidor');
    for (const a of p.slice(1)) await m.base.llamar('aviso_resultado', { id: a.id }, 'servidor');
    const inicio = Date.now();
    const vueltas: number[] = [];
    for (let minuto = 1; minuto <= 400; minuto++) {
      await m.hora(new Date(inicio + minuto * 60_000 + 5_000));
      if ((await tomar()).some((a) => a.id === p[0]!.id)) vueltas.push(minuto);
    }
    expect(vueltas).toEqual([2, 8, 26, 80]);
    await m.hora(null);
  }, 30_000);
});
