import { Link, useRouteLoaderData } from 'react-router';
import { mostrarPrecio } from '../dominio/dinero.ts';
import { minutosDeReserva } from '../dominio/entrega.ts';
import { enlaceWhatsApp } from '../dominio/pedido.ts';
import { duracion } from '../dominio/plazo.ts';
import type { loader as raiz } from '../root.tsx';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/como-comprar';

export const loader = async ({ context }: Route.LoaderArgs) => ({ a: await visitaDe(context).ajustes() });
export const meta: Route.MetaFunction = () => [{ title: 'Cómo comprar · FRODA' }, { name: 'description', content: 'Cómo comprar, pagar, recibir y cambiar en FRODA.' }];

export default function ComoComprar({ loaderData: { a } }: Route.ComponentProps) {
  const { conMails } = useRouteLoaderData<typeof raiz>('root')!;
  return (
    <div className="pagina texto">
      <h1 className="titulo">Cómo comprar</h1>
      <ol className="pasos-compra">
        <li><h2 className="subtitulo">Elegís</h2><p>Sumá a la bolsa lo que te guste. De la mayoría de los modelos hay una sola unidad.</p></li>
        <li><h2 className="subtitulo">Confirmás</h2><p>Dejás tus datos y elegís cómo recibirla. Desde ese momento te la guardamos {duracion(minutosDeReserva(a, 'transferencia'))}. No hace falta crear una cuenta.</p></li>
        <li><h2 className="subtitulo">Pagás</h2><p>{a.transferencia && 'Te mostramos los datos para transferir y nos mandás el comprobante por WhatsApp.'}{a.efectivo && ' Si la retirás en el showroom, también podés pagar en efectivo.'}</p></li>
        <li><h2 className="subtitulo">La recibís</h2><p>{conMails ? 'Te avisamos por mail cuando recibimos el pago y cuando sale o está lista para retirar.' : 'En la página de tu pedido ves cuándo recibimos el pago y cuándo sale o está lista para retirar.'}</p></li>
      </ol>

      <h2 className="subtitulo" id="entrega">Envío y retiro</h2>
      {a.zonas.map((z) => <p key={z.id}>{z.nombre}: {mostrarPrecio(z.precio)}. {z.plazo}</p>)}
      {a.coordinar && <p>También coordinamos el envío con vos por WhatsApp.</p>}
      {a.retiro && <p>Retiro en el showroom, sin costo: {a.retiroDireccion || '[DIRECCIÓN]'}. {a.retiroHorario || '[HORARIO]'}</p>}

      <h2 className="subtitulo">Talles y color</h2>
      <p>Si dudás, escribinos: te pasamos las medidas de esa prenda y más fotos.</p>
      {a.whatsapp && <p><a className="boton secundario" href={enlaceWhatsApp(a.whatsapp, 'Hola, tengo una duda con un talle.')}>Preguntar por WhatsApp</a></p>}

      {a.citas && <><h2 className="subtitulo">Probártela antes</h2><p>Elegís el día y la hora, y te esperamos en el showroom: {a.retiroDireccion || '[DIRECCIÓN]'}. La cita no reserva la prenda: si querés asegurártela, confirmá la compra.</p><p><Link className="boton secundario" to="/cita">Pedir una cita</Link></p></>}

      <h2 className="subtitulo">Cambios</h2>
      <p>{a.cambiosTexto || '[POLÍTICA DE CAMBIOS]'} <Link className="enlace" to="/cambios">Más sobre cambios y devoluciones</Link>.</p>
    </div>
  );
}
