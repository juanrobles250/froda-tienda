import { sumar } from './dinero.ts';
import { enLista, enPalabras } from './texto.ts';

export type Plano = 'entero' | 'medio' | 'detalle' | 'sola';
export interface Foto {
  id?: string; clave: string; formato: 'webp' | 'jpg'; ancho: number; alto: number; anchos: number[];
  alternativo: string; focoX: number; focoY: number; plano: Plano | null;
}
/** Lo que se publica de cada talle. `nombre` vacío es "talle sin definir". `libres` llega hasta cuatro, que quiere decir cuatro o más. */
export interface Talle { id: string; nombre: string | null; medidas: string; libres: number; reservada: boolean }
export interface Unidades { unidades: number; vendidas: number; reservadas: number }
/** Con la cuenta entera, solo para el equipo. */
export interface TalleContado extends Omit<Talle, 'libres' | 'reservada'>, Unidades {}
export interface Prenda {
  id: string; slug: string; nombre: string; descripcion: string; tipo: string; color: string; precio: number | null;
  estado: 'borrador' | 'publicada' | 'retirada'; publicadaEn: string | null; fotos: Foto[]; talles: Talle[];
  /** Entró una sola. "Pieza única" se dice solo cuando de verdad hay una: si eran dos y se vendió la otra, no. Tampoco si vino en otro color. */
  unica: boolean;
  /** De este color entró una sola, aunque haya otros. */
  unicaEnSuColor: boolean;
}
/** Cada vez que se compró para la tienda. Sin fecha, todavía no se sabe. */
export interface Viaje { id: string; nombre: string; fecha: string | null }
export type Disponibilidad = 'disponible' | 'reservada' | 'vendida';

export const libres = (t: Unidades): number => Math.max(0, t.unidades - t.vendidas - t.reservadas);
/** Un talle que se puede mostrar: queda, o alguien lo tiene reservado y puede volver. */
export const sinVender = (t: Pick<Talle, 'libres' | 'reservada'>): boolean => t.libres > 0 || t.reservada;
const cuantasQuedan = (p: Prenda): number => sumar(p.talles.map((t) => t.libres)) ?? 0;

export function disponibilidad(p: Prenda): Disponibilidad {
  if (p.estado !== 'publicada') return 'vendida';
  if (cuantasQuedan(p) > 0) return 'disponible';
  return p.talles.some((t) => t.reservada) ? 'reservada' : 'vendida';
}

// Lo que todavía no se sabe de una prenda va entre corchetes, como pide el manual. Puede llevar una pista detrás: "[COLOR] Rayado".
export const SIN_NOMBRE = '[NOMBRE]';
export const SIN_COLOR = '[COLOR]';
export const sinDefinir = (texto: string): boolean => texto.startsWith('[');
export const loQueSeSabe = (texto: string): string => texto.replace(/^\[[^\]]*\]\s*/, '');
export const nombreTalle = (nombre: string | null): string => nombre ?? '[TALLE]';

/** Lo que se cuenta de la cantidad en la ficha. Con muchas unidades no hace falta decir nada. */
export function textoUnidades(p: Prenda): string | null {
  if (disponibilidad(p) !== 'disponible') return null;
  if (p.unica) return 'Pieza única';
  if (p.unicaEnSuColor) return 'Única en este color';
  const n = cuantasQuedan(p);
  if (n > 3) return null;
  const talles = p.talles.filter((t) => t.libres > 0).map((t) => nombreTalle(t.nombre));
  const donde = p.talles.length > 1 ? `: ${talles.length > 1 ? 'talles' : 'talle'} ${enLista(talles)}` : '';
  return n === 1 ? `Queda una${donde}` : `Quedan ${enPalabras(n)}${donde}`;
}

const LETRAS = ['XXS', 'XS', 'S', 'S/M', 'M', 'M/L', 'L', 'L/XL', 'XL', 'XXL', 'XXXL'];
/** S antes que M, 36 antes que 38, y lo demás al final por orden alfabético. */
export function compararTalles(a: string, b: string): number {
  const peso = (t: string): [number, number] => {
    const letra = LETRAS.indexOf(t.toUpperCase());
    if (letra >= 0) return [0, letra];
    const n = Number.parseFloat(t.replace(',', '.'));
    return Number.isFinite(n) ? [1, n] : [2, 0];
  };
  const [x, y] = [peso(a), peso(b)];
  return x[0] - y[0] || x[1] - y[1] || a.localeCompare(b, 'es');
}

export type Falta = 'foto' | 'nombre' | 'color' | 'precio' | 'talle' | 'unidades';
/** La base repite esta regla en `falta_para_publicar` y una prueba controla que coincidan. */
export function faltaParaPublicar(p: Pick<Prenda, 'fotos' | 'nombre' | 'color' | 'precio'> & { talles: { nombre: string | null }[] }, modoPrueba: boolean): Falta[] {
  const falta: Falta[] = [];
  if (p.fotos.length === 0) falta.push('foto');
  if (sinDefinir(p.nombre)) falta.push('nombre');
  if (sinDefinir(p.color)) falta.push('color');
  if (!modoPrueba && p.precio === null) falta.push('precio');
  if (!modoPrueba && p.talles.some((t) => t.nombre === null)) falta.push('talle');
  if (p.talles.length === 0) falta.push('unidades');
  return falta;
}
export const NOMBRE_FALTA: Record<Falta, string> = { foto: 'una foto', nombre: 'el nombre', color: 'el color', precio: 'el precio', talle: 'el nombre de cada talle', unidades: 'al menos un talle' };

/** Texto alternativo cuando no se cargó uno: describe la prenda, no la foto. */
export const alternativoDe = (p: Pick<Prenda, 'nombre' | 'color'>, f: Pick<Foto, 'alternativo' | 'plano'>): string => {
  if (f.alternativo) return f.alternativo;
  const plano = f.plano === 'detalle' ? ', detalle' : f.plano === 'sola' ? ', la prenda sola' : '';
  return `${p.nombre}, ${p.color.toLowerCase()}${plano}`;
};

/** Lo que necesita una tarjeta de la grilla: con esto la página pesa menos. */
export interface PrendaCorta { id: string; slug: string; nombre: string; color: string; precio: number | null; foto: Foto | null; talles: string[]; disponibilidad: Disponibilidad; unica: boolean }
export const resumir = (p: Prenda): PrendaCorta => ({
  id: p.id, slug: p.slug, nombre: p.nombre, color: p.color, precio: p.precio, foto: p.fotos[0] ?? null, disponibilidad: disponibilidad(p), unica: p.unica,
  talles: p.talles.filter(sinVender).map((t) => nombreTalle(t.nombre)).sort(compararTalles),
});

/** Para sugerir al cargar. Se puede escribir otro. */
export const TIPOS_DE_PRENDA = ['Vestidos', 'Blusas y camisas', 'Remeras y tops', 'Pantalones', 'Polleras y shorts', 'Abrigos y blazers', 'Accesorios'];
