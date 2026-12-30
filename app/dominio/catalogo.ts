import { compararTalles, disponibilidad, resumir, sinVender, type Prenda, type PrendaCorta } from './prenda.ts';

export interface Filtros { tipo: string[]; talle: string[]; color: string[]; disponibles: boolean }
export interface Opciones { tipo: string[]; talle: string[]; color: string[] }
export const SIN_FILTROS: Filtros = { tipo: [], talle: [], color: [], disponibles: false };

const unicos = (cosas: string[]) => [...new Set(cosas)];

export function leerFiltros(p: URLSearchParams): Filtros {
  const lista = (k: string) => unicos(p.getAll(k).map((v) => v.trim()).filter((v) => v && v.length <= 40)).slice(0, 20);
  return { tipo: lista('tipo'), talle: lista('talle'), color: lista('color'), disponibles: p.get('disponibles') === 'si' };
}

/** De a cuántas prendas se ve la selección: cuatro vueltas del ritmo del celular y siete filas de la computadora, así una tanda no deja huecos ni mueve lo de arriba. */
export const TANDA = 28;
export function leerHasta(p: URLSearchParams): number {
  const n = Math.ceil(Number(p.get('hasta')) / TANDA) * TANDA;
  return n > TANDA ? Math.min(n, TANDA * 40) : TANDA;
}

export function escribirFiltros(f: Filtros, hasta = TANDA): string {
  const p = new URLSearchParams();
  for (const k of ['tipo', 'talle', 'color'] as const) f[k].forEach((v) => p.append(k, v));
  if (f.disponibles) p.set('disponibles', 'si');
  if (hasta > TANDA) p.set('hasta', String(hasta));
  return p.size ? `?${p}` : '';
}

export const cuantosFiltros = (f: Filtros): number => f.tipo.length + f.talle.length + f.color.length + (f.disponibles ? 1 : 0);

/** Dentro de un filtro suma ("negro o blanco"); entre filtros distintos restringe ("vestido y negro"). */
export function filtrar(prendas: Prenda[], f: Filtros): Prenda[] {
  return prendas.filter((p) =>
    (!f.tipo.length || f.tipo.includes(p.tipo))
    && (!f.color.length || f.color.includes(p.color))
    && (!f.talle.length || p.talles.some((t) => t.nombre !== null && f.talle.includes(t.nombre) && sinVender(t)))
    && (!f.disponibles || disponibilidad(p) === 'disponible'));
}

/** Solo se ofrecen valores que existen: ningún filtro suelto deja la página vacía. */
export function opcionesDe(prendas: Prenda[]): Opciones {
  const ordenar = (v: string[]) => unicos(v).sort((a, b) => a.localeCompare(b, 'es'));
  return {
    tipo: ordenar(prendas.map((p) => p.tipo)),
    color: ordenar(prendas.map((p) => p.color)),
    talle: unicos(prendas.flatMap((p) => p.talles.filter(sinVender).map((t) => t.nombre)).filter((t) => t !== null)).sort(compararTalles),
  };
}

/** Las disponibles primero; entre iguales queda el orden de publicación. */
export const ordenar = (prendas: Prenda[]): Prenda[] =>
  [...prendas].sort((a, b) => Number(disponibilidad(b) === 'disponible') - Number(disponibilidad(a) === 'disponible'));

/** Ritmo de la grilla en el celular: qué posiciones van a todo el ancho. Una grande cada tres pares,
    empezando por la primera, y nunca queda una prenda sola al lado de un hueco. */
export function posicionesGrandes(n: number): number[] {
  if (n <= 0) return [];
  const grandes: number[] = [];
  let i = 0;
  while (i < n) {
    grandes.push(i);
    const restan = n - i - 1;
    const chicas = restan <= 6 ? restan : 6;
    // Si lo que queda es impar, esta tanda lleva pares y la última prenda pasa a ser grande.
    i += 1 + (chicas % 2 === 0 ? chicas : chicas - 1);
  }
  return grandes;
}

/** Cada tipo de prenda con una foto que lo muestre: la más nueva que tenga una. En orden alfabético, para encontrarlos siempre en el mismo lugar. */
export interface Rubro { nombre: string; prenda: PrendaCorta }
export function rubrosDe(prendas: Prenda[]): Rubro[] {
  const r = new Map<string, Rubro>();
  for (const p of prendas) if (p.fotos.length && !r.has(p.tipo)) r.set(p.tipo, { nombre: p.tipo, prenda: resumir(p) });
  return [...r.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Las demás fotos de la ficha: una a todo el ancho y dos de a par, sin que quede ninguna sola en media pantalla. */
export const fotosAnchas = (n: number): number[] => Array.from({ length: n }, (_, i) => i).filter((i) => i % 3 === 0 || (i % 3 === 1 && i === n - 1));
