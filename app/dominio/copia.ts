import { enHoras, hoy } from './plazo.ts';

/** Todo lo que hay en la tienda en un momento, menos las contraseñas. Lo arma `tienda.copia` y lo lee publicar/restaurar.ts. */
export interface Copia { hecha: string; version: { nombre: string; huella: string }[]; tablas: Record<string, Record<string, unknown>[]> & { ajustes?: { ultima_copia: string | null }[] }; numeros: Record<string, number>; personas: object[] }

/** Lleva la hora de acá: si la tarea corre dos veces el mismo día son dos copias, y la segunda, que dura menos, no pisa a la primera del mes. */
export const nombreDeCopia = (momento: number): string => `copias/froda-${hoy(momento)}-${enHoras(momento)}.json.gz`;
/** Se guarda una por día durante cinco semanas, y la primera de cada mes durante trece meses. */
export const diasQueSeGuarda = (momento: number, anterior: string | null): number => (anterior && hoy(Date.parse(anterior)).slice(0, 7) === hoy(momento).slice(0, 7) ? 35 : 400);
/** Con la copia de todas las noches, tres días sin ninguna es que algo dejó de andar, o que nunca anduvo. `desde`: cuándo se armó la base. */
export const copiaAtrasada = (ultima: string | null, desde: string, ahora: number): boolean => ahora - Date.parse(ultima ?? desde) > 3 * 86_400_000;
