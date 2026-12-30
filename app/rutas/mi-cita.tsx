import { data, Form, Link, replace, useNavigation } from 'react-router';
import { aLas, diaDe, etiquetaDe, termina } from '../dominio/cita.ts';
import { Falla } from '../dominio/falla.ts';
import { enlaceWhatsApp } from '../dominio/pedido.ts';
import { duracion } from '../dominio/plazo.ts';
import { disponibilidad } from '../dominio/prenda.ts';
import { nombreDePila, saludo, sinViuda } from '../dominio/texto.ts';
import { anotar } from '../infraestructura/anotar.server.ts';
import { useAlDia } from '../presentacion/al-dia.ts';
import { Colgante, Escena, Sello, Tarjeton } from '../presentacion/componentes/escena.tsx';
import { FotoPrenda } from '../presentacion/componentes/foto.tsx';
import { abre, cierra, Hoja } from '../presentacion/componentes/hoja.tsx';
import { sinPerderLoEscrito, quedoVieja } from '../presentacion/sin-conexion.ts';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/mi-cita';

export async function loader({ params, context, request }: Route.LoaderArgs) {
  const v = visitaDe(context);
  const [cita, ajustes, cerrada] = await Promise.all([v.servicios.citas.ver(params.codigo), v.ajustes(), v.cerrada()]);
  if (!cita) throw new Response('No está', { status: 404 });
  // Con la tienda cerrada no se ve ninguna prenda, tampoco por acá, y otra cita se pide por WhatsApp.
  return { cita: cerrada ? { ...cita, prenda: null } : cita, cerrada, whatsapp: ajustes.whatsapp, direccion: ajustes.retiroDireccion, antes: new URL(request.url).searchParams.has('antes'), ahora: Date.now() };
}

