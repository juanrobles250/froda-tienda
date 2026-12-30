// Lo que se escribe al pedir una cita, al cargarla desde el panel y al poner los horarios, controlado antes de guardarlo.
import { enMinutos, SEMANA, momento, separar, type Especial, type Horario } from '../dominio/cita.ts';
import { soloNumeros } from '../dominio/contacto.ts';
import { CANALES } from '../dominio/venta.ts';
import { telefonoValido } from './leer-venta.ts';
import type { Agenda, CitaEditada } from './puertos-panel.ts';

type Errores = Record<string, string>;
type Texto = (k: string) => string;
const limpio = (t: string, largo: number) => t.trim().replace(/\s+/g, ' ').slice(0, largo);
const instante = (t: string): string | null => (/^\d{4}-\d{2}-\d{2}T/.test(t) && !Number.isNaN(Date.parse(t)) ? new Date(t).toISOString() : null);

export interface CitaPedida { intento: string; inicio: string; nombre: string; telefono: string; mensaje: string; prenda: string | null }
export function leerPedidoDeCita(t: Texto): { cita: CitaPedida } | { errores: Errores } {
  const e: Errores = {};
  const [inicio, nombre, numeros] = [instante(t('inicio')), limpio(t('nombre'), 80), soloNumeros(t('telefono'))];
  if (!inicio) e.inicio = 'Elegí una hora.';
  if (nombre.length < 2) e.nombre = 'Escribí tu nombre.';
  if (numeros.length < 8 || numeros.length > 15) e.telefono = 'Escribilo con la característica, solo números.';
  if (Object.keys(e).length) return { errores: e };
  return { cita: { intento: t('intento').slice(0, 36), inicio: inicio!, nombre, telefono: numeros, mensaje: t('mensaje').trim().slice(0, 300), prenda: t('prenda').slice(0, 80) || null } };
}

/** `inicio` es uno de los horarios libres; `otro`, un día y una hora escritos a mano. */
export function leerCita(t: Texto, id: string | null): { cita: CitaEditada } | { errores: Errores } {
  const e: Errores = {};
  const aMano = t('inicio') === 'otro';
  const [inicio, nombre, telefono] = [aMano ? momento(t('fecha'), t('hora')) : instante(t('inicio')), limpio(t('nombre'), 80), t('telefono')];
  if (!inicio) e[aMano ? 'fecha' : 'inicio'] = aMano ? 'Poné el día y la hora.' : 'Elegí el día y la hora.';
  if (!nombre) e.nombre = 'Escribí su nombre.';
  if (!telefonoValido(telefono)) e.telefono = 'Escribilo con la característica, solo números.';
  if (Object.keys(e).length) return { errores: e };
  return { cita: {
    intento: t('intento').slice(0, 36), id, version: id ? t('version') : null, inicio: inicio!, nombre, telefono: soloNumeros(telefono), canal: CANALES.find((c) => c === t('canal')) ?? null, notas: t('notas').trim().slice(0, 1000), igual: t('igual') === 'si',
  } };
}

/** Cada tarjeta de horario trae su llave: los errores vuelven a la tarjeta que los tiene. */
export interface AgendaEscrita {
  version: string; minutos: string; lugares: string; antesHoras: string; dias: string;
  horarios: { llave: string; dias: string[]; desde: string; hasta: string }[]; especiales: { llave: string; dia: string; cerrado: boolean; desde: string; hasta: string }[];
}
const entero = (t: string, menos: number, mas: number): number | null => { const n = /^\d{1,3}$/.test(t.trim()) ? Number(t) : NaN; return n >= menos && n <= mas ? n : null; };
const seEnciman = (a: { desde: string; hasta: string }, b: { desde: string; hasta: string }) => a.desde < b.hasta && b.desde < a.hasta;

export function leerAgenda(f: AgendaEscrita, hoy: string): { agenda: Agenda & { version: string } } | { errores: Errores } {
  const e: Errores = {};
  const [minutos, lugares, antesHoras, dias] = [entero(f.minutos, 10, 240), entero(f.lugares, 1, 10), entero(f.antesHoras, 0, 168), entero(f.dias, 1, 120)];
  if (lugares === null) e.lugares = 'Entre 1 y 10.';
  if (antesHoras === null) e.antesHoras = 'Entre 0 y 168 horas.';
  if (dias === null) e.dias = 'Entre 1 y 120 días.';
  const horas = (desde: string, hasta: string): string | undefined => {
    const [d, h] = [enMinutos(desde), enMinutos(hasta)];
    if (Number.isNaN(d) || Number.isNaN(h)) return 'Completá desde qué hora y hasta qué hora.';
    if (h <= d) return 'Tiene que terminar después de empezar.';
    return minutos && h - d < minutos ? `En ese rato no entra una cita de ${minutos} minutos.` : undefined;
  };
  const horarios: Horario[] = [];
  for (const { llave, dias: cuales, desde, hasta } of f.horarios) {
    const h = { dias: [...new Set(cuales.map(Number))].filter((d) => d >= 1 && d <= 7).sort(), desde, hasta };
    const encimado = h.dias.find((d) => horarios.some((o) => o.dias.includes(d) && seEnciman(o, h)));
    const mal = h.dias.length ? horas(desde, hasta) ?? (encimado && `Se encima con otro horario del ${SEMANA[encimado - 1]!.toLowerCase()}.`) : 'Elegí al menos un día.';
    if (mal) e[`horario-${llave}`] = mal;
    horarios.push(h);
  }
  const especiales: Especial[] = [];
  for (const { llave, dia, cerrado, desde, hasta } of f.especiales) {
    const x: Especial = { dia, desde: cerrado ? null : desde, hasta: cerrado ? null : hasta };
    const otro = especiales.some((o) => o.dia === dia && (o.desde === null || x.desde === null || seEnciman(o as { desde: string; hasta: string }, x as { desde: string; hasta: string })));
    const mal = !momento(dia, '00:00') ? 'Elegí el día.' : dia < hoy ? 'Ese día ya pasó.' : (cerrado ? undefined : horas(desde, hasta)) ?? (otro ? 'Ese día ya está cargado más arriba.' : undefined);
    if (mal) e[`especial-${llave}`] = mal;
    especiales.push(x);
  }
  if (minutos === null && (f.minutos.trim() || horarios.length || especiales.some((x) => x.desde))) e.minutos = 'Elegí cuánto dura cada cita.';
  if (Object.keys(e).length) return { errores: e };
  return { agenda: { version: f.version, minutos, lugares: lugares!, antesHoras: antesHoras!, dias: dias!, semana: separar(horarios), especiales } };
}
