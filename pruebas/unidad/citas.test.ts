import { describe, expect, it } from 'vitest';
import { leerAgenda, leerCita, leerPedidoDeCita, type AgendaEscrita } from '../../app/aplicacion/leer-cita.ts';
import { AVISOS, aLas, calendario, cuando, diaDe, enMinutos, etiquetaDe, juntar, momento, queDia, separar, turnos } from '../../app/dominio/cita.ts';
import { cualDia } from '../../app/dominio/plazo.ts';

const AHORA = Date.parse('2026-12-24T10:00:00-03:00');
const HOY = '2026-12-24';
const a = (d: string, h: string) => momento(d, h)!;

describe('R24 · cómo se dice el día y la hora', () => {
  it.each([['2026-12-24', '17:00', 'hoy a las 17:00'], ['2026-12-25', '9:30', 'mañana a las 9:30'], ['2026-12-28', '13:00', 'el lunes 28 de diciembre a las 13:00'], ['2027-01-04', '01:00', 'el lunes 4 de enero de 2027 a la 1:00']])('%s %s → %s', (d, h, t) =>
    expect(cuando(a(d, h.padStart(5, '0')), AHORA)).toBe(t));
  it('una cita de las 22 es de ese día, aunque en hora universal ya sea el siguiente', () => {
    expect([a(HOY, '22:00'), diaDe(a(HOY, '22:00')), queDia(a(HOY, '22:00'), AHORA)]).toEqual(['2026-12-25T01:00:00.000Z', HOY, 'hoy']);
    expect(aLas(a(HOY, '13:00'))).toBe('a las 13:00');
  });
  it.each([['2026-02-30', '10:00'], ['24/12/2026', '10:00'], [HOY, '25:00'], [HOY, ''], ['', '']])('no entiende «%s» «%s»', (d, h) => expect(momento(d, h)).toBeNull());
  it('la etiqueta de un día', () => expect(['2026-12-26', '2027-01-04'].map(etiquetaDe)).toEqual([{ semana: 'sábado', numero: '26', mes: 'diciembre' }, { semana: 'lunes', numero: '4', mes: 'enero' }]));
  it('hoy, ayer, mañana o el día con su nombre', () => expect(['2026-12-23', HOY, '2026-12-25', '2026-12-28'].map((d) => cualDia(d, HOY))).toEqual(['Ayer', 'Hoy', 'Mañana', 'Lunes 28 de diciembre']));
});

describe('R26 · lo que se le escribe a la clienta', () => {
  it('los textos dicen el día, la hora y qué hacer si no puede', () => {
    expect(AVISOS.recordar('Carla Gómez', a(HOY, '17:00'), AHORA, 'Ñuñorco 201, depto 1D')).toBe('Hola, Carla. Te esperamos hoy a las 17:00 en el showroom, Ñuñorco 201, depto 1D. Si no podés venir, avisanos y buscamos otro horario.');
    expect(AVISOS.movida('Carla', a('2026-12-29', '17:00'), AHORA)).toBe('Hola, Carla. Pasamos tu cita para el martes 29 de diciembre a las 17:00. Si no te sirve, escribinos y buscamos otro horario.');
    expect(AVISOS.cancelada('Carla', a('2026-12-29', '17:00'), AHORA)).toBe('Hola, Carla. Tuvimos que cancelar tu cita del martes 29 de diciembre a las 17:00. Si querés, buscamos otro día.');
    expect(AVISOS.cancelada('Carla', a('2026-12-25', '17:00'), AHORA)).toContain('tu cita de mañana a las 17:00');
    expect(AVISOS.cancelaste('Carla', a('2026-12-29', '17:00'), AHORA)).toBe('Hola, Carla. Vimos que cancelaste la cita del martes 29 de diciembre a las 17:00. Si querés, buscamos otro día.');
  });
  it('ninguno lleva emojis, exclamaciones ni puntos suspensivos', () => {
    for (const t of [AVISOS.recordar('Carla', a(HOY, '17:00'), AHORA, ''), AVISOS.movida('Carla', a(HOY, '17:00'), AHORA), AVISOS.cancelada('Carla', a(HOY, '17:00'), AHORA), AVISOS.cancelaste('Carla', a(HOY, '17:00'), AHORA)]) expect(t).not.toMatch(/\p{Extended_Pictographic}|!|\.\.\.|…/u);
  });
  it('el calendario lleva la hora exacta, y ningún renglón pasa de 75 bytes', () => {
    const t = calendario({ codigo: 'a'.repeat(32), inicio: a('2026-12-28', '17:00'), minutos: 45 }, 'Ñuñorco 201, depto 1D', `https://tienda.test/cita/${'a'.repeat(32)}`, AHORA);
    const renglones = t.split('\r\n');
    expect(renglones).toEqual(expect.arrayContaining(['BEGIN:VCALENDAR', 'DTSTART:20261228T200000Z', 'DTEND:20261228T204500Z', 'SUMMARY:Una cita con FRODA', 'LOCATION:Ñuñorco 201\\, depto 1D', 'END:VCALENDAR']));
    for (const r of renglones) expect(new TextEncoder().encode(r).length).toBeLessThanOrEqual(75);
    expect(t.replace(/\r\n /g, '')).toContain(`Para verla o cancelarla: https://tienda.test/cita/${'a'.repeat(32)}`);
  });
});

