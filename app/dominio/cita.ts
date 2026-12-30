// Las citas en el showroom: cuándo hay lugar, cómo se dice una fecha y los textos para la clienta.
import { dia, diaDeLaSemana, diasEntre, hora, hoy, mes } from './plazo.ts';
import { saludo } from './texto.ts';

/** El horario de un día de la semana. El 1 es lunes y el 7, domingo. */
export interface Franja { dia: number; desde: string; hasta: string }
/** Un día con horario propio, en lugar del de la semana. Sin horas, ese día no hay citas. */
export interface Especial { dia: string; desde: string | null; hasta: string | null }
/** Lo que queda libre un día. */
export interface DiaLibre { dia: string; horas: string[] }
/** El mismo horario en varios días: así lo carga el equipo. */
export interface Horario { dias: number[]; desde: string; hasta: string }

export const SEMANA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] as const;

export function juntar(semana: Franja[]): Horario[] {
  const grupos = new Map<string, Horario>();
  for (const { dia: d, desde, hasta } of semana) {
    const g = grupos.get(`${desde}${hasta}`) ?? { dias: [], desde, hasta };
    g.dias.push(d);
    grupos.set(`${desde}${hasta}`, g);
  }
  return [...grupos.values()];
}
export const separar = (horarios: Horario[]): Franja[] => horarios.flatMap(({ dias, desde, hasta }) => dias.map((d) => ({ dia: d, desde, hasta })));

/** "17:30" en minutos desde las cero. Si no es una hora, `NaN`. */
export const enMinutos = (h: string): number => (/^([01]\d|2[0-3]):[0-5]\d$/.test(h) ? Number(h.slice(0, 2)) * 60 + Number(h.slice(3)) : NaN);
/** A qué hora empieza cada cita dentro de un horario, como se lee en la tienda: "9:00". Si le falta algo, ninguna. */
export function turnos(desde: string, hasta: string, minutos: number): string[] {
  const [d, h] = [enMinutos(desde), enMinutos(hasta)];
  const entran = minutos > 0 && h > d ? Math.floor((h - d) / minutos) : 0;
  return Array.from({ length: entran }, (_, i) => d + i * minutos).map((m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`);
}

/** "2026-12-28" y "17:00", como se escriben en un formulario, en Argentina. Si no se entiende, `null`. */
export function momento(d: string, h: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}$/.test(h)) return null;
  const t = Date.parse(`${d}T${h}:00-03:00`);
  return Number.isNaN(t) || hoy(t) !== d ? null : new Date(t).toISOString();
}
export const diaDe = (iso: string): string => hoy(Date.parse(iso));

/** "hoy", "mañana" o "el lunes 28 de diciembre". */
export function queDia(iso: string, ahora: number): string {
  const [d, h] = [diaDe(iso), hoy(ahora)];
  const faltan = diasEntre(h, d);
  return faltan === 0 ? 'hoy' : faltan === 1 ? 'mañana' : `el ${diaDeLaSemana(d)} ${dia(d, h)}`;
}
/** "a las 17:00", "a la 1:00". */
export const aLas = (iso: string): string => `${/^1:/.test(hora(iso)) ? 'a la' : 'a las'} ${hora(iso)}`;
/** "el lunes 28 de diciembre a las 17:00" */
export const cuando = (iso: string, ahora: number): string => `${queDia(iso, ahora)} ${aLas(iso)}`;
/** Lo que dice la etiqueta de un día. */
export const etiquetaDe = (d: string) => ({ semana: diaDeLaSemana(d), numero: String(Number(d.slice(8, 10))), mes: mes(d).split(' ')[0]! });
export const termina = (iso: string, minutos: number): number => Date.parse(iso) + minutos * 60_000;

const deCuando = (iso: string, ahora: number): string => `de ${cuando(iso, ahora)}`.replace(/^de el /, 'del ');
/** Lo que FRODA le escribe a la clienta por WhatsApp. Se abre ya escrito y lo manda una persona. */
export const AVISOS = {
  recordar: (nombre: string, inicio: string, ahora: number, direccion: string) => `${saludo(nombre)} Te esperamos ${cuando(inicio, ahora)} en el showroom${direccion ? `, ${direccion}` : ''}. Si no podés venir, avisanos y buscamos otro horario.`,
  movida: (nombre: string, inicio: string, ahora: number) => `${saludo(nombre)} Pasamos tu cita para ${cuando(inicio, ahora)}. Si no te sirve, escribinos y buscamos otro horario.`,
  cancelada: (nombre: string, inicio: string, ahora: number) => `${saludo(nombre)} Tuvimos que cancelar tu cita ${deCuando(inicio, ahora)}. Si querés, buscamos otro día.`,
  cancelaste: (nombre: string, inicio: string, ahora: number) => `${saludo(nombre)} Vimos que cancelaste la cita ${deCuando(inicio, ahora)}. Si querés, buscamos otro día.`,
};

const enCalendario = (t: number): string => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '');
const escapar = (t: string): string => t.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
/** Los renglones de un calendario no pasan de 75 bytes: lo que sigue va abajo, con un espacio adelante. */
function plegar(renglon: string): string {
  const letras = new TextEncoder();
  const partes = [''];
  for (const l of renglon) {
    if (letras.encode(partes.at(-1)! + l).length > 73) partes.push('');
    partes[partes.length - 1] += l;
  }
  return partes.join('\r\n ');
}
/** La cita para sumar al calendario del teléfono. */
export function calendario(c: { codigo: string; inicio: string; minutos: number }, direccion: string, enlace: string, ahora: number): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FRODA//Citas//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', `UID:${c.codigo}@froda`, `DTSTAMP:${enCalendario(ahora)}`,
    `DTSTART:${enCalendario(Date.parse(c.inicio))}`, `DTEND:${enCalendario(termina(c.inicio, c.minutos))}`, 'SUMMARY:Una cita con FRODA', ...(direccion ? [`LOCATION:${escapar(direccion)}`] : []),
    `DESCRIPTION:${escapar(`Para verla o cancelarla: ${enlace}`)}`, `URL:${enlace}`, 'END:VEVENT', 'END:VCALENDAR', ''].map(plegar).join('\r\n');
}
