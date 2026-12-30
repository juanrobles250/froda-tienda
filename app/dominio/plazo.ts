import { enPalabras } from './texto.ts';

// Argentina no cambia la hora: siempre UTC −3. Hacer la cuenta acá da lo mismo en el servidor y en cualquier teléfono.
const local = (iso: string | number): Date => new Date(new Date(iso).getTime() - 3 * 3_600_000);
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function hora(iso: string): string {
  const d = local(iso);
  return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
export function fecha(iso: string): string {
  const d = local(iso);
  return `${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
}
export const fechaYHora = (iso: string): string => `${fecha(iso)}, ${hora(iso)}`;

// Un día sin hora, como lo guarda la base: "2026-12-24". No pasa por `local`, que lo correría al día anterior.
export const hoy = (ahora: number): string => local(ahora).toISOString().slice(0, 10);
/** "041530": la hora, los minutos y los segundos, para el nombre de un archivo. */
export const enHoras = (ahora: number): string => local(ahora).toISOString().slice(11, 19).replaceAll(':', '');
/** "24 de diciembre". Con `hoy`, agrega el año si es otro. */
export const dia = (d: string, hoy = d): string => `${Number(d.slice(8, 10))} de ${MESES[Number(d.slice(5, 7)) - 1]}${d.slice(0, 4) === hoy.slice(0, 4) ? '' : ` de ${d.slice(0, 4)}`}`;
export const diaDeLaSemana = (d: string): string => DIAS[new Date(`${d}T00:00:00Z`).getUTCDay()]!;
export const diasEntre = (desde: string, hasta: string): number => Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);
export const sumarDias = (d: string, dias: number): string => new Date(Date.parse(d) + dias * 86_400_000).toISOString().slice(0, 10);
/** "Hoy", "Ayer", "Mañana" o "Sábado 19 de diciembre". */
export function cualDia(d: string, hoy: string): string {
  const cerca = ({ '-1': 'Mañana', 0: 'Hoy', 1: 'Ayer' } as Record<string, string>)[diasEntre(d, hoy)];
  if (cerca) return cerca;
  const semana = diaDeLaSemana(d);
  return `${semana.charAt(0).toUpperCase()}${semana.slice(1)} ${dia(d, hoy)}`;
}
/** "2026-12" → "diciembre de 2026" */
export const mes = (m: string): string => `${MESES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;
export const mesCorto = (m: string): string => MESES[Number(m.slice(5, 7)) - 1]!.slice(0, 3);
export function sumarMeses(m: string, cuantos: number): string {
  const n = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + cuantos;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
}

const diaCorrido = (d: Date) => Math.floor(d.getTime() / 86_400_000);

/** "las 18:40", "las 0:20 de mañana", "las 18:40 del jueves 24". Lo que termina justo a medianoche vale el día entero: "hoy", "el jueves 24". Va después de "hasta". */
export function hasta(iso: string, ahora: number): string {
  const [d, hoy] = [local(iso), local(ahora)];
  const dias = diaCorrido(d) - diaCorrido(hoy);
  if (d.getTime() % 86_400_000 === 0) {
    const ultimo = new Date(d.getTime() - 1);
    return dias <= 1 ? 'hoy' : dias === 2 ? 'mañana' : `el ${DIAS[ultimo.getUTCDay()]} ${ultimo.getUTCDate()}`;
  }
  const h = `${d.getUTCHours() === 1 ? 'la' : 'las'} ${hora(iso)}`;
  if (dias === 0) return h;
  if (dias === 1) return `${h} de mañana`;
  return `${h} del ${DIAS[d.getUTCDay()]} ${d.getUTCDate()}`;
}

/** 60 → "una hora"; 30 → "30 minutos"; 1440 → "24 horas"; 2880 → "dos días" */
export function duracion(minutos: number): string {
  if (minutos > 1440 && minutos % 1440 === 0) return `${enPalabras(minutos / 1440).replace(/^una$/, 'un')} días`;
  if (minutos % 60 !== 0) return `${minutos} minutos`;
  const horas = minutos / 60;
  return horas === 1 ? 'una hora' : `${horas > 10 ? horas : enPalabras(horas)} horas`;
}
