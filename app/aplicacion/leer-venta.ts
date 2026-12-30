// Una venta a medio cargar, tal como se escribe en la pantalla, y cómo se controla antes de mandarla.
// Lo usan la pantalla, para avisar en el momento, y el servidor, que es el que decide.
import { PROVINCIAS, soloNumeros, type Direccion } from '../dominio/contacto.ts';
import { leerPrecio } from '../dominio/dinero.ts';
import { CANALES, type Canal, type Salida } from '../dominio/venta.ts';
import type { CambioDePrendas, ClientaNueva, Cobro, VentaCorregida, VentaEntera, VentaNueva } from './puertos-panel.ts';

export interface LineaEscrita { talle: string; precio: string }
/** `monto` vacío (`null`) es "todo lo que falta": así se acomoda solo si después cambia el total. */
export interface PagoEscrito { medio: string; monto: string | null }
export interface VentaEscrita {
  intento: string; lineas: LineaEscrita[]; canal: Exclude<Canal, 'web'>; salida: Salida; pagos: PagoEscrito[]; descuento: string; envio: string; envioForma: string; hasta: string; fecha: string; notas: string;
  ficha: string; nombre: string; telefono: string; instagram: string; aceptaDatos: boolean; direccion: Direccion;
  /** Lo que tiene a favor en otras compras y se usa en esta, en centavos. Cero, si no se usa. */
  aFavor: number;
}
export interface CambioEscrito {
  intento: string; version: string; devueltas: { linea: string; como: 'vuelve' | 'falla' }[]; nuevas: LineaEscrita[]; sale: 'llevada' | 'envio';
  /** La diferencia que mostró la pantalla: más que cero falta cobrar, menos hay que devolver. La base la controla. */
  saldo: number; medio: string; monto: string | null;
}

const SIN_DIRECCION: Direccion = { calle: '', piso: '', localidad: '', provincia: '', codigoPostal: '', indicaciones: '' };
export const ventaVacia = (intento: string): VentaEscrita => ({
  intento, lineas: [], canal: 'showroom', salida: 'llevada', pagos: [], descuento: '', envio: '', envioForma: '', hasta: '', fecha: '', notas: '', ficha: '', nombre: '', telefono: '', instagram: '', aceptaDatos: false, direccion: SIN_DIRECCION, aFavor: 0,
});

type Suelto = Record<string, unknown>;
const objeto = (x: unknown): Suelto => (x && typeof x === 'object' ? x as Suelto : {});
const texto = (x: unknown, largo = 300): string => (typeof x === 'string' ? x.slice(0, largo) : '');
const lista = (x: unknown): Suelto[] => (Array.isArray(x) ? x.slice(0, 50).map(objeto) : []);
const lineasDe = (x: unknown): LineaEscrita[] => lista(x).map((l) => ({ talle: texto(l.talle), precio: texto(l.precio, 20) }));
const centavos = (x: unknown): number => (Number.isSafeInteger(x) ? x as number : 0);
const montoDe = (x: unknown): string | null => (typeof x === 'string' ? x.slice(0, 20) : null);

/** Lo que llega de afuera o de lo guardado en el teléfono: se queda con lo que entiende. */
export function ventaEscrita(x: unknown): VentaEscrita {
  const v = objeto(x); const d = objeto(v.direccion);
  return {
    intento: texto(v.intento, 36), lineas: lineasDe(v.lineas), canal: CANALES.find((c) => c === v.canal) ?? 'showroom', salida: v.salida === 'retira' || v.salida === 'envio' ? v.salida : 'llevada',
    pagos: lista(v.pagos).map((p) => ({ medio: texto(p.medio, 36), monto: montoDe(p.monto) })), descuento: texto(v.descuento, 20), envio: texto(v.envio, 20), envioForma: texto(v.envioForma, 60), hasta: texto(v.hasta, 10), fecha: texto(v.fecha, 10),
    notas: texto(v.notas, 1000), ficha: texto(v.ficha, 36), nombre: texto(v.nombre, 120), telefono: texto(v.telefono, 30), instagram: texto(v.instagram, 40), aceptaDatos: v.aceptaDatos === true,
    direccion: { calle: texto(d.calle, 160), piso: texto(d.piso, 60), localidad: texto(d.localidad, 100), provincia: texto(d.provincia, 60), codigoPostal: texto(d.codigoPostal, 12), indicaciones: texto(d.indicaciones) },
    aFavor: Math.max(0, centavos(v.aFavor)),
  };
}
export function cambioEscrito(x: unknown): CambioEscrito {
  const c = objeto(x);
  return { intento: texto(c.intento, 36), version: texto(c.version, 40), devueltas: lista(c.devueltas).map((d) => ({ linea: texto(d.linea, 36), como: d.como === 'falla' ? 'falla' : 'vuelve' })), nuevas: lineasDe(c.nuevas), sale: c.sale === 'envio' ? 'envio' : 'llevada', saldo: centavos(c.saldo), medio: texto(c.medio, 36), monto: montoDe(c.monto) };
}

