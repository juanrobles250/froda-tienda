// Números al azar que se pueden repetir: la misma semilla da siempre la misma corrida.
export const MIN = 60_000, HORA = 60 * MIN, DIA = 24 * HORA;
/** El día en Argentina (UTC−3) y sus cuentas, hechas acá y no con las de la tienda: son la otra opinión. */
export const diaDe = (ms: number) => new Date(ms - 3 * HORA).toISOString().slice(0, 10);
export const masDias = (dia: string, n: number) => new Date(Date.parse(dia) + n * DIA).toISOString().slice(0, 10);
export const finDelDia = (dia: string) => Date.parse(`${masDias(dia, 1)}T03:00:00Z`);
export const suma = (l: number[]) => l.reduce((a, b) => a + b, 0);

export function azar(semilla: number) {
  let s = semilla >>> 0;
  const r = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const uno = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
  return {
    si: (p: number) => r() < p, uno,
    entre: (a: number, b: number) => a + Math.floor(r() * (b - a + 1)),
    varios: <T>(l: T[], n: number): T[] => { const c = [...l], o: T[] = []; while (o.length < n && c.length) o.push(c.splice(Math.floor(r() * c.length), 1)[0]!); return o; },
  };
}

/** Las semillas de siempre, o las que se pidan: SEMILLAS=100-130. */
export const semillas = (deSiempre: number[]) => {
  const [desde, hasta] = (process.env.SEMILLAS ?? '').split('-').map(Number);
  return desde && hasta ? Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i) : deSiempre;
};
export const pasos = (deSiempre: number) => Number(process.env.PASOS) || deSiempre;
