import { Link, useRouteLoaderData } from 'react-router';
import { armarPortada } from '../aplicacion/portada.ts';
import { mostrarPrecio } from '../dominio/dinero.ts';
import { urlDePrevia } from '../dominio/foto.ts';
import { enlaceWhatsApp } from '../dominio/pedido.ts';
import { sinViuda } from '../dominio/texto.ts';
import { Colgante, Copia, Escena, Sello, Tarjeton } from '../presentacion/componentes/escena.tsx';
import { FotoPrenda } from '../presentacion/componentes/foto.tsx';
import { IconoFlecha } from '../presentacion/componentes/iconos.tsx';
import { Grilla, Rubros } from '../presentacion/componentes/tarjeta.tsx';
import type { loader as raiz } from '../root.tsx';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/portada';
import type { loader as tienda } from './tienda.tsx';

export async function loader({ context }: Route.LoaderArgs) {
  const { servicios: s, sitio, ajustes } = visitaDe(context);
  const { retiro, retiroDireccion, retiroHorario, citas } = await ajustes();
  return { ...(await armarPortada(s.inventario)), showroom: retiro || citas ? { retiroDireccion, retiroHorario, citas } : null, sitio };
}

const DESCRIPCION = 'Indumentaria femenina curada. Piezas casi únicas y el look armado con vos.';
export const meta: Route.MetaFunction = ({ loaderData: d }) => [
  { title: 'FRODA · Indumentaria femenina' }, { name: 'description', content: DESCRIPCION },
  { property: 'og:title', content: 'FRODA' }, { property: 'og:description', content: DESCRIPCION }, { property: 'og:type', content: 'website' },
  ...(d?.heroe ? [{ property: 'og:image', content: d.sitio + urlDePrevia(d.heroe.foto) }] : []),
];

export default function Portada({ loaderData: { heroe, prendas, cuantas, look, impresa, showroom } }: Route.ComponentProps) {
  const { whatsapp } = useRouteLoaderData<typeof raiz>('root')!;
  const { rubros } = useRouteLoaderData<typeof tienda>('rutas/tienda')!;
  return (
    <>
      <section className="portada">
        {heroe && (
          <div className="portada-fotos">
            <Link to={`/prendas/${heroe.prenda.slug}`} aria-label={heroe.prenda.nombre}><FotoPrenda foto={heroe.foto} prenda={heroe.prenda} lugar="entera" prioridad /></Link>
            {heroe.otra && <Link to={`/prendas/${heroe.otra.prenda.slug}`} className="solo-ancho" aria-label={`${heroe.otra.prenda.nombre}, otra foto`}><FotoPrenda foto={heroe.otra.foto} prenda={heroe.otra.prenda} lugar="entera" /></Link>}
          </div>
        )}
        <div className="portada-texto ancho">
          <h1>Piezas casi únicas, <em>y el look armado con vos</em></h1>
          <Link to="/prendas" prefetch="intent" className="ir" aria-label="Ver la selección"><span>Ver la selección</span><IconoFlecha /></Link>
        </div>
      </section>

      <Rubros rubros={rubros} enlace={(t) => `/prendas?tipo=${encodeURIComponent(t ?? '')}`} />

      {prendas.length > 0 && (
        <section className="seccion" aria-labelledby="ultimo">
          <div className="cabeza ancho"><h2 id="ultimo" className="titulo">Lo último que elegimos <em>en Buenos Aires</em></h2></div>
          <Grilla prendas={prendas} corta />
          <p className="tras-grilla ancho"><Link to="/prendas" className="boton secundario ancho-total">Ver {cuantas > prendas.length ? `las ${cuantas} prendas` : 'toda la selección'}</Link></p>
        </section>
      )}

      {showroom && (
        <Escena fondo="saten" id="showroom" titulo="titulo-showroom" clase="con-colgante">
          <Colgante>
            {showroom.citas ? (
              <>
                <h2 id="titulo-showroom" className="titulo-escena">Una cita <em>con nosotras</em></h2>
                <p>Elegí el día y la hora, y armamos el look con vos en el showroom.</p>
                <p className="fuerte">{showroom.retiroDireccion || '[DIRECCIÓN]'}</p>
                <Link className="boton principal ancho-total" to="/cita">Pedir una cita</Link>
              </>
            ) : (
              <>
                <h2 id="titulo-showroom" className="titulo-escena">Vení a probarte <em>al showroom</em></h2>
                <p>También podés retirar ahí lo que compraste por acá.</p>
                <p className="colgante-datos"><span className="fuerte">{showroom.retiroDireccion || '[DIRECCIÓN]'}</span><br />{showroom.retiroHorario || '[HORARIO]'}</p>
              </>
            )}
          </Colgante>
        </Escena>
      )}

      {look && (
        <section className="look" aria-labelledby="look">
          <FotoPrenda foto={look.foto} prenda={look.prendas[0]!} lugar="entera" descubrir />
          <div className="look-lista ancho">
            <h2 id="look" className="titulo">El look completo, <em>ya resuelto</em></h2>
            <ul>
              {look.prendas.map((p) => <li key={p.id} className="renglon"><h3><Link to={`/prendas/${p.slug}`} prefetch="intent">{sinViuda(p.nombre)}</Link></h3><p className="precio">{mostrarPrecio(p.precio)}</p></li>)}
            </ul>
          </div>
        </section>
      )}

      <Escena fondo="lino-rosa" titulo="amiga" clase="con-copia">
        {impresa && <Copia foto={impresa.foto} prenda={impresa.prenda} />}
        <Tarjeton>
          <Sello />
          <h2 id="amiga" className="titulo-escena">Una amiga <em>con buen ojo</em></h2>
          <p>¿Dudás con el talle, el color o con qué ponértela? Escribinos y te damos una opinión honesta. Después, vos elegís.</p>
          {whatsapp && <a className="boton principal" href={enlaceWhatsApp(whatsapp, 'Hola, quiero que me ayuden a elegir.')}>Escribinos por WhatsApp</a>}
        </Tarjeton>
      </Escena>
    </>
  );
}