/** "10%" o "5.000". Vacío es cero; si no se entiende, `undefined`. */
export function leerDescuento(t: string, subtotal: number): number | undefined {
  const parte = /^\s*(\d{1,2}(?:,\d{1,2})?|100)\s*%\s*$/.exec(t);
  if (parte) return Math.round(subtotal * Number(parte[1]!.replace(',', '.')) / 100);
  return leerPrecio(t) ?? (t.trim() ? undefined : 0);
}
const precioDe = (l: LineaEscrita): number => leerPrecio(l.precio) || 0;
export const subtotalDe = (lineas: LineaEscrita[]): number => lineas.reduce((n, l) => n + precioDe(l), 0);

/** `cobrado` incluye lo que se paga con lo que tenía a favor. */
export interface CuentaEscrita { subtotal: number; descuento: number; envio: number; total: number; aFavor: number; pagos: number[]; cobrado: number; saldo: number }
/** Las cuentas de lo que se lleva escrito, para mostrarlas mientras se carga. Lo que no se entiende cuenta como cero. */
export function cuentaEscrita(v: Pick<VentaEscrita, 'lineas' | 'descuento' | 'envio' | 'salida' | 'pagos' | 'aFavor'>): CuentaEscrita {
  const subtotal = subtotalDe(v.lineas);
  const descuento = Math.min(subtotal, leerDescuento(v.descuento, subtotal) ?? 0);
  const envio = v.salida === 'envio' ? leerPrecio(v.envio) ?? 0 : 0;
  const total = subtotal - descuento + envio;
  const aFavor = Math.min(v.aFavor, total);
  const escritos = v.pagos.map((p) => (p.monto === null ? null : leerPrecio(p.monto) ?? 0));
  let falta = Math.max(0, total - aFavor - escritos.reduce<number>((n, m) => n + (m ?? 0), 0));
  const pagos = escritos.map((m) => { if (m !== null) return m; const n = falta; falta = 0; return n; });
  const cobrado = aFavor + pagos.reduce((a, b) => a + b, 0);
  return { subtotal, descuento, envio, total, aFavor, pagos, cobrado, saldo: total - cobrado };
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
type Errores = Record<string, string>;
function revisarLineas(lineas: LineaEscrita[], e: Errores): { talle: string; precio: number }[] {
  lineas.forEach((l, i) => { if (!leerPrecio(l.precio)) e[`precio-${i}`] = 'Poné el precio, solo con números.'; });
  return lineas.map((l) => ({ talle: l.talle, precio: precioDe(l) }));
}

interface ClientaEscrita { ficha: string; nombre: string; telefono: string; instagram: string; aceptaDatos: boolean }
/** La que se eligió va por su ficha. Con el nombre alcanza para cargar una nueva. */
function leerClienta(v: ClientaEscrita, e: Errores): ClientaNueva | null {
  const [nombre, telefono] = [v.nombre.trim(), v.telefono.trim()];
  if (v.ficha || (!nombre && !telefono)) return null;
  if (!nombre) e.nombre = 'Escribí su nombre.';
  if (!telefonoValido(telefono)) e.telefono = 'Escribilo con la característica, solo números.';
  return { nombre, telefono, instagram: usuarioDe(v.instagram), aceptaDatos: v.aceptaDatos };
}
/** Si falta entender un monto, todavía no se sabe si queda algo pendiente: primero se corrige eso. */
const montosClaros = (e: Errores): boolean => !Object.keys(e).some((k) => /^(monto|precio|descuento|envio)/.test(k));
export const telefonoValido = (t: string): boolean => !t.trim() || (soloNumeros(t).length >= 8 && soloNumeros(t).length <= 15);
export const usuarioDe = (t: string): string => t.trim().replace(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?].*$/, '');

