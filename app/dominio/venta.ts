import { leerCodigo, numeroDe } from './codigo.ts';
import type { Estado } from './pedido.ts';
import { diasEntre } from './plazo.ts';
import type { Foto } from './prenda.ts';

export type Canal = 'web' | 'showroom' | 'whatsapp' | 'instagram' | 'otro';
/** Los que elige el equipo. "Web" lo pone sola la tienda. */
export const CANALES: Exclude<Canal, 'web'>[] = ['showroom', 'whatsapp', 'instagram', 'otro'];
export const NOMBRE_CANAL: Record<Canal, string> = { web: 'Web', showroom: 'Showroom', whatsapp: 'WhatsApp', instagram: 'Instagram', otro: 'Otro' };

/** Cómo sale una venta que carga el equipo. */
export type Salida = 'llevada' | 'retira' | 'envio';
export const NOMBRE_SALIDA: Record<Salida, string> = { llevada: 'Se la lleva ahora', retira: 'Pasa a buscarla', envio: 'Se la mandamos' };

/** Cómo se nombra cada estado en el panel, donde se habla de ventas y no de pedidos. */
export const ESTADO_VENTA: Record<Estado, string> = {
  reservado: 'Reservada', pagado: 'Pagada', preparado: 'Preparada', enviado: 'Enviada', listo: 'Lista para retirar', entregado: 'Entregada', vencido: 'Vencida', cancelado: 'Cancelada',
};

// Las cuentas de una venta. La base hace las mismas y es la que manda: acá sirven para mostrarlas antes de guardar.
export interface Cuenta { subtotal: number; descuento: number; total: number; saldo: number }
const suma = (n: number[]) => n.reduce((a, b) => a + b, 0);

export function cuentaDe(precios: number[], descuento: number, envio: number, cobrado: number): Cuenta {
  const subtotal = suma(precios);
  const total = subtotal - descuento + envio;
  return { subtotal, descuento, total, saldo: total - cobrado };
}

/** Un cambio o una devolución. Si lo que queda vale menos, el descuento baja en la misma proporción. */
export function cuentaDeCambio(v: { subtotal: number; descuento: number; envio: number; cobrado: number }, vuelven: number[], salen: number[]): Cuenta {
  const subtotal = v.subtotal - suma(vuelven) + suma(salen);
  const descuento = subtotal >= v.subtotal ? v.descuento : Math.round((v.descuento * subtotal) / v.subtotal);
  const total = subtotal - descuento + v.envio;
  return { subtotal, descuento, total, saldo: total - v.cobrado };
}

/** "Vence hoy", "Queda un día", "Quedan 8 días". Vacío si el plazo para cambiarla ya pasó. */
export function plazoDeCambio(hasta: string | null, hoy: string): string | null {
  if (!hasta) return null;
  const n = diasEntre(hoy, hasta);
  return n < 0 ? null : n === 0 ? 'Vence hoy' : n === 1 ? 'Queda un día' : `Quedan ${n} días`;
}

export interface QuienLaTiene { id: string; numero: number; nombre: string; canal: Canal; estado: Estado; hasta: string | null }
/** `codigo` es el de su etiqueta. */
export interface TalleParaVender { id: string; codigo: string; nombre: string | null; libres: number; reservas: QuienLaTiene[] }
/** `modelo` es el mismo en todos los colores de una prenda. */
export interface PrendaParaVender { id: string; codigo: string; modelo: string; nombre: string; color: string; tipo: string; precio: number | null; foto: Foto | null; talles: TalleParaVender[] }

const llano = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
type Buscable = Pick<PrendaParaVender, 'codigo' | 'nombre' | 'color' | 'tipo'> & { talles: { codigo?: string; nombre: string | null }[] };

/** Junta los colores de un mismo modelo, en el lugar del primero que aparece. */
export function porModelo<T extends { modelo: string }>(prendas: T[]): T[][] {
  const grupos = new Map<string, T[]>();
  for (const p of prendas) { const g = grupos.get(p.modelo); if (g) g.push(p); else grupos.set(p.modelo, [p]); }
  return [...grupos.values()];
}

/** Qué se puede hacer con el código que se leyó. `puestas` son los talles que ya están en la cuenta, uno por unidad. */
export type Leida<T extends PrendaParaVender = PrendaParaVender> = { que: 'suma' | 'reservada' | 'puesta'; prenda: T; talle: TalleParaVender } | { que: 'elegir'; prenda: T; colores: boolean } | { que: 'no-esta' };
export function leida<T extends PrendaParaVender>(prendas: T[], codigo: string, puestas: string[]): Leida<T> {
  const quedan = (t: TalleParaVender) => t.libres - puestas.filter((x) => x === t.id).length;
  const todas = prendas.flatMap((prenda) => prenda.talles.map((talle) => ({ prenda, talle })));
  // La etiqueta lleva a un talle. El código solo, escrito a mano, a todos los que lo comparten: si queda uno para vender, es ese.
  const suyas = todas.filter((x) => x.prenda.codigo === codigo), hay = suyas.filter((x) => quedan(x.talle) > 0);
  const esta = todas.find((x) => x.talle.codigo === codigo) ?? (suyas.length === 1 ? suyas[0] : hay.length === 1 ? hay[0] : undefined);
  if (!esta) return suyas[0] ? { que: 'elegir', prenda: suyas[0].prenda, colores: suyas.some((x) => x.prenda !== suyas[0]!.prenda) } : { que: 'no-esta' };
  return { que: quedan(esta.talle) > 0 ? 'suma' : puestas.includes(esta.talle.id) ? 'puesta' : 'reservada', ...esta };
}

/** Busca por nombre, código, color, tipo o talle, en cualquier orden: "negro m", "fr-12", "vestido". */
export function buscarPrendas<T extends Buscable>(prendas: T[], texto: string): T[] {
  const esDe = (p: T, codigo: string) => p.codigo === codigo || p.talles.some((t) => t.codigo === codigo);
  // "fr 12" y la dirección entera de una etiqueta son un código, aunque lleven espacios o barras.
  const codigo = leerCodigo(texto), suyas = codigo ? prendas.filter((p) => esDe(p, codigo)) : [];
  if (suyas.length) return suyas;
  const palabras = llano(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return prendas;
  return prendas.filter((p) => {
    const cosas = llano([p.nombre, p.color, p.tipo].join(' ')).split(/\s+/);
    const talles = p.talles.map((t) => llano(t.nombre ?? ''));
    const es = (x: string) => { const c = leerCodigo(x); return c ? esDe(p, c) : /^\d+$/.test(x) && numeroDe(p.codigo) === Number(x); };
    return palabras.every((x) => talles.includes(x) || cosas.some((c) => c.startsWith(x)) || es(x));
  });
}
