import { esMail } from '../dominio/contacto.ts';
import { telefonoValido, usuarioDe } from './leer-venta.ts';
import type { ClientaEditada } from './puertos-panel.ts';

/** La ficha de una clienta, controlada antes de guardarla. */
export function leerClienta(t: (k: string) => string, id: string | null): { clienta: ClientaEditada } | { errores: Record<string, string> } {
  const e: Record<string, string> = {};
  const de = (k: string, n: number) => t(k).trim().slice(0, n);
  const [nombre, telefono, mail] = [de('nombre', 120).replace(/\s+/g, ' '), de('telefono', 30), de('mail', 200).toLowerCase()];
  if (!nombre) e.nombre = 'Escribí su nombre.';
  if (!telefonoValido(telefono)) e.telefono = 'Escribilo con la característica, solo números.';
  if (mail && !esMail(mail)) e.mail = 'Revisá el mail.';
  if (Object.keys(e).length) return { errores: e };
  return { clienta: {
    id, nueva: id ? null : t('nueva') || null, version: id ? t('version') : null, nombre, telefono, mail, instagram: usuarioDe(t('instagram')).slice(0, 40), localidad: de('localidad', 100), talles: de('talles', 100), notas: de('notas', 1000), aceptaDatos: t('aceptaDatos') === 'si',
  } };
}
