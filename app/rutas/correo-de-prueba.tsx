import { Link } from 'react-router';
import { fechaYHora } from '../dominio/plazo.ts';
import { quienEntra, visitaDe } from '../visita.server.ts';
import type { Route } from './+types/correo-de-prueba';

/** Los mails que se habrían mandado. Existe solo en el modo local. */
export async function loader({ context }: Route.LoaderArgs) {
  const { prueba } = visitaDe(context).servicios;
  if (!prueba) throw new Response('No está', { status: 404 });
  if (!prueba.equipo) await quienEntra(context, '/prueba/correo'); // Con datos reales, ahí hay enlaces para entrar a cuentas de verdad.
  return { cartas: prueba.bandeja() };
}
export const meta: Route.MetaFunction = () => [{ title: 'Mails de prueba · FRODA' }];

export default function Correo({ loaderData: { cartas } }: Route.ComponentProps) {
  return (
    <div className="pagina angosta formulario">
      <h1 className="titulo">Mails de prueba</h1>
      <p className="suave">La tienda de prueba no manda mails: los deja acá para que los puedas leer. Se borran al apagarla.</p>
      {cartas.length === 0 && <p>Todavía no hay ninguno.</p>}
      {cartas.map((c, i) => (
        <article key={c.cuando + i} className="carta aviso">
          <p className="suave">Para {c.para}&nbsp;· {fechaYHora(c.cuando)}</p>
          <h2 className="subtitulo">{c.asunto}</h2>
          <p className="fuerte">{c.titulo}</p>
          {c.parrafos.map((p, k) => <p key={k} className="renglones">{p}</p>)}
          {c.boton && <p><Link className="boton principal" to={new URL(c.boton.url).pathname + new URL(c.boton.url).search}>{c.boton.texto}</Link></p>}
        </article>
      ))}
    </div>
  );
}