const de = (x: Record<string, string>) => (k: string) => x[k] ?? '';
describe('R24 y R26 · lo que se escribe al pedir una cita', () => {
  const BIEN = { intento: 'i', inicio: a('2026-12-28', '17:00'), nombre: '  Carla   Gómez ', telefono: '3865 68-7508', mensaje: ' Hola ', prenda: 'blazer' };
  it('lo acomoda', () => expect(leerPedidoDeCita(de(BIEN))).toEqual({ cita: { ...BIEN, nombre: 'Carla Gómez', telefono: '3865687508', mensaje: 'Hola' } }));
  it.each([['inicio', 'cualquiera'], ['inicio', ''], ['nombre', 'C'], ['telefono', '12345'], ['telefono', '']])('marca %s = «%s»', (k, v) => expect(leerPedidoDeCita(de({ ...BIEN, [k]: v }))).toEqual({ errores: { [k]: expect.any(String) } }));
  it('el equipo puede poner otra fecha y hora a mano, y dejar el teléfono vacío', () => {
    const r = leerCita(de({ intento: 'i', inicio: 'otro', fecha: '2026-12-29', hora: '20:15', nombre: 'Lucía', canal: 'whatsapp' }), null);
    expect(r).toMatchObject({ cita: { id: null, version: null, inicio: a('2026-12-29', '20:15'), telefono: '', canal: 'whatsapp', igual: false } });
    expect(leerCita(de({ inicio: 'otro', fecha: '', hora: '', nombre: 'Lucía' }), null)).toEqual({ errores: { fecha: 'Poné el día y la hora.' } });
    expect(leerCita(de({ nombre: '' }), null)).toEqual({ errores: { inicio: expect.any(String), nombre: expect.any(String) } });
  });
});

