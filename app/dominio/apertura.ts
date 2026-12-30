// La tienda abierta o cerrada al público (R42). Cerrada, la ve solo el equipo.
import type { Ajustes } from './entrega.ts';

/** Lo que cualquiera puede abrir aunque esté cerrada: la tapa, entrar, un pedido o una cita con su enlace y lo que la ley pide tener a mano. El panel tiene su propia puerta.
 *  Es la lista de lo que sí se abre: una página nueva nace cerrada. */
const SIEMPRE = /^\/(pronto|cuenta(\/(entrar|olvide|clave\/[^/]+))?|pedido\/[^/]+|cita\/[^/]+(\/calendario\.ics)?|cambios|arrepentimiento|consultas|privacidad|fotos\/[^/]+|panel(\/.*)?)\/?$/;
/** Al pasar de una página a otra se piden solo sus datos, con la misma dirección terminada en `.data`. */
const paginaDe = (ruta: string): string => ruta.replace(/\/_\.data$/, '/').replace(/\.data$/, '');
export const seAbreCerrada = (ruta: string): boolean => SIEMPRE.test(paginaDe(ruta));

/** Lo que las clientas encontrarían entre corchetes o sin nada para ver. No impide abrirla: es para decidir sabiendo. */
export function faltaParaAbrir(a: Pick<Ajustes, 'transferencia' | 'retiro' | 'retiroDireccion' | 'retiroHorario' | 'coordinar' | 'whatsapp' | 'cambiosTexto' | 'atencionArea' | 'atencionHorario' | 'atencionMail'> & { transferenciaDatos: string; zonasActivas: boolean; zonas: { precio: number | null }[]; publicadas: number }): string[] {
  const porZonas = a.zonasActivas && a.zonas.length > 0;
  return [
    a.publicadas === 0 && 'Prendas publicadas: no hay ninguna',
    a.transferencia && !a.transferenciaDatos && 'Los datos para transferir',
    a.retiro && !a.retiroDireccion && 'La dirección del showroom',
    a.retiro && !a.retiroHorario && 'El horario del showroom',
    !a.retiro && !a.coordinar && !porZonas && 'Una forma de entrega',
    porZonas && a.zonas.some((z) => z.precio === null) && 'El precio de una zona de envío',
    !a.whatsapp && 'El WhatsApp',
    !a.cambiosTexto && 'La política de cambios',
    (!a.atencionArea || !a.atencionHorario || !a.atencionMail) && 'Quién responde los reclamos, con su mail y su horario',
    // Todavía no se cargan desde el panel: van en el pie y en Privacidad.
    'La razón social, el CUIT y el domicilio legal, que van en el pie',
  ].filter((x) => typeof x === 'string');
}
