/** "Vestido de satén con encaje" → "vestido-de-saten-con-encaje" */
export function slugDe(nombre: string): string {
  const s = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  return s || 'prenda';
}

export const nombreDePila = (nombre: string): string => nombre.trim().split(/\s+/)[0] ?? '';
/** "Hola, Carla." Si lo escrito no parece un nombre, saluda sin él: en un mail, "malo.test" se vuelve un enlace. */
export const saludo = (nombre: string): string => {
  const n = nombreDePila(nombre);
  return /^[\p{L}\p{M}'’-]{2,30}$/u.test(n) ? `Hola, ${n}.` : 'Hola, ¿cómo estás?';
};

const NUMEROS = ['cero', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'];
/** En femenino, porque siempre cuenta prendas o unidades. */
export const enPalabras = (n: number): string => NUMEROS[n] ?? String(n);

/** ["S", "M", "L"] → "S, M y L" */
export function enLista(cosas: string[]): string {
  if (cosas.length < 2) return cosas[0] ?? '';
  const ultima = cosas.at(-1)!;
  return `${cosas.slice(0, -1).join(', ')} ${/^h?i(?!e)/i.test(ultima) ? 'e' : 'y'} ${ultima}`;
}

/** Evita que un título termine con una palabra sola en el último renglón. */
export const sinViuda = (texto: string): string => {
  const palabras = texto.trim().split(/\s+/);
  if (palabras.length < 3) return palabras.join(' ');
  const [penultima, ultima] = palabras.slice(-2) as [string, string];
  const juntas = penultima.length + ultima.length <= 14 ? `${penultima}\u00A0${ultima}` : `${penultima} ${ultima}`;
  return [...palabras.slice(0, -2), juntas].join(' ');
};
