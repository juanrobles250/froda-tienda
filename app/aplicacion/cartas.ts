// Los mails, con la voz de la marca. Se arman acá y los manda quien implemente `Correo`.
import { cuando } from '../dominio/cita.ts';
import type { Ajustes } from '../dominio/entrega.ts';
import { mostrarPrecio } from '../dominio/dinero.ts';
import { hasta } from '../dominio/plazo.ts';
import { nombreTalle } from '../dominio/prenda.ts';
import { saludo } from '../dominio/texto.ts';
import type { Aviso, Avisos, Carta, Correo, PedidoVisto } from './puertos.ts';

const detalle = (p: PedidoVisto): string => p.prendas.filter((x) => !x.devuelta).map((x) => `${x.nombre}, talle ${nombreTalle(x.talle)}: ${mostrarPrecio(x.precio)}`).join('\n');
const una = (p: PedidoVisto, singular: string, plural: string) => (p.prendas.length === 1 ? singular : plural);

export function cartaDe(a: Aviso, ajustes: Ajustes, sitio: string, ahora: number): Carta {
  const p = a.pedido;
  if (a.cita) {
    const fue = `de ${cuando(a.cita.inicio, ahora)}`.replace(/^de el /, 'del ');
    const boton = { texto: 'Verla en el panel', url: `${sitio}/panel/citas/${a.cita.id}` };
    return a.tipo === 'cita'
      ? { para: a.para, asunto: 'Pidieron una cita', titulo: 'Pidieron una cita', boton, parrafos: [`Es para ${cuando(a.cita.inicio, ahora)}. Ese horario ya no se ofrece en la tienda.`, 'En el panel están sus datos y lo que se quiere probar.'] }
      : { para: a.para, asunto: 'Cancelaron una cita', titulo: 'Cancelaron una cita', boton, parrafos: [`Era la ${fue}. Ese horario se ofrece de nuevo en la tienda.`] };
  }
  if (!p) {
    const r = a.arrepentimiento!;
    if (a.tipo === 'arrepentimiento_equipo') {
      const numero = /^\D{0,12}(\d{1,12})\D{0,3}$/.exec(r.pedido)?.[1]; // Lo escribió cualquiera: al mail va solo el número.
      return {
        para: a.para, asunto: `Entró un arrepentimiento: código ${r.codigo}`, titulo: 'Entró un arrepentimiento', boton: { texto: 'Verlo en el panel', url: `${sitio}/panel/arrepentimientos` },
        parrafos: [`Código ${r.codigo}${numero ? `, pedido ${numero}` : ''}. Quien lo mandó ya recibió su código.`, 'En el panel están sus datos y si son los mismos del pedido.'],
      };
    }
    return {
      para: a.para, asunto: `Recibimos tu arrepentimiento: código ${r.codigo}`, titulo: saludo(r.nombre),
      parrafos: ['Recibimos tu pedido de arrepentimiento y ya lo estamos viendo.', `Tu código es ${r.codigo}. Guardalo: con él podés consultar cómo sigue.`, 'Te escribimos para coordinar la devolución.'],
    };
  }
  const boton = { texto: 'Ver mi pedido', url: `${sitio}/pedido/${p.codigo}` };
  const titulo = saludo(p.nombre);
  switch (a.tipo) {
    case 'pagado':
      return { para: a.para, asunto: `Recibimos tu pago del pedido ${p.numero}`, titulo, boton, parrafos: ['Recibimos el pago. Ya estamos preparando tu pedido.', detalle(p),
        p.entrega === 'retiro' ? 'Te avisamos cuando esté para retirar.' : 'Te avisamos cuando salga.'] };
    case 'enviado':
      return { para: a.para, asunto: `Tu pedido ${p.numero} está en camino`, titulo, boton, parrafos: ['Tu pedido ya salió.', detalle(p), 'Cualquier duda con la entrega, escribinos por WhatsApp.'] };
    case 'listo':
      return { para: a.para, asunto: `Tu pedido ${p.numero} está para retirar`, titulo, boton, parrafos: ['Ya podés pasar a buscarlo.', detalle(p),
        `Showroom: ${ajustes.retiroDireccion || '[DIRECCIÓN]'}. Horario: ${ajustes.retiroHorario || '[HORARIO]'}.`] };
    default:
      return { para: a.para, asunto: `Tu pedido ${p.numero}`, titulo, boton, parrafos: [
        `${una(p, 'Tu prenda está reservada', 'Tus prendas están reservadas')}${p.venceEn ? ` hasta ${hasta(p.venceEn, ahora)}` : ''}.`, detalle(p), `Total: ${mostrarPrecio(p.total)}${p.entrega === 'coordinar' ? ', sin el envío, que coordinamos con vos' : ''}`,
        p.pago === 'transferencia' ? 'En tu pedido están los datos para transferir. Cuando lo hagas, mandanos el comprobante por WhatsApp.' : 'Pagás en efectivo cuando la retirás en el showroom.'] };
  }
}

export const cartaCrear = (para: string, url: string): Carta => ({ para, asunto: 'Terminá de crear tu cuenta en FRODA', titulo: 'Elegí tu contraseña',
  parrafos: ['Con eso queda lista tu cuenta. El enlace sirve por 24 horas.', 'Si no fuiste vos, no hace falta que hagas nada.'], boton: { texto: 'Elegir la contraseña', url } });
export const cartaYaExiste = (para: string, url: string): Carta => ({ para, asunto: 'Ya tenés una cuenta en FRODA', titulo: 'Ya tenés una cuenta',
  parrafos: ['Alguien quiso crear una cuenta con este mail, y ya hay una. Si fuiste vos y no te acordás la contraseña, podés elegir otra.', 'Si no fuiste vos, no hace falta que hagas nada.'], boton: { texto: 'Elegir otra contraseña', url } });
export const cartaRecuperar = (para: string, url: string): Carta => ({ para, asunto: 'Elegí una contraseña nueva', titulo: 'Elegí una contraseña nueva',
  parrafos: ['El enlace sirve por una hora y una sola vez.', 'Si no lo pediste vos, no hace falta que hagas nada: tu contraseña sigue igual.'], boton: { texto: 'Elegir la contraseña', url } });

/** Manda lo pendiente. Si un mail falla, se anota y se reintenta la próxima vez; los demás salen igual. */
export async function mandarAvisos({ avisos, correo }: { avisos: Avisos; correo: Correo }, ajustes: Ajustes, sitio: string, ahora: number): Promise<number> {
  let mandados = 0;
  for (const a of await avisos.tomar()) {
    try {
      await correo.enviar(cartaDe(a, ajustes, sitio, ahora));
      await avisos.resultado(a.id);
      mandados++;
    } catch (e) { await avisos.resultado(a.id, e instanceof Error ? e.message : 'error'); }
  }
  return mandados;
}
