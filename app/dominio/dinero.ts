/** Dinero siempre en centavos enteros. `null` es "todavía sin definir": no es cero. */
export type Monto = number | null;

export const sumar = (montos: Monto[]): Monto =>
  montos.reduce<Monto>((total, m) => (total === null || m === null ? null : total + m), 0);

/** 4500000 → "$ 45.000". Los centavos aparecen solo si hay. El espacio no deja partir el precio en dos renglones. */
export function mostrarPrecio(monto: Monto, vacio = '[PRECIO]'): string {
  if (monto === null) return vacio;
  const pesos = Math.trunc(monto / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const centavos = Math.abs(monto % 100);
  return `$\u00A0${pesos}${centavos ? `,${String(centavos).padStart(2, '0')}` : ''}`;
}

/** Con el signo adelante cuando es menos que cero: "− $ 1.200". Para resultados y saldos. */
export const mostrarPlata = (monto: number): string => (monto < 0 ? `−\u00A0${mostrarPrecio(-monto)}` : mostrarPrecio(monto));

/** Para las marcas de un gráfico: "$ 350 mil", "$ 1,2 M". */
export function montoCorto(monto: number): string {
  const pesos = monto / 100;
  const corto = (n: number) => (Math.round(n * 10) / 10).toString().replace('.', ',');
  return `$\u00A0${pesos >= 1_000_000 ? `${corto(pesos / 1_000_000)}\u00A0M` : pesos >= 1000 ? `${corto(pesos / 1000)}\u00A0mil` : corto(pesos)}`;
}

/** 4500000 → "45.000", para dejarlo escrito en un campo. */
export const escribirPrecio = (monto: number): string => mostrarPrecio(monto).slice(2);

/** El precio que sale de un costo: se multiplica y, si se pide, sube hasta el número redondo que sigue. */
export function precioDesdeCosto(costo: number, por: number, redondeo = 0): number {
  const precio = Math.round(costo * por);
  return redondeo ? Math.ceil(precio / redondeo) * redondeo : precio;
}
/** "2", "2,2" o "2.25". Entre 1 y 20: menos que eso es vender a pérdida, y más es un error al escribir. */
export function leerMultiplicador(texto: string): number | undefined {
  const t = texto.trim().replace(',', '.');
  const n = /^\d{1,2}(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
  return n >= 1 && n <= 20 ? n : undefined;
}

/** Lee lo que escribe una persona: "45000", "45.000", "$ 45.000,50". Vacío es `null`; si no se entiende, `undefined`. */
export function leerPrecio(texto: string): Monto | undefined {
  const t = texto.replace(/[$\s\u00A0]/g, '');
  if (t === '') return null;
  const partes = /^(\d{1,3}(?:\.\d{3})+|\d{1,9})(?:,(\d{1,2}))?$/.exec(t);
  if (!partes) return undefined;
  return Number(partes[1]!.replaceAll('.', '')) * 100 + Number((partes[2] ?? '').padEnd(2, '0'));
}
