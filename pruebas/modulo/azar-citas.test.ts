// La agenda usada al azar por clientas y por el equipo, contra un modelo propio (R24 a R26): nunca más citas que lugares, ninguna cambia de hora sola,
// y lo que ofrece la tienda es exactamente lo que se puede pedir. Una tanda más larga: SEMILLAS=100-130 PASOS=300.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Agenda, Cita } from '../../app/aplicacion/puertos-panel.ts';
import { citasDe } from '../../app/infraestructura/almacen-sql.server.ts';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { azar, DIA, diaDe, HORA, masDias, MIN, pasos, semillas } from './azar.ts';
import { motivo, mundoLocal } from './preparar.ts';

interface M { id: string; codigo: string; inicio: number; minutos: number; activa: boolean }
const minutosDe = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));

async function correr(semilla: number, cuantos: number) {
  const m = await mundoLocal(), panel = panelDe(m.base, m.duena.id), web = citasDe(m.base), z = azar(semilla * 7919);
  let ahora = Date.parse('2027-05-03T15:00:00Z') + semilla * DIA, telefono = 3_814_000_000, g!: Agenda;
  const citas: M[] = [], diario: string[] = [], hoy = () => diaDe(ahora);
  await m.hora(new Date(ahora));

  const cambiarAgenda = async () => {
    const minutos = z.uno([30, 45, 60, 90]), franja = () => z.uno([['09:00', '13:00'], ['10:30', '12:00'], ['10:00', '20:00']] as const), tarde = z.si(0.4);
    g = {
      minutos, lugares: z.uno([1, 1, 2, 3]), antesHoras: z.uno([0, 2, 24]), dias: z.uno([7, 15]),
      semana: [1, 2, 3, 4, 5, 6].flatMap((dia) => { const [desde, hasta] = franja(); return [{ dia, desde, hasta }, ...(tarde && hasta !== '20:00' ? [{ dia, desde: '16:30', hasta: '21:00' }] : [])]; }),
      especiales: [...(z.si(0.4) ? [{ dia: masDias(hoy(), 2), desde: null, hasta: null }] : []), ...(z.si(0.4) ? [{ dia: masDias(hoy(), 3), desde: '15:00', hasta: '18:15' }] : [])],
    };
    await panel.guardarAgenda({ ...g, version: (await panel.agenda()).version });
  };
  const activas = () => citas.filter((c) => c.activa);
  const encima = (inicio: number, minutos: number, menos?: M) => activas().filter((c) => c !== menos && c.inicio < inicio + minutos * MIN && c.inicio + c.minutos * MIN > inicio).length;
  /** Las horas de un día según lo que cargó el equipo, estén libres o no. */
  const horasDe = (dia: string) => {
    const propios = g.especiales.filter((x) => x.dia === dia), deLaSemana = ((new Date(`${dia}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    return (propios.length ? propios : g.semana.filter((x) => x.dia === deLaSemana)).flatMap((x) => {
      if (!x.desde || !x.hasta) return [];
      const [desde, hasta] = [minutosDe(x.desde), minutosDe(x.hasta)];
      return Array.from({ length: Math.floor((hasta - desde) / g.minutos!) }, (_, i) => Date.parse(`${dia}T03:00:00Z`) + (desde + i * g.minutos!) * MIN);
    });
  };
  const seOfrece = (inicio: number) => diaDe(inicio) <= masDias(hoy(), g.dias) && inicio >= ahora + g.antesHoras * HORA && horasDe(diaDe(inicio)).includes(inicio) && encima(inicio, g.minutos!) < g.lugares;
  /** Una hora cualquiera de los próximos días: a veces de las cargadas, a veces no. */
  const candidata = () => { const dia = masDias(hoy(), z.entre(0, 5)), l = horasDe(dia); return l.length && z.si(0.8) ? z.uno(l) : Date.parse(`${dia}T03:00:00Z`) + z.entre(36, 84) * 15 * MIN; };

  await cambiarAgenda();
  for (let i = 0; i < cuantos; i++) {
    ahora += 1000; await m.hora(new Date(ahora));
    const que = z.uno(['pedir', 'pedir', 'pedir', 'cargar', 'mover', 'mover', 'anular', 'cancela', 'agenda', 'tiempo']);
    let dio = 'ok', espera = 'ok';
    if (que === 'pedir') {
      const inicio = candidata(); espera = seOfrece(inicio) ? 'ok' : 'hora_tomada';
      const datos = { intento: randomUUID(), inicio: new Date(inicio).toISOString(), nombre: 'Carla', telefono: String(telefono++), mensaje: '', prenda: null, conexion: randomUUID(), clienta: null };
      let codigo = '';
      dio = await motivo((async () => { ({ codigo } = await web.pedir(datos)); })());
      if (dio === 'ok') {
        if (z.si(0.3)) expect(await web.pedir(datos)).toEqual({ codigo, distinta: false }); // El mismo pedido, repetido.
        citas.push({ id: (await panel.citas('proximas')).find((c) => c.codigo === codigo)!.id, codigo, inicio, minutos: g.minutos!, activa: true });
      }
    } else if (que === 'cargar' || que === 'mover') {
      const c = que === 'mover' ? z.uno(activas().filter((x) => x.inicio > ahora)) : undefined; if (que === 'mover' && !c) continue;
      const inicio = candidata(), minutos = c?.minutos ?? g.minutos!, igual = z.si(0.2), vieja = !!c && z.si(0.1), version = c ? (vieja ? '2020-01-01T00:00:00Z' : (await panel.cita(c.id))!.version) : null;
      espera = vieja ? 'cambio_en_el_medio' : c?.inicio === inicio ? 'ok' : inicio + minutos * MIN <= ahora ? 'ya_paso' : encima(inicio, minutos, c) >= g.lugares && !igual ? 'hora_con_citas' : 'ok';
      const datos = { intento: randomUUID(), id: c?.id ?? null, version, inicio: new Date(inicio).toISOString(), nombre: 'Ana', telefono: '', canal: 'whatsapp' as const, notas: '', igual };
      let id = '';
      dio = await motivo((async () => { ({ id } = await panel.guardarCita(datos)); })());
      if (dio === 'ok') {
        if (z.si(0.3)) expect(await panel.guardarCita(datos)).toEqual({ id });
        if (c) c.inicio = inicio; else citas.push({ id, codigo: (await panel.cita(id))!.codigo, inicio, minutos, activa: true });
      }
    } else if (que === 'anular') {
      const c = z.uno(activas()); if (!c) continue;
      dio = await motivo(panel.anularCita(c.id)); c.activa = false;
    } else if (que === 'cancela') {
      const c = z.uno(citas); if (!c) continue;
      espera = c.activa && c.inicio <= ahora ? 'ya_paso' : 'ok';
      dio = await motivo(web.cancelar(c.codigo)); if (dio === 'ok') c.activa = false;
    } else if (que === 'agenda') await cambiarAgenda(); else { ahora += z.entre(1, 20 * 60) * MIN; await m.hora(new Date(ahora)); }

    diario.push(`${i}. ${new Date(ahora).toISOString()} ${que} → ${dio}`);
    const donde = `Semilla ${semilla}. Se esperaba "${espera}".\n${diario.slice(-12).join('\n')}`, ver = (l: [string, number, number][]) => l.sort((x, y) => x[0].localeCompare(y[0]));
    expect(dio, donde).toBe(espera);
    const deHoy = Date.parse(`${hoy()}T03:00:00Z`);
    expect(ver((await panel.citas('proximas')).map((c: Cita) => [c.id, Date.parse(c.inicio), c.minutos])), donde).toEqual(ver(activas().filter((c) => c.inicio >= deHoy).map((c) => [c.id, c.inicio, c.minutos])));
    if (i % 5 === 0) {
      const dias = Array.from({ length: g.dias + 3 }, (_, n) => masDias(hoy(), n)).map((dia) => ({ dia, horas: horasDe(dia).filter(seOfrece).sort((x, y) => x - y) })).filter((d) => d.horas.length);
      expect((await web.libres()).dias.map((d) => ({ dia: d.dia, horas: d.horas.map((h) => Date.parse(h)) })), donde).toEqual(dias);
    }
  }
  await m.cerrar();
  return citas.length;
}

describe('R24 a R26 · la agenda al azar contra un modelo propio', () => {
  for (const semilla of semillas([1, 2, 3])) it(`semilla ${semilla}: nunca más citas que lugares, y se ofrece justo lo que se puede pedir`, async () => { expect(await correr(semilla, pasos(150))).toBeGreaterThan(10); }, 300_000);
});
