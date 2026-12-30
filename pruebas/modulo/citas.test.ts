import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Aviso, CitaNueva } from '../../app/aplicacion/puertos.ts';
import type { Agenda, CitaEditada, Panel } from '../../app/aplicacion/puertos-panel.ts';
import type { Ajustes } from '../../app/dominio/entrega.ts';
import type { Falla } from '../../app/dominio/falla.ts';
import { cartaDe } from '../../app/aplicacion/cartas.ts';
import { turnos } from '../../app/dominio/cita.ts';
import { citasDe, miCuentaDe } from '../../app/infraestructura/almacen-sql.server.ts';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { motivo, mundoLocal, type Mundo } from './preparar.ts';

// Los horarios son inventados y viven solo en las pruebas. El reloj arranca el lunes 21 de diciembre de 2026 a las 9.
const LUNES = '2026-12-21', JUEVES = '2026-12-24', SABADO = '2026-12-26', OTRO_LUNES = '2026-12-28';
const a = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`);
const AGENDA: Agenda = {
  minutos: 45, lugares: 1, antesHoras: 2, dias: 14,
  semana: [{ dia: 1, desde: '10:00', hasta: '13:00' }, { dia: 1, desde: '17:00', hasta: '20:00' }, { dia: 4, desde: '17:00', hasta: '20:00' }],
  especiales: [{ dia: JUEVES, desde: null, hasta: null }, { dia: SABADO, desde: '10:00', hasta: '13:00' }],
};

let m: Mundo, panel: Panel, citas: ReturnType<typeof citasDe>, telefono = 3_815_551_000;
beforeAll(async () => { m = await mundoLocal(); panel = panelDe(m.base, m.duena.id); citas = citasDe(m.base); });
afterAll(() => m.cerrar());
const poner = async (cambios: Partial<Agenda> = {}) => panel.guardarAgenda({ ...AGENDA, ...cambios, version: (await panel.agenda()).version });
beforeEach(async () => { await m.hora(a(LUNES, '09:00')); await m.conexion.consultar('delete from tienda.avisos'); await m.conexion.consultar('delete from tienda.citas'); await poner(); });
afterEach(() => m.hora(null));

const pedida = (dia: string, hora: string, cambios: Partial<CitaNueva> = {}): CitaNueva => ({ intento: randomUUID(), inicio: a(dia, hora).toISOString(), nombre: 'Carla Prueba', telefono: String(telefono++), mensaje: '', prenda: null, clienta: null, conexion: randomUUID(), ...cambios });
const cargada = (dia: string, hora: string, cambios: Partial<CitaEditada> = {}): CitaEditada => ({ intento: randomUUID(), id: null, version: null, inicio: a(dia, hora).toISOString(), nombre: 'Lucía Prueba', telefono: '', canal: 'whatsapp', notas: '', ...cambios });
const horas = async (dia: string) => ((await citas.libres()).dias.find((d) => d.dia === dia)?.horas ?? []).map((h) => new Date(Date.parse(h) - 3 * 3_600_000).toISOString().slice(11, 16));
const deCodigo = async (codigo: string) => (await panel.citas('proximas')).find((c) => c.codigo === codigo)!;

describe('R25 · los días y los horarios los carga el equipo', () => {
  it('sin horarios, la tienda no ofrece citas ni acepta una', async () => {
    const ofrece = async () => (await m.base.llamar<Ajustes>('ajustes_publicos')).citas;
    expect(await ofrece()).toBe(true);
    await poner({ semana: [], especiales: [{ dia: JUEVES, desde: null, hasta: null }] });
    expect([await ofrece(), (await citas.libres()).dias]).toEqual([false, []]);
    await poner({ minutos: null });
    expect([await ofrece(), await citas.libres()]).toEqual([false, { minutos: null, dias: [] }]);
    expect(await motivo(citas.pedir(pedida(OTRO_LUNES, '17:00')))).toBe('hora_tomada');
  });

  it('ofrece solo lo cargado: con anticipación, hasta los días elegidos y sin los días cerrados', async () => {
    const { minutos, dias } = await citas.libres();
    expect(minutos).toBe(45);
    // El jueves 24 está cerrado y el sábado 26 abre solo por esa vez. El 4 de enero es el último día.
    expect(dias.map((d) => d.dia)).toEqual([LUNES, SABADO, OTRO_LUNES, '2026-12-31', '2027-01-04']);
    // Son las 9: con dos horas de anticipación, hoy no entran la de las 10 ni la de las 10:45.
    expect(await horas(LUNES)).toEqual(['11:30', '12:15', '17:00', '17:45', '18:30', '19:15']);
    expect(await horas(SABADO)).toEqual(['10:00', '10:45', '11:30', '12:15']);
    expect(await horas(OTRO_LUNES)).toEqual(['10:00', '10:45', '11:30', '12:15', '17:00', '17:45', '18:30', '19:15']);
  });

  it('las horas que el panel le muestra al equipo mientras carga son las que después ofrece la tienda', async () => {
    for (const [desde, hasta, minutos] of [['10:00', '13:00', 45], ['09:15', '12:50', 50], ['17:00', '17:30', 30], ['08:00', '22:00', 25]] as const) {
      await poner({ minutos, semana: [{ dia: 1, desde, hasta }] });
      expect(await horas(OTRO_LUNES), `${desde} a ${hasta} de a ${minutos}`).toEqual(turnos(desde, hasta, minutos).map((h) => h.padStart(5, '0')));
    }
  });

  it('no guarda horarios encimados ni pisa lo que guardó otra persona', async () => {
    const vieja = await panel.agenda();
    expect(await motivo(poner({ semana: [{ dia: 1, desde: '10:00', hasta: '13:00' }, { dia: 1, desde: '12:00', hasta: '14:00' }] }))).toBe('horarios_encimados');
    expect(await motivo(poner({ semana: [{ dia: 1, desde: '10:00', hasta: '13:00' }, { dia: 1, desde: '10:00', hasta: '14:00' }] }))).toBe('horarios_encimados');
    expect(await motivo(poner({ especiales: [{ dia: SABADO, desde: null, hasta: null }, { dia: SABADO, desde: '10:00', hasta: '13:00' }] }))).toBe('horarios_encimados');
    expect(await motivo(poner({ semana: [{ dia: 1, desde: '13:00', hasta: '10:00' }] }))).toBe('datos_incompletos');
    expect((await panel.agenda()).semana).toEqual(vieja.semana);
    await m.hora(a(LUNES, '09:01')); await poner({ lugares: 2 });
    expect(await motivo(panel.guardarAgenda({ ...vieja, lugares: 3 }))).toBe('cambio_en_el_medio');
    expect((await panel.agenda()).lugares).toBe(2);
  });

  it('cambiar los horarios o lo que dura una cita no mueve las que ya están, ni deja encimar otra', async () => {
    const { codigo } = await citas.pedir(pedida(OTRO_LUNES, '17:45'));
    await poner({ minutos: 60 });
    // La que está va de 17:45 a 18:30: ni la de las 17 ni la de las 18 entran.
    expect((await horas(OTRO_LUNES)).slice(-2)).toEqual(['12:00', '19:00']);
    await poner({ semana: [] });
    expect(await citas.ver(codigo)).toMatchObject({ minutos: 45, cancelo: null });
  });
});

describe('R24 · la clienta elige y ese lugar queda tomado', () => {
  it('la hora que toma una no se le ofrece a otra; si la cancela, vuelve', async () => {
    const { codigo } = await citas.pedir(pedida(OTRO_LUNES, '17:00'));
    expect(await horas(OTRO_LUNES)).not.toContain('17:00');
    expect(await motivo(citas.pedir(pedida(OTRO_LUNES, '17:00')))).toBe('hora_tomada');
    await citas.cancelar(codigo); await citas.cancelar(codigo);
    expect(await citas.ver(codigo)).toMatchObject({ cancelo: 'clienta' });
    expect(await horas(OTRO_LUNES)).toContain('17:00');
    expect(await motivo(citas.pedir(pedida(OTRO_LUNES, '17:00')))).toBe('ok');
  });

  it('si la respuesta se pierde y se manda de nuevo, es la misma cita', async () => {
    const p = pedida(OTRO_LUNES, '10:00');
    const veces = [await citas.pedir(p), await citas.pedir(p), await citas.pedir({ ...p, inicio: a(OTRO_LUNES, '10:45').toISOString() })];
    expect(new Set(veces.map((v) => v.codigo)).size).toBe(1);
    expect(veces.map((v) => v.distinta)).toEqual([false, false, true]);
    expect(await panel.citas('proximas')).toHaveLength(1);
  });

  it.each([['fuera de hora', OTRO_LUNES, '14:00'], ['a una hora que no es la de empezar', OTRO_LUNES, '17:10'], ['que terminaría tarde', OTRO_LUNES, '19:30'], ['un día que no se atiende', '2026-12-29', '17:00'], ['un día cerrado', JUEVES, '17:00'],
    ['que ya pasó', LUNES, '08:00'], ['con menos anticipación', LUNES, '10:45'], ['más allá de los días que se ofrecen', '2027-01-11', '17:00']])('no se toma una cita %s', async (_, dia, hora) => {
    expect(await motivo(citas.pedir(pedida(dia, hora)))).toBe('hora_tomada');
  });

  it('con dos lugares entran dos a la vez, y no tres', async () => {
    await poner({ lugares: 2 });
    for (const espero of ['ok', 'ok', 'hora_tomada']) expect(await motivo(citas.pedir(pedida(OTRO_LUNES, '17:00')))).toBe(espero);
    expect((await panel.citas('proximas')).length).toBe(2);
  });

  it('hasta dos citas por venir con el mismo teléfono, lo escriban como lo escriban, y diez por día desde una conexión', async () => {
    const t = '3815557777';
    const dada = await citas.pedir(pedida(OTRO_LUNES, '10:00', { telefono: t }));
    await citas.pedir(pedida(OTRO_LUNES, '10:45', { telefono: `549${t}` }));
    expect(await motivo(citas.pedir(pedida(OTRO_LUNES, '11:30', { telefono: `0${t}` })))).toBe('demasiadas_citas');
    await citas.cancelar(dada.codigo);
    expect(await motivo(citas.pedir(pedida(OTRO_LUNES, '11:30', { telefono: t })))).toBe('ok');
    const conexion = randomUUID();
    for (let i = 0; i < 10; i++) await citas.cancelar((await citas.pedir(pedida(SABADO, '10:00', { conexion }))).codigo);
    expect(await motivo(citas.pedir(pedida(SABADO, '10:00', { conexion })))).toBe('demasiadas_desde_ahi');
    await m.hora(a('2026-12-22', '09:01'));
    expect(await motivo(citas.pedir(pedida(SABADO, '10:00', { conexion })))).toBe('ok');
  });

  it('una conexión no llena la agenda de a diez por día: cuentan todas las que tiene por venir', async () => {
    const conexion = randomUUID();
    const libres = async () => (await citas.libres()).dias.flatMap((d) => d.horas);
    const antes = (await libres()).length; expect(antes).toBeGreaterThan(12);
    let tomadas = 0;
    for (let dia = 21; dia < 25; dia++) {
      await m.hora(a(`2026-12-${dia}`, '09:01')); await m.base.llamar('liberar_vencidas', {}, 'servidor');
      for (const inicio of (await libres()).slice(-6)) if ((await motivo(citas.pedir({ ...pedida(LUNES, '10:00', { conexion }), inicio }))) === 'ok') tomadas++;
    }
    expect(tomadas).toBe(10);
    // Cuando pasan, o si se cancelan, dejan de contar.
    await m.conexion.consultar(`update tienda.citas set cancelada_en = now(), cancelo = 'equipo' where conexion = $1`, [conexion]);
    expect(await motivo(citas.pedir({ ...pedida(LUNES, '10:00', { conexion }), inicio: (await libres()).at(-1)! }))).toBe('ok');
  });

  it('dice qué prenda quiere probarse, y la cita no la reserva', async () => {
    const p = await m.prenda({ nombre: 'Blazer de prueba' });
    const { codigo } = await citas.pedir(pedida(OTRO_LUNES, '17:00', { prenda: p.slug, mensaje: 'Es para un casamiento.' }));
    expect((await citas.ver(codigo))!.prenda).toMatchObject({ id: p.id, talles: [{ libres: 1, reservada: false }] });
    expect(await deCodigo(codigo)).toMatchObject({ mensaje: 'Es para un casamiento.', canal: 'web', prenda: { nombre: 'Blazer de prueba' } });
    const { codigo: sinNada } = await citas.pedir(pedida(OTRO_LUNES, '17:45', { prenda: 'no-existe' }));
    expect((await citas.ver(sinNada))!.prenda).toBeNull();
  });

  it('el enlace no muestra el teléfono ni lo que anotó el equipo, y sin el código no se llega', async () => {
    const { codigo } = await citas.pedir(pedida(OTRO_LUNES, '17:00', { telefono: '3815559999', mensaje: 'Algo privado' }));
    const c = await deCodigo(codigo);
    await panel.guardarCita({ ...cargada(OTRO_LUNES, '17:00'), id: c.id, version: c.version, nombre: c.nombre, telefono: c.telefono, canal: null, notas: 'Nota del equipo' });
    expect(JSON.stringify(await citas.ver(codigo))).not.toMatch(/3815559999|privado|Nota del equipo|conexion|canal/);
    expect(await citas.ver(c.id)).toBeNull();
    expect(JSON.stringify(await citas.libres())).not.toMatch(/Carla|381/);
  });

  it('una cita que ya empezó no se cancela desde el enlace', async () => {
    const { codigo } = await citas.pedir(pedida(OTRO_LUNES, '17:00'));
    await m.hora(a(OTRO_LUNES, '17:00'));
    expect(await motivo(citas.cancelar(codigo))).toBe('ya_paso');
    expect(await motivo(citas.cancelar('no-existe'))).toBe('no_existe');
  });
});

describe('R26 · el equipo ve las citas en el panel', () => {
  it('carga una a cualquier hora; si ya hay alguien, avisa quién y se puede insistir', async () => {
    await citas.pedir(pedida(OTRO_LUNES, '17:00'));
    const c = cargada(OTRO_LUNES, '17:20');
    try { await panel.guardarCita(c); expect.unreachable(); } catch (e) { expect(e as Falla).toMatchObject({ motivo: 'hora_con_citas', detalle: [{ nombre: 'Carla Prueba' }] }); }
    const { id } = await panel.guardarCita({ ...c, igual: true });
    expect(await panel.guardarCita({ ...c, igual: true })).toEqual({ id });
    expect((await panel.citas('proximas')).map((x) => x.nombre)).toEqual(['Carla Prueba', 'Lucía Prueba']);
    expect(await motivo(panel.guardarCita(cargada('2026-12-29', '21:30')))).toBe('ok');
    expect(await motivo(panel.guardarCita(cargada(LUNES, '08:00')))).toBe('ya_paso');
  });

  it('la que carga el equipo también saca ese lugar de la tienda', async () => {
    await panel.guardarCita(cargada(OTRO_LUNES, '17:20'));
    // Va de 17:20 a 18:05: se pisa con la de las 17 y con la de las 17:45.
    expect((await horas(OTRO_LUNES)).slice(-2)).toEqual(['18:30', '19:15']);
  });

  it('al moverla se libera el lugar viejo y se toma el nuevo, y la clienta lo ve en su enlace', async () => {
    const { codigo } = await citas.pedir(pedida(OTRO_LUNES, '17:00'));
    const c = await deCodigo(codigo);
    // Para ella misma, su lugar cuenta como libre.
    expect((await panel.libres(c.id)).find((d) => d.dia === OTRO_LUNES)!.horas).toHaveLength(8);
    expect((await panel.libres()).find((d) => d.dia === OTRO_LUNES)!.horas).toHaveLength(7);
    await m.hora(a(LUNES, '09:05'));
    const mover = { ...cargada(OTRO_LUNES, '18:30'), id: c.id, version: c.version, nombre: c.nombre, telefono: c.telefono, canal: null };
    await panel.guardarCita(mover);
    expect((await horas(OTRO_LUNES)).slice(-3)).toEqual(['17:00', '17:45', '19:15']);
    expect((await citas.ver(codigo))!.inicio).toBe((await panel.cita(c.id))!.inicio);
    expect((await panel.cita(c.id))!).toMatchObject({ canal: 'web', historia: [{ que: 'cita pedida', quien: null }, { que: 'cita movida', quien: 'Equipo' }] });
    expect(await motivo(panel.guardarCita({ ...mover, intento: randomUUID() }))).toBe('cambio_en_el_medio');
  });

  it('al cancelarla, el lugar vuelve a la tienda una sola vez; una cancelada no se mueve ni se marca', async () => {
    const { id } = await panel.guardarCita(cargada(OTRO_LUNES, '17:00'));
    const c = (await panel.cita(id))!;
    await panel.anularCita(id); await panel.anularCita(id);
    expect(await horas(OTRO_LUNES)).toContain('17:00');
    expect((await panel.citas('canceladas')).map((x) => [x.id, x.cancelo])).toEqual([[id, 'equipo']]);
    expect((await panel.cita(id))!.historia.map((h) => h.que)).toEqual(['cita cargada', 'cita cancelada']);
    expect(await motivo(panel.guardarCita({ ...cargada(OTRO_LUNES, '18:30'), id, version: c.version }))).toBe('cita_cancelada');
    expect(await motivo(panel.marcarCita(id, true))).toBe('no_existe');
  });

  it('las de hoy están en "Hoy", y después pasan a "Pasadas" con lo que se anotó', async () => {
    const { id } = await panel.guardarCita(cargada(LUNES, '17:00', { telefono: '3815558888' }));
    await panel.guardarCita(cargada(OTRO_LUNES, '17:00'));
    expect(await panel.hoy()).toMatchObject({ citas: [{ id }], citasPorVenir: 1 });
    await panel.marcarCita(id, true);
    await m.hora(a('2026-12-22', '09:00'));
    expect((await panel.citas('pasadas')).map((c) => [c.id, c.vino])).toEqual([[id, true]]);
    expect(await panel.hoy()).toMatchObject({ citas: [], citasPorVenir: 1 });
  });

  it('si esa clienta ya compró, la cita lleva a su ficha, y la ficha muestra la cita', async () => {
    const { id: ficha } = await panel.guardarClienta({ id: null, nueva: null, version: null, nombre: 'Vera Prueba', telefono: '3815556666', instagram: '', mail: '', localidad: '', talles: '', notas: '', aceptaDatos: true });
    const { codigo } = await citas.pedir(pedida(OTRO_LUNES, '17:00', { nombre: 'Vera', telefono: '+54 9 3815 55-6666' }));
    expect((await deCodigo(codigo)).ficha).toBe(ficha);
    expect((await panel.clienta(ficha))!.citas.map((c) => c.codigo)).toEqual([codigo]);
    // Con una cita por delante, primero hay que resolverla.
    expect(await motivo(panel.borrarClienta(ficha))).toBe('cita_pendiente');
    await citas.cancelar(codigo); await panel.borrarClienta(ficha);
    expect(await m.conexion.consultar('select nombre, telefono from tienda.citas where codigo = $1', [codigo])).toEqual([{ nombre: 'Clienta', telefono: '' }]);
  });
});

describe('avisos y datos de las citas', () => {
  it('a FRODA le llega un mail cuando piden una y cuando la cancelan, sin los datos de la clienta', async () => {
    await m.conexion.consultar(`update tienda.ajustes set atencion_mail = 'equipo@prueba.test'`);
    const { codigo } = await citas.pedir(pedida(OTRO_LUNES, '17:00', { telefono: '3815554444' }));
    await citas.cancelar(codigo); await citas.cancelar(codigo);
    const avisos = await m.base.llamar<Aviso[]>('tomar_avisos', {}, 'servidor');
    expect(avisos.map((x) => [x.tipo, x.para]).sort()).toEqual([['cita', 'equipo@prueba.test'], ['cita_cancelada', 'equipo@prueba.test']]);
    const cartas = avisos.map((x) => cartaDe(x, { zonas: [] } as unknown as Ajustes, 'http://sitio', a(LUNES, '09:00').getTime()));
    expect(JSON.stringify(cartas)).toContain('el lunes 28 de diciembre a las 17:00');
    expect(JSON.stringify(cartas)).not.toMatch(/Carla|3815554444/);
    await m.conexion.consultar(`update tienda.ajustes set atencion_mail = ''`);
  });

  it('la conexión de una cita se borra cuando pasa; los datos, al mes', async () => {
    const { codigo } = await citas.pedir(pedida(OTRO_LUNES, '17:00', { mensaje: 'Algo' }));
    const ver = async () => (await m.conexion.consultar(`select nombre, telefono <> '' as telefono, mensaje, conexion is not null as conexion from tienda.citas where codigo = $1`, [codigo]))[0];
    await m.hora(a('2026-12-22', '09:01')); await m.base.llamar('liberar_vencidas', {}, 'servidor');
    expect(await ver()).toEqual({ nombre: 'Carla Prueba', telefono: true, mensaje: 'Algo', conexion: true });
    await m.hora(a(OTRO_LUNES, '17:01')); await m.base.llamar('liberar_vencidas', {}, 'servidor');
    expect(await ver()).toEqual({ nombre: 'Carla Prueba', telefono: true, mensaje: 'Algo', conexion: false });
    await m.hora(a('2027-01-27', '17:01')); await m.base.llamar('liberar_vencidas', {}, 'servidor');
    expect(await ver()).toEqual({ nombre: 'Clienta', telefono: false, mensaje: '', conexion: false });
  });

  it('en su cuenta ve las citas que pidió con ella y todavía no terminaron, y ninguna de otra', async () => {
    const [ana, bea] = [await m.persona(), await m.persona()];
    const suyas = async (quien: { id: string }) => (await miCuentaDe(m.base, quien.id).citas()).map((c) => c.codigo);
    const una = await citas.pedir(pedida(OTRO_LUNES, '17:00', { clienta: ana.id })), dos = await citas.pedir(pedida(SABADO, '10:00', { clienta: ana.id }));
    await citas.pedir(pedida(OTRO_LUNES, '17:45', { clienta: bea.id })); await citas.pedir(pedida(OTRO_LUNES, '18:30'));
    expect(await suyas(ana)).toEqual([dos.codigo, una.codigo]);
    await m.hora(a(SABADO, '10:44')); expect(await suyas(ana)).toHaveLength(2); // Todavía está en el showroom.
    await m.hora(a(SABADO, '10:46')); expect(await suyas(ana)).toEqual([una.codigo]);
    await citas.cancelar(una.codigo); expect(await suyas(ana)).toEqual([]);
  });

  it('quien borra su cuenta cancela la cita que tenía, y FRODA se entera', async () => {
    const ana = await m.persona();
    const { codigo } = await citas.pedir(pedida(OTRO_LUNES, '17:00', { clienta: ana.id }));
    await m.base.llamar('olvidarme', {}, ana);
    expect(await citas.ver(codigo)).toMatchObject({ nombre: 'Clienta', cancelo: 'clienta' });
    expect(await horas(OTRO_LUNES)).toContain('17:00');
    expect(await m.conexion.consultar(`select tipo from tienda.avisos where tipo like 'cita%' order by tipo`)).toEqual([{ tipo: 'cita' }, { tipo: 'cita_cancelada' }]);
  });
});
