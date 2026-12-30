import { Link, redirect, useRouteLoaderData } from 'react-router';
import { enlaceWhatsApp } from '../dominio/pedido.ts';
import { CambioDePagina } from '../presentacion/componentes/hoja.tsx';
import { Logotipo } from '../presentacion/componentes/logo.tsx';
import type { loader as raiz } from '../root.tsx';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/pronto';

/** La tapa de la tienda cerrada (R42): el cartel de la puerta. El equipo también la puede mirar. */
export async function loader({ context }: Route.LoaderArgs) {
  if ((await visitaDe(context).ajustes()).abierta) throw redirect('/');
  return null;
}
const DESCRIPCION = 'Indumentaria femenina curada. Estamos armando la tienda.';
export const meta: Route.MetaFunction = () => [
  { title: 'FRODA · Indumentaria femenina' }, { name: 'description', content: DESCRIPCION },
  { property: 'og:title', content: 'FRODA' }, { property: 'og:description', content: DESCRIPCION }, { property: 'og:type', content: 'website' },
];

export default function Pronto() {
  const { whatsapp, instagram, rol } = useRouteLoaderData<typeof raiz>('root')!;
  return (
    <main id="contenido" tabIndex={-1} className="escena saten con-colgante pronto">
      <CambioDePagina ruta="/pronto" />
      <div className="colgante">
        <span className="hilo" aria-hidden="true" />
        <div className="colgante-papel">
          <span className="ojal" aria-hidden="true" />
          <p className="pronto-logo"><Logotipo dibujar /></p>
          <h1 className="titulo-escena">Estamos armando la tienda, <em>prenda por prenda</em></h1>
          <p>Mientras tanto, escribinos y te ayudamos a elegir.</p>
          {whatsapp && <a className="boton principal ancho-total" href={enlaceWhatsApp(whatsapp, 'Hola, les escribo desde la página.')}>Escribinos por WhatsApp</a>}
          {instagram && <a className="boton secundario ancho-total" href={`https://www.instagram.com/${instagram}/`}>Ver el Instagram</a>}
        </div>
      </div>
      <p className="pronto-equipo sobre-bordo"><Link className="texto-boton" to={rol ? '/panel' : '/cuenta/entrar?volver=/panel'}>{rol ? 'Ir al panel' : 'Entrar'}</Link></p>
    </main>
  );
}
