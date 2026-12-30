import { randomUUID } from 'node:crypto';
import { useRef, useState } from 'react';
import { data, Form, Link, redirect, useNavigation, useSearchParams, type ShouldRevalidateFunction } from 'react-router';
import { leerPedidoDeCita } from '../aplicacion/leer-cita.ts';
import { esId } from '../dominio/bolsa.ts';
import { aLas } from '../dominio/cita.ts';
import { Falla } from '../dominio/falla.ts';
import { enlaceWhatsApp } from '../dominio/pedido.ts';
import { cualDia, duracion, hoy } from '../dominio/plazo.ts';
import { disponibilidad, resumir } from '../dominio/prenda.ts';
import { sinViuda } from '../dominio/texto.ts';
import { anotar } from '../infraestructura/anotar.server.ts';
import { useAlDia } from '../presentacion/al-dia.ts';
import { Campo, useErrores } from '../presentacion/componentes/campos.tsx';
import { Escena, Vacio } from '../presentacion/componentes/escena.tsx';
import { FotoPrenda } from '../presentacion/componentes/foto.tsx';
import { diaElegido, Dias, Horas } from '../presentacion/componentes/horario.tsx';
import { siCambio, sinPerderLoEscrito, quedoVieja } from '../presentacion/sin-conexion.ts';
import { useLoYaEscrito } from '../presentacion/temprano.ts';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/cita';

export async function loader({ context, request }: Route.LoaderArgs) {
  const { servicios: s, persona, ajustes: leerAjustes } = visitaDe(context);
  const slug = new URL(request.url).searchParams.get('prenda');
  const [libres, ajustes, yo, ficha] = await Promise.all([s.citas.libres(), leerAjustes(), persona(), slug ? s.inventario.ficha(slug.slice(0, 80)) : null]);
  const perfil = yo ? await s.cuenta(yo.id).perfil() : null;
  const { modoPrueba, whatsapp, retiroDireccion: direccion } = ajustes;
  return { ...libres, prenda: ficha && disponibilidad(ficha) === 'disponible' ? resumir(ficha) : null, modoPrueba, whatsapp, direccion, nombre: perfil?.nombre ?? '', telefono: perfil?.telefono ?? '', intento: randomUUID(), ahora: Date.now() };
}
/** Pasar de un día a otro no vuelve a pedir nada: los horarios de todos ya están. */
export const shouldRevalidate: ShouldRevalidateFunction = (a) => {
  const sinDia = (u: URL) => { const q = new URLSearchParams(u.search); q.delete('dia'); return `${u.pathname}?${q}`; };
  return siCambio(a) && (!!a.formMethod || a.currentUrl.href === a.nextUrl.href || sinDia(a.currentUrl) !== sinDia(a.nextUrl));
};

