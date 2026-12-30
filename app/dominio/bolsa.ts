/** La bolsa es una lista de talles, uno de cada uno: las piezas son casi únicas. No reserva nada. */
export type Bolsa = string[];

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const esId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);

export const leerBolsa = (v: unknown, maximo = 20): Bolsa => (Array.isArray(v) ? [...new Set(v.filter(esId))].slice(0, maximo) : []);

export function sumarALaBolsa(bolsa: Bolsa, talle: string, maximo: number): { bolsa: Bolsa; resultado: 'sumada' | 'ya_estaba' | 'llena' } {
  if (bolsa.includes(talle)) return { bolsa, resultado: 'ya_estaba' };
  if (bolsa.length >= maximo) return { bolsa, resultado: 'llena' };
  return { bolsa: [...bolsa, talle], resultado: 'sumada' };
}
export const quitarDeLaBolsa = (bolsa: Bolsa, talles: string[]): Bolsa => bolsa.filter((t) => !talles.includes(t));
