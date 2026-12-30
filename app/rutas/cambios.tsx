import { Link } from 'react-router';
import { enlaceWhatsApp } from '../dominio/pedido.ts';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/cambios';

export async function loader({ context }: Route.LoaderArgs) {
  const { cambiosTexto, whatsapp } = await visitaDe(context).ajustes();
  return { cambiosTexto, whatsapp };
}
export const meta: Route.MetaFunction = () => [{ title: 'Cambios y devoluciones · FRODA' }];

export default function Cambios({ loaderData: { cambiosTexto, whatsapp } }: Route.ComponentProps) {
  return (
    <div className="pagina texto">
      <h1 className="titulo">Cambios y devoluciones</h1>
      <h2 className="subtitulo">Si la querés cambiar</h2>
      <p className="renglones">{cambiosTexto || '[POLÍTICA DE CAMBIOS]'}</p>
      {whatsapp && <p><a className="boton principal" href={enlaceWhatsApp(whatsapp, 'Hola, quiero hacer un cambio.')}>Pedir un cambio por WhatsApp</a></p>}
      <h2 className="subtitulo">Si te arrepentiste</h2>
      <p>En una compra a distancia tenés 10 días corridos desde que recibís la prenda para devolverla, sin dar explicaciones. Pedilo desde el <Link className="enlace" to="/arrepentimiento">botón de arrepentimiento</Link> y te damos un código en el momento.</p>
      <p>[CÓMO SE DEVUELVE EL DINERO Y QUIÉN PAGA EL ENVÍO DE VUELTA]</p>
    </div>
  );
}