type Respuesta = { tipo: 'errores'; errores: Record<string, string> } | { tipo: 'aviso'; aviso: string };
const AVISOS: Record<string, string> = {
  demasiadas_citas: 'Con ese teléfono ya hay otras citas pedidas. Escribinos y coordinamos esta.',
  demasiadas_desde_ahi: 'Recibimos muchos pedidos seguidos desde tu conexión. Esperá un rato o escribinos.',
};
export async function action({ context, request }: Route.ActionArgs) {
  const { servicios: s, conexion, persona, sitio } = visitaDe(context);
  const f = await request.formData();
  const r = leerPedidoDeCita((k) => String(f.get(k) ?? ''));
  if ('errores' in r) return data<Respuesta>({ tipo: 'errores', errores: r.errores }, { status: 422 });
  if (!esId(r.cita.intento)) return data<Respuesta>({ tipo: 'aviso', aviso: 'No pudimos guardar la cita. Volvé a cargar la página y probá de nuevo.' }, { status: 409 });
  if (!(await s.tienda.permitido(`cita:${conexion}`, 30, 3600))) return data<Respuesta>({ tipo: 'aviso', aviso: AVISOS.demasiadas_desde_ahi! }, { status: 429 });
  let hecha: { codigo: string; distinta: boolean };
  try { hecha = await s.citas.pedir({ ...r.cita, clienta: (await persona())?.id ?? null, conexion }); } catch (e) {
    if (e instanceof Falla && e.motivo === 'hora_tomada') return data<Respuesta>({ tipo: 'errores', errores: { inicio: 'Esa hora se acaba de ocupar. Elegí otra.' } }, { status: 409 });
    if (e instanceof Falla && AVISOS[e.motivo]) return data<Respuesta>({ tipo: 'aviso', aviso: AVISOS[e.motivo]! }, { status: 409 });
    throw e;
  }
  void s.mantenimiento(sitio).catch((e: unknown) => anotar('mails', e));
  throw redirect(`/cita/${hecha.codigo}${hecha.distinta ? '?antes=si' : ''}`);
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos guardar la cita. Revisá tu conexión y probá de nuevo: lo que escribiste sigue acá.');

const DESCRIPCION = 'Elegí el día y la hora. Te esperamos en el showroom y armamos el look con vos.';
export const meta: Route.MetaFunction = () => [{ title: 'Una cita con nosotras · FRODA' }, { name: 'description', content: DESCRIPCION }, { property: 'og:title', content: 'Una cita con nosotras' }, { property: 'og:description', content: DESCRIPCION }];

export default function Cita({ loaderData: d, actionData }: Route.ComponentProps) {
  const vieja = quedoVieja(d);
  useAlDia();
  if (d.dias.length) return <Pedir d={d} r={actionData} vieja={vieja} />;
  const abierta = d.minutos !== null;
  return (
    <Vacio titulo={<>Una cita <em>con nosotras</em></>}>
      <p>{abierta ? 'Por ahora no quedan horarios libres. Escribinos y buscamos uno.' : 'Todavía no abrimos la agenda de la web. Escribinos y lo coordinamos por WhatsApp.'}</p>
      {d.whatsapp && <a className="boton principal ancho-total" href={enlaceWhatsApp(d.whatsapp, 'Hola, quiero pedir una cita en el showroom.')}>Escribinos por WhatsApp</a>}
    </Vacio>
  );
}

function Pedir({ d, r, vieja }: { d: Route.ComponentProps['loaderData']; r: Route.ComponentProps['actionData']; vieja: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  const [q] = useSearchParams();
  const enviando = useNavigation().formAction?.startsWith('/cita') ?? false;
  const [intento] = useState(d.intento); // El mismo mientras dure: si se toca dos veces, es una sola cita.
  const { dia, horas } = diaElegido(d.dias, q.get('dia'))!;
  const [tocada, setTocada] = useState('');
  const inicio = horas.includes(tocada) ? tocada : '';
  // Lo que falta se marca en el momento, sin esperar al servidor. Cuando llega una respuesta nueva, vale la respuesta.
  const [falta, setFalta] = useState<{ antesDe: unknown; errores: Record<string, string> }>();
  const { errores, alCorregir } = useErrores(form, falta && falta.antesDe === r ? falta.errores : r?.tipo === 'errores' ? r.errores : undefined);
  useLoYaEscrito(form, (f) => { if (f.get('inicio')) setTocada(String(f.get('inicio'))); });
  const hoyEs = hoy(d.ahora);
  const con = (k: string, v: string) => { const n = new URLSearchParams(q); n.set(k, v); return `?${n}`; };

  return (
    <>
      <Escena fondo="lino-arena" clase="cita-cabeza" titulo="cita-titulo">
        <h1 id="cita-titulo" className="titulo-escena">Una cita <em>con nosotras</em></h1>
        <p>{DESCRIPCION}{d.modoPrueba && ' Estos horarios son de prueba: los reales los carga el equipo.'}</p>
        <Dias dias={d.dias} dia={dia} a={(x) => con('dia', x)} />
      </Escena>
      <div className="pagina compra cita">
        <Form ref={form} method="post" noValidate onChange={alCorregir}
          onSubmit={(e) => { const f = new FormData(e.currentTarget); const x = leerPedidoDeCita((k) => String(f.get(k) ?? '')); if (enviando) e.preventDefault(); else { if ('errores' in x) e.preventDefault(); setFalta({ antesDe: r, errores: 'errores' in x ? x.errores : {} }); } }}>
          <input type="hidden" name="intento" value={intento} />
          {d.prenda && <input type="hidden" name="prenda" value={d.prenda.slug} />}
          <div className="compra-pasos">
            <Horas dia={dia} horas={horas} hoy={hoyEs} elegida={inicio} alElegir={setTocada} error={errores.inicio} />
            <section aria-labelledby="cita-datos">
              <h2 id="cita-datos" className="subtitulo">Tus datos</h2>
              <div className="grupo">
                <Campo nombre="nombre" rotulo="Nombre" autoComplete="name" autoCapitalize="words" maxLength={80} defaultValue={d.nombre} error={errores.nombre} />
                <Campo nombre="telefono" rotulo="WhatsApp" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} defaultValue={d.telefono} error={errores.telefono} ayuda="Con característica. Lo usamos solo por esta cita." />
                <Campo como="textarea" nombre="mensaje" rotulo="¿Qué estás buscando?" opcional rows={3} maxLength={300} ayuda="Una prenda, un color, una ocasión. Así lo preparamos antes de que llegues." />
              </div>
            </section>
          </div>
          <section className="compra-resumen" aria-labelledby="cita-resumen">
            <h2 id="cita-resumen" className="subtitulo">Tu cita</h2>
            <div aria-live="polite">{inicio
              ? <p className="cita-elegida"><span className="fuerte">{cualDia(dia, hoyEs)}, {aLas(inicio)}</span><span>Dura {duracion(d.minutos!)}. {d.direccion || '[DIRECCIÓN]'}</span></p>
              : <p>Elegí una hora y te la guardamos.</p>}</div>
            {d.prenda && (
              <div>
                <div className="resumen-linea"><FotoPrenda foto={d.prenda.foto} prenda={d.prenda} lugar="chica" adorno /><p><span className="suave">Para probarte</span><Link className="nombre-prenda" to={`/prendas/${d.prenda.slug}`}>{sinViuda(d.prenda.nombre)}</Link></p></div>
                <p className="suave">La cita no la reserva. Si querés asegurártela, sumala a tu bolsa.</p>
              </div>
            )}
            <div role="alert">{r?.tipo === 'aviso' && <p className="error">{r.aviso}</p>}</div>
            {vieja && <p className="suave" role="status">Sin conexión: puede que algún horario ya no esté libre.</p>}
            <button type="submit" className="boton principal ancho-total" aria-busy={enviando}>{enviando ? 'Confirmando' : 'Confirmar la cita'}</button>
            <p className="suave">Usamos tus datos solo para esta cita. <Link className="enlace" to="/privacidad">Cómo los cuidamos</Link>.</p>
          </section>
        </Form>
      </div>
    </>
  );
}