/** Lo único que se hace desde acá: cancelarla. */
export async function action({ params, context }: Route.ActionArgs) {
  const { servicios: s, sitio } = visitaDe(context);
  try { await s.citas.cancelar(params.codigo); } catch (e) {
    if (e instanceof Falla && e.motivo === 'ya_paso') return data({ tipo: 'aviso' as const, aviso: 'Tu cita ya empezó. Si no podés venir, escribinos.' }, { status: 409 });
    if (e instanceof Falla && e.motivo === 'no_existe') throw new Response('No está', { status: 404 });
    throw e;
  }
  void s.mantenimiento(sitio).catch((e: unknown) => anotar('mails', e));
  return replace(`/cita/${params.codigo}`);
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos cancelarla. Revisá tu conexión y probá de nuevo.');

export const meta: Route.MetaFunction = () => [{ title: 'Tu cita · FRODA' }, { name: 'robots', content: 'noindex, nofollow' }];

export default function MiCita({ loaderData: d, actionData }: Route.ComponentProps) {
  const { cita: c, cerrada, whatsapp, direccion, antes, ahora } = d;
  const vieja = quedoVieja(d);
  const cancelando = useNavigation().state !== 'idle';
  const paso = termina(c.inicio, c.minutos) <= ahora;
  const sigue = !c.cancelo && !paso;
  useAlDia(sigue);
  const escribir = (texto: string) => whatsapp && enlaceWhatsApp(whatsapp, texto);
  if (!sigue) {
    const primera = c.cancelo === 'clienta' ? 'Cancelaste la cita.' : c.cancelo ? 'Tuvimos que cancelar tu cita.' : 'Esta cita ya pasó.';
    const segunda = cerrada || c.cancelo === 'equipo' ? 'Escribinos y buscamos otro día' : c.cancelo ? 'Cuando quieras, elegí otro día' : 'Cuando quieras, pedí otra';
    return (
      <Escena fondo="saten" clase="pedido-cabeza cita-cerrada" titulo="cita-t">
        <Tarjeton>
          <Sello />
          <h1 id="cita-t" className="titulo-escena">{primera} <em>{segunda}</em></h1>
          {!cerrada && <Link className="boton principal ancho-total" to="/cita">Elegir otro día</Link>}
          {whatsapp && <a className={`boton ${cerrada ? 'principal' : 'secundario'} ancho-total`} href={escribir('Hola, quiero coordinar otra cita.')}>Escribinos por WhatsApp</a>}
        </Tarjeton>
      </Escena>
    );
  }
  const { semana, numero, mes } = etiquetaDe(diaDe(c.inicio));
  const conNombre = saludo(c.nombre).startsWith('Hola, ¿') ? 'Te esperamos' : `Te esperamos, ${nombreDePila(c.nombre)}`;
  return (
    <div className="pedido">
      <Escena fondo="saten" clase="con-colgante cita-lista" titulo="cita-t">
        <Colgante>
          <h1 id="cita-t"><span className="cita-quien">{conNombre}</span> <span className="cita-semana">{semana}</span> <span className="cita-numero">{numero}</span> <span className="cita-mes">de {mes}</span> <span className="cita-hora">{aLas(c.inicio)}</span></h1>
          <p className="cita-donde">{direccion || '[DIRECCIÓN]'}</p>
          <Sello dibujar espera={0.25} />
        </Colgante>
      </Escena>
      <div className="pedido-cuerpo">
        {vieja && <p className="aviso" role="status">Sin conexión. Así estaba la última vez que la viste.</p>}
        {antes && <p className="aviso" role="status">Esta cita se guardó la primera vez que confirmaste. Si querías otro horario, cancelala acá abajo y elegí de nuevo.</p>}
        <section aria-labelledby="cita-antes">
          <h2 id="cita-antes" className="subtitulo">Antes de venir</h2>
          <p>Son {duracion(c.minutos)} para vos. Sumala a tu calendario o guardá este enlace: con él podés verla o cancelarla.</p>
          <a className="boton principal ancho-total" href={`/cita/${c.codigo}/calendario.ics`}>Sumar al calendario</a>
          {whatsapp && <a className="boton secundario ancho-total" href={escribir('Hola, les escribo por mi cita en el showroom.')}>Escribinos por WhatsApp</a>}
        </section>
        {c.prenda && (
          <section aria-labelledby="cita-prenda">
            <h2 id="cita-prenda" className="subtitulo">Para probarte</h2>
            <div className="resumen-linea"><FotoPrenda foto={c.prenda.fotos[0] ?? null} prenda={c.prenda} lugar="chica" adorno /><p><Link className="nombre-prenda" to={`/prendas/${c.prenda.slug}`}>{sinViuda(c.prenda.nombre)}</Link></p></div>
            <p className="suave">{disponibilidad(c.prenda) === 'disponible' ? 'Hoy está disponible. La cita no la reserva.' : 'Esta pieza ya no está disponible. Te preparamos otras con la misma idea.'}</p>
          </section>
        )}
        <section aria-labelledby="cita-no">
          <h2 id="cita-no" className="subtitulo">¿No podés venir?</h2>
          <p>Cancelala y ese horario queda para otra clienta.</p>
          <p><button className="texto-boton" {...abre('cancelar')}>Cancelar la cita</button></p>
          {actionData && 'aviso' in actionData && <p className="error" role="alert">{actionData.aviso}</p>}
        </section>
      </div>
      <Hoja id="cancelar" borde="inferior" nombre="Cancelar la cita" clase="sumada">
        <div className="hoja-cabeza"><p className="hoja-titulo">¿Cancelar la cita?</p></div>
        <p>Es para el {semana} {numero} de {mes} {aLas(c.inicio)}. {cerrada ? 'Si después querés otra, escribinos.' : 'Después podés pedir otra.'}</p>
        <div className="sumada-botones"><button className="boton principal" {...cierra('cancelar')}>Conservarla</button><Form method="post" onSubmit={() => (document.getElementById('cancelar') as HTMLDialogElement).close()}><button type="submit" className="boton secundario ancho-total" aria-busy={cancelando}>Cancelarla</button></Form></div>
      </Hoja>
    </div>
  );
}
