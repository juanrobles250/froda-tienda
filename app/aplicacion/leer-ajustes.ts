import { esMail, soloNumeros } from '../dominio/contacto.ts';
import { leerPrecio } from '../dominio/dinero.ts';
import type { AjustesEditados } from './puertos-panel.ts';

export interface FormularioAjustes { texto(k: string): string; si(k: string): boolean; zonas: { id: string; nombre: string; precio: string; plazo: string }[] }

const minutos = (t: string): number | null | undefined => {
  if (!t.trim()) return null;
  const n = /^\d{1,5}$/.test(t.trim()) ? Number(t) : undefined;
  return n !== undefined && n >= 5 && n <= 10080 ? n : undefined;
};

export function leerAjustes(f: FormularioAjustes): { ajustes: AjustesEditados } | { errores: Record<string, string> } {
  const e: Record<string, string> = {};
  const t = (k: string, n: number) => f.texto(k).trim().slice(0, n);
  const [reserva, efectivo] = [minutos(f.texto('reservaMinutos')), minutos(f.texto('reservaEfectivoMinutos'))];
  if (reserva == null) e.reservaMinutos = 'Poné los minutos: entre 5 y 10080 (una semana).';
  if (efectivo === undefined) e.reservaEfectivoMinutos = 'Entre 5 y 10080 minutos, o vacío.';
  if (!f.si('transferencia') && !f.si('efectivo')) e.transferencia = 'Dejá al menos una forma de pago.';
  if (!f.si('transferencia') && !f.si('retiro')) e.transferencia = 'El efectivo es solo para quien retira. Sumá la transferencia o el retiro.';
  if (!f.si('retiro') && !f.si('zonasActivas') && !f.si('coordinar')) e.retiro = 'Dejá al menos una forma de entrega.';
  const whatsapp = soloNumeros(f.texto('whatsapp'));
  if (whatsapp && !/^549\d{10}$/.test(whatsapp)) e.whatsapp = 'Tiene que empezar con 549 y seguir con la característica y el número.';
  const mail = t('atencionMail', 200);
  if (mail && !esMail(mail)) e.atencionMail = 'Revisá el mail.';
  const dias = /^\d{1,3}$/.test(f.texto('cambioDias').trim()) ? Number(f.texto('cambioDias')) : -1;
  if (dias < 0 || dias > 365) e.cambioDias = 'Poné los días, entre 0 y 365.';
  const zonas = f.zonas.map((z, i) => {
    const precio = leerPrecio(z.precio);
    if (!z.nombre.trim()) e[`zona-nombre-${i}`] = 'Escribí el nombre de la zona.';
    if (precio === undefined) e[`zona-precio-${i}`] = 'Solo números.';
    return { id: z.id || null, nombre: z.nombre.trim().slice(0, 80), precio: precio ?? null, plazo: z.plazo.trim().slice(0, 80), activa: true };
  });
  if (f.si('zonasActivas') && !zonas.length) e.zonasActivas = 'Sumá al menos una zona.';
  if (Object.keys(e).length) return { errores: e };
  return { ajustes: {
    version: f.texto('version'), reservaMinutos: reserva!, reservaEfectivoMinutos: efectivo ?? null, transferencia: f.si('transferencia'), transferenciaDatos: t('transferenciaDatos', 600), efectivo: f.si('efectivo'),
    retiro: f.si('retiro'), retiroDireccion: t('retiroDireccion', 200), retiroHorario: t('retiroHorario', 200), coordinar: f.si('coordinar'), zonasActivas: f.si('zonasActivas'), zonas, cambioDias: dias,
    whatsapp, instagram: t('instagram', 40).replace(/^@/, ''), cambiosTexto: t('cambiosTexto', 1500), atencionArea: t('atencionArea', 120), atencionHorario: t('atencionHorario', 120), atencionMail: mail,
  } };
}
