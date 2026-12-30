import { Link } from 'react-router';
import { enlaceWhatsApp } from '../dominio/pedido.ts';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/consultas';

export async function loader({ context }: Route.LoaderArgs) {
  const { whatsapp, atencionArea, atencionHorario, atencionMail } = await visitaDe(context).ajustes();
  return { whatsapp, atencionArea, atencionHorario, atencionMail };
}
export const meta: Route.MetaFunction = () => [{ title: 'Consultas y reclamos · FRODA' }];

export default function Consultas({ loaderData: a }: Route.ComponentProps) {
  return (
    <div className="pagina texto">
      <h1 className="titulo">Consultas y reclamos</h1>
      <p className="bajada">Escribinos y lo vemos.</p>
      {a.whatsapp && <p><a className="boton principal" href={enlaceWhatsApp(a.whatsapp, 'Hola, tengo una consulta.')}>Escribinos por WhatsApp</a></p>}
      <dl className="ficha-datos-contacto">
        <div><dt>WhatsApp</dt><dd>{a.whatsapp ? a.whatsapp.replace(/^549(\d{4})(\d{6})$/, '+54 9 $1 $2') : '[TELÉFONO]'}</dd></div>
        <div><dt>Mail</dt><dd>{a.atencionMail ? <a className="enlace" href={`mailto:${a.atencionMail}`}>{a.atencionMail}</a> : '[MAIL DE ATENCIÓN]'}</dd></div>
        <div><dt>Quién responde</dt><dd>{a.atencionArea || '[ÁREA RESPONSABLE]'}</dd></div>
        <div><dt>Horario</dt><dd>{a.atencionHorario || '[HORARIO DE ATENCIÓN]'}</dd></div>
      </dl>
      <h2 className="subtitulo">Si te arrepentiste de una compra</h2>
      <p>Usá el <Link className="enlace" to="/arrepentimiento">botón de arrepentimiento</Link>.</p>
      <h2 className="subtitulo">Si no pudimos resolverlo</h2>
      <p>Podés hacer el reclamo en la <a className="enlace" href="https://www.argentina.gob.ar/economia/industria-y-comercio/defensadelconsumidor">página de Defensa del Consumidor</a>.</p>
    </div>
  );
}
