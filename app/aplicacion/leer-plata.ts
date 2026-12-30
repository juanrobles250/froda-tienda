// Lo que se escribe en Finanzas y en Caja, controlado antes de guardarlo.
import { leerPrecio } from '../dominio/dinero.ts';
import type { Gasto, MovimientoDeCaja, UnaVez } from './puertos-panel.ts';

type Texto = (k: string) => string;
type Errores = Record<string, string>;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function comun(t: Texto, hoy: string, e: Errores, monto = 'monto'): { monto: number; medio: string; fecha: string | null } {
  const [cuanto, fecha] = [leerPrecio(t(monto)), t('fecha').trim()];
  if (cuanto === undefined || cuanto === null) e[monto] = 'Poné el monto, solo con números.';
  if (!t('medio')) e.medio = 'Elegí el medio.';
  if (fecha && (!FECHA.test(fecha) || fecha > hoy)) e.fecha = 'Esa fecha todavía no llegó.';
  return { monto: cuanto ?? 0, medio: t('medio'), fecha: fecha && fecha !== hoy ? fecha : null };
}
const listo = <T>(e: Errores, valor: T): { valor: T } | { errores: Errores } => (Object.keys(e).length ? { errores: e } : { valor });

/** Al cerrar la caja: lo que se contó, que puede ser cero, y lo que se retira, que puede no ser nada. */
export function leerCierre(t: Texto): { valor: UnaVez & { hay: number; habia: number; retiro: number; nota: string } } | { errores: Errores } {
  const e: Errores = {};
  const [hay, retiro] = [leerPrecio(t('hay')), leerPrecio(t('retiro'))];
  if (hay === undefined || hay === null) e.hay = 'Poné cuánto contaste, solo con números.';
  if (retiro === undefined) e.retiro = 'Poné el monto, solo con números.';
  else if (!e.hay && (retiro ?? 0) > hay!) e.retiro = 'Es más de lo que contaste.';
  return listo(e, { intento: t('intento'), hay: hay ?? 0, habia: Number(t('habia')) || 0, retiro: retiro ?? 0, nota: t('nota').trim().slice(0, 200) });
}

/** Los precios que se le ponen de una vez a las que no tienen. Una sin precio escrito se deja como está. */
export function leerPrecios(ids: string[], precios: string[]): { precios: { id: string; precio: number }[] } | { errores: Errores } {
  const e: Errores = {};
  const leidos = ids.map((id, i) => ({ id, precio: leerPrecio(precios[i] ?? '') }));
  for (const { id, precio } of leidos) if (precio === undefined || precio === 0) e[`precio-${id}`] = 'Escribí el precio solo con números, o dejalo vacío.';
  const puestos = leidos.filter((x): x is { id: string; precio: number } => !!x.precio);
  if (!puestos.length && !Object.keys(e).length) e.precios = 'No hay ningún precio para guardar.';
  return Object.keys(e).length ? { errores: e } : { precios: puestos };
}

/** Un gasto, o plata que entra y no es de una venta: ese va sin categoría. */
export function leerGasto(t: Texto, hoy: string): { valor: UnaVez & Gasto } | { errores: Errores } {
  const e: Errores = {};
  const c = comun(t, hoy, e);
  if (!e.monto && !c.monto) e.monto = 'Tiene que ser más que cero.';
  const detalle = t('detalle').trim().slice(0, 200);
  if (!detalle) e.detalle = 'Escribí qué fue.';
  return listo(e, { intento: t('intento'), id: t('id') || null, version: t('version') || null, ...c, detalle, categoria: t('categoria').trim().slice(0, 60) });
}

/** En un ajuste se escribe lo que se contó, que puede ser cero: la diferencia la saca la base, si todavía tiene que haber lo que decía la pantalla. */
export function leerMovimiento(t: Texto, hoy: string): { valor: UnaVez & MovimientoDeCaja } | { errores: Errores } {
  const e: Errores = {};
  const tipo = t('tipo');
  const { monto, medio, fecha } = comun(t, hoy, e);
  if (tipo !== 'ajuste' && !e.monto && !monto) e.monto = 'Tiene que ser más que cero.';
  if (tipo !== 'retiro' && tipo !== 'aporte' && tipo !== 'ajuste') e.tipo = 'Elegí qué fue.';
  const base = { intento: t('intento'), medio, nota: t('nota').trim().slice(0, 200), fecha: tipo === 'ajuste' ? null : fecha };
  return listo(e, tipo === 'ajuste' ? { ...base, tipo, hay: monto, habia: Number(t('habia')) || 0 } : { ...base, tipo: tipo as 'retiro' | 'aporte', monto });
}