describe('R25 · los horarios', () => {
  it.each([['17:00', '20:00', 45, ['17:00', '17:45', '18:30', '19:15']], ['09:00', '10:30', 60, ['9:00']], ['10:00', '10:30', 45, []], ['20:00', '17:00', 45, []], ['', '20:00', 45, []], ['17:00', '20:00', 0, []]])('de %s a %s, de a %i minutos', (d, h, n, son) => expect(turnos(d, h, n)).toEqual(son));
  it('una hora mal escrita no es una hora', () => expect(['24:00', '9:00', '10:60', ''].map((h) => Number.isNaN(enMinutos(h)))).toEqual([true, true, true, true]));
  const h = (llave: string, dias: string[], desde: string, hasta: string) => ({ llave, dias, desde, hasta });
  const escrita = (c: Partial<AgendaEscrita> = {}): AgendaEscrita => ({ version: 'v', minutos: '45', lugares: '1', antesHoras: '2', dias: '30', horarios: [h('a', ['1', '2'], '17:00', '20:00')], especiales: [], ...c });
  const errores = (c: Partial<AgendaEscrita>) => { const r = leerAgenda(escrita(c), HOY); return 'errores' in r ? r.errores : {}; };

  it('un horario en varios días se guarda por día, y vuelve a juntarse para mostrarlo', () => {
    const r = leerAgenda(escrita({ horarios: [h('a', ['5', '1', '1'], '17:00', '20:00'), h('b', ['1'], '10:00', '13:00')] }), HOY);
    const { semana } = (r as { agenda: { semana: Parameters<typeof juntar>[0] } }).agenda;
    expect(semana).toEqual([{ dia: 1, desde: '17:00', hasta: '20:00' }, { dia: 5, desde: '17:00', hasta: '20:00' }, { dia: 1, desde: '10:00', hasta: '13:00' }]);
    expect(juntar(semana)).toEqual([{ dias: [1, 5], desde: '17:00', hasta: '20:00' }, { dias: [1], desde: '10:00', hasta: '13:00' }]);
    expect(separar(juntar(semana))).toEqual(semana);
  });
  it('avisa en la tarjeta que tiene el problema', () => {
    expect(errores({ horarios: [h('a', [], '17:00', '20:00')] })).toEqual({ 'horario-a': 'Elegí al menos un día.' });
    expect(errores({ horarios: [h('a', ['1'], '', '20:00')] })).toHaveProperty('horario-a');
    expect(errores({ horarios: [h('a', ['1'], '20:00', '17:00')] })).toEqual({ 'horario-a': 'Tiene que terminar después de empezar.' });
    expect(errores({ horarios: [h('a', ['1'], '17:00', '17:30')] })).toEqual({ 'horario-a': 'En ese rato no entra una cita de 45 minutos.' });
    expect(errores({ horarios: [h('a', ['1', '3'], '17:00', '20:00'), h('b', ['3', '4'], '19:00', '21:00')] })).toEqual({ 'horario-b': 'Se encima con otro horario del miércoles.' });
    expect(errores({ horarios: [h('a', ['1'], '10:00', '13:00'), h('b', ['1'], '13:00', '15:00')] })).toEqual({});
  });
  it('los días especiales: con otro horario o cerrados, y nunca dos veces', () => {
    const e = (llave: string, dia: string, cerrado: boolean, desde = '', hasta = '') => ({ llave, dia, cerrado, desde, hasta });
    expect(leerAgenda(escrita({ especiales: [e('x', '2026-12-31', true, '10:00', '13:00'), e('y', '2027-01-02', false, '10:00', '13:00')] }), HOY)).toMatchObject({ agenda: { especiales: [{ dia: '2026-12-31', desde: null, hasta: null }, { dia: '2027-01-02', desde: '10:00', hasta: '13:00' }] } });
    expect(errores({ especiales: [e('x', '2026-12-23', true)] })).toEqual({ 'especial-x': 'Ese día ya pasó.' });
    expect(errores({ especiales: [e('x', '', true)] })).toEqual({ 'especial-x': 'Elegí el día.' });
    expect(errores({ especiales: [e('x', HOY, true), e('y', HOY, false, '10:00', '13:00')] })).toEqual({ 'especial-y': 'Ese día ya está cargado más arriba.' });
    expect(errores({ especiales: [e('x', HOY, false, '17:00', '20:00'), e('y', HOY, false, '10:00', '13:00')] })).toEqual({});
  });
  it('sin decir cuánto dura no se guardan horarios; sin horarios, queda todo vacío', () => {
    expect(errores({ minutos: '' })).toEqual({ minutos: 'Elegí cuánto dura cada cita.' });
    expect(leerAgenda(escrita({ minutos: '', horarios: [] }), HOY)).toMatchObject({ agenda: { minutos: null, semana: [], especiales: [] } });
    expect(Object.keys(errores({ minutos: '5', lugares: '0', antesHoras: '200', dias: 'x' })).sort()).toEqual(['antesHoras', 'dias', 'lugares', 'minutos']);
  });
});