export function leerVenta(v: VentaEscrita, hoy: string): { venta: VentaNueva } | { errores: Errores } {
  const e: Errores = {};
  if (!v.lineas.length) e.lineas = 'Elegí al menos una prenda.';
  const lineas = revisarLineas(v.lineas, e);
  const cuenta = cuentaEscrita(v);
  const descuento = leerDescuento(v.descuento, cuenta.subtotal);
  if (descuento === undefined) e.descuento = 'Poné un monto o un porcentaje, por ejemplo 10%.';
  else if (descuento > cuenta.subtotal) e.descuento = 'Es más que lo que suman las prendas.';
  const envio = v.salida === 'envio' ? leerPrecio(v.envio) : 0;
  if (envio === undefined) e.envio = 'Solo números. Vacío, se arregla después.';
  // Si con lo que tenía a favor alcanza, del otro medio no hace falta nada.
  const sobra = (i: number) => !cuenta.pagos[i] && v.pagos[i]!.monto === null && cuenta.aFavor > 0;
  v.pagos.forEach((_, i) => { if (!cuenta.pagos[i] && !sobra(i)) e[`monto-${i}`] = 'Poné cuánto pagó.'; });
  if (cuenta.saldo < 0) e[`monto-${v.pagos.length - 1}`] = 'Es más que el total de la venta.';
  if (v.fecha && (!FECHA.test(v.fecha) || v.fecha > hoy)) e.fecha = 'Esa fecha todavía no llegó.';
  if (v.hasta && (!FECHA.test(v.hasta) || v.hasta < hoy)) e.hasta = 'Tiene que ser de hoy en adelante.';
  const clienta = leerClienta(v, e);
  if (montosClaros(e) && cuenta.saldo > 0 && !v.ficha && !clienta) e.nombre = 'Poné de quién es: queda plata por cobrar.';
  if (Object.keys(e).length) return { errores: e };
  const d = v.direccion;
  return { venta: {
    intento: v.intento, canal: v.canal, fecha: v.fecha && v.fecha !== hoy ? v.fecha : null, lineas, descuento: descuento!, entrega: v.salida, envio: envio ?? null, envioForma: v.salida === 'envio' ? v.envioForma.trim() : '',
    direccion: v.salida === 'envio' && Object.values(d).some((x) => x.trim()) ? { ...d, provincia: PROVINCIAS.includes(d.provincia) ? d.provincia : '' } : null, notas: v.notas.trim(), ficha: v.ficha || null, clienta,
    pagos: v.pagos.map((p, i) => ({ medio: p.medio, monto: cuenta.pagos[i]! })).filter((_, i) => !sobra(i)), aFavor: cuenta.aFavor, hasta: v.salida !== 'llevada' && !cuenta.cobrado && v.hasta ? v.hasta : null,
  } };
}

export function leerCambio(c: CambioEscrito, id: string): { cambio: CambioDePrendas } | { errores: Errores } {
  const e: Errores = {};
  const { saldo } = c;
  if (!c.devueltas.length && !c.nuevas.length) e.lineas = 'Marcá qué devuelve o elegí qué se lleva.';
  const nuevas = revisarLineas(c.nuevas, e);
  const tope = Math.abs(saldo);
  const monto = c.monto === null ? tope : leerPrecio(c.monto) || 0;
  if (c.medio && saldo && !monto) e.monto = 'Poné el monto, solo con números.';
  else if (c.medio && monto > tope) e.monto = saldo > 0 ? 'Es más de lo que falta cobrar.' : 'Es más de lo que hay que devolver.';
  if (Object.keys(e).length) return { errores: e };
  const plata: Cobro | null = c.medio && saldo ? { monto, medio: c.medio } : null;
  return { cambio: { intento: c.intento, id, version: c.version, devueltas: c.devueltas, nuevas, sale: c.sale, cobro: saldo > 0 ? plata : null, reintegro: saldo < 0 ? plata : null } };
}

export interface CorreccionEscrita extends ClientaEscrita { version: string; canal: string; fecha: string; descuento: string; envio: string; envioForma: string; notas: string; entregadaEl: string }
/** Lo que se corrige después: ni las prendas ni los cobros. En una compra de la web, el canal y la fecha no se tocan. */
export function leerCorreccion(c: CorreccionEscrita, v: Pick<VentaEntera, 'id' | 'canal' | 'fecha' | 'entrega' | 'estado' | 'subtotal' | 'cobrado'>, hoy: string): { venta: VentaCorregida } | { errores: Errores } {
  const e: Errores = {};
  const descuento = leerDescuento(c.descuento, v.subtotal ?? 0);
  if (descuento === undefined) e.descuento = 'Poné un monto o un porcentaje, por ejemplo 10%.';
  else if (descuento > (v.subtotal ?? 0)) e.descuento = 'Es más que lo que suman las prendas.';
  const envio = v.entrega === 'retiro' ? 0 : leerPrecio(c.envio);
  if (envio === undefined) e.envio = 'Solo números. Vacío, se arregla después.';
  const futura = (f: string) => f !== '' && (!FECHA.test(f) || f > hoy);
  if (futura(c.fecha)) e.fecha = 'Esa fecha todavía no llegó.';
  if (futura(c.entregadaEl)) e.entregadaEl = 'Esa fecha todavía no llegó.';
  const clienta = leerClienta(c, e);
  if (montosClaros(e) && v.canal !== 'web' && !c.ficha && !clienta && (v.subtotal ?? 0) - (descuento ?? 0) + (envio ?? 0) !== v.cobrado) e.nombre ??= 'Poné de quién es: queda plata pendiente.';
  if (Object.keys(e).length) return { errores: e };
  return { venta: {
    id: v.id, version: c.version, canal: CANALES.find((x) => x === c.canal) ?? v.canal, fecha: c.fecha && c.fecha !== v.fecha ? c.fecha : null, descuento: descuento!, envio: envio ?? null, envioForma: c.envioForma.trim(),
    notas: c.notas.trim(), entregadaEl: v.estado === 'entregado' && c.entregadaEl ? c.entregadaEl : null, ficha: c.ficha || null, clienta,
  } };
}
