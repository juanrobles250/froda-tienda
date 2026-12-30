import { useRef, useState } from 'react';
import { data, Form, Link, redirect, useNavigation, useRouteLoaderData } from 'react-router';
import { mostrarPrecio } from '../dominio/dinero.ts';
import { enlaceWhatsApp, NOMBRE_ESTADO, recorrido, textoComprobante, type Estado } from '../dominio/pedido.ts';
import { hasta } from '../dominio/plazo.ts';
import { nombreTalle } from '../dominio/prenda.ts';
import { nombreDePila, sinViuda } from '../dominio/texto.ts';
import type { PedidoVisto } from '../aplicacion/puertos.ts';
import { useAlDia } from '../presentacion/al-dia.ts';
import { FotoPrenda } from '../presentacion/componentes/foto.tsx';
import { Sello, Tarjeton } from '../presentacion/componentes/escena.tsx';
import { quedoVieja, sinPerderLoEscrito } from '../presentacion/sin-conexion.ts';
import type { loader as raiz } from '../root.tsx';
import { exigirPersona, visitaDe } from '../visita.server.ts';
import type { Route } from './+types/pedido';

export async function loader({ params, context, request }: Route.LoaderArgs) {
  const { servicios: s, persona, bolsa, ajustes: leerAjustes } = visitaDe(context);
  const yo = await persona();
  const pedido = await s.pedidos.ver(params.codigo, yo?.mail);
  if (!pedido) throw new Response('No está', { status: 404 });
  const [ajustes, datos] = await Promise.all([leerAjustes(), pedido.estado === 'reservado' && pedido.pago === 'transferencia' ? s.pedidos.datosParaPagar(params.codigo) : null]);
  const ahora = Date.now();
  return data({
    pedido, datos, conSesion: !!yo, whatsapp: ajustes.whatsapp, retiro: { direccion: ajustes.retiroDireccion, horario: ajustes.retiroHorario },
    antes: new URL(request.url).searchParams.has('antes'), enLaBolsa: bolsa.length > 0, plazo: pedido.venceEn && hasta(pedido.venceEn, ahora), recien: ahora - new Date(pedido.creadoEn).getTime() < 90_000,
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}


/** Suma a la cuenta un pedido hecho como invitada. */
export async function action({ params, context }: Route.ActionArgs) {
  const { id } = await exigirPersona(context, `/pedido/${params.codigo}`);
  await visitaDe(context).servicios.cuenta(id).vincular(params.codigo);
  return redirect(`/pedido/${params.codigo}`);
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos sumarlo. Revisá tu conexión y probá de nuevo.');

export const meta: Route.MetaFunction = ({ loaderData: d }) => [{ title: d ? `Pedido ${d.pedido.numero} · FRODA` : 'FRODA' }, { name: 'robots', content: 'noindex, nofollow' }];

/** El título de cada momento, siempre con la segunda línea en cursiva. */
function titulo(p: PedidoVisto, plazo: string | null): [string, string] {
  const varias = p.prendas.length > 1;
  const textos: Record<Estado, [string, string]> = {
    reservado: [`Gracias, ${nombreDePila(p.nombre)}.`, `${varias ? 'Tus prendas están reservadas' : 'Tu prenda está reservada'}${plazo ? ` hasta ${plazo}` : ''}`],
    pagado: ['Recibimos tu pago.', 'Ya estamos preparando tu pedido'],
    preparado: ['Tu pedido está preparado.', p.entrega === 'retiro' ? 'Te avisamos cuando puedas retirarlo' : 'Te avisamos cuando salga'],
    enviado: ['Tu pedido salió.', 'Está en camino'],
    listo: ['Ya está.', 'Podés pasar a buscarlo'],
    entregado: ['Entregado.', 'Que lo disfrutes'],
    vencido: ['La reserva venció.', `${varias ? 'Las prendas volvieron' : 'La prenda volvió'} a la selección`],
    cancelado: ['Este pedido se canceló.', 'Si tenés dudas, escribinos'],
  };
  return textos[p.estado];
}

export default function Pedido({ loaderData, actionData }: Route.ComponentProps) {
  const { pedido: p, datos, conSesion, antes, enLaBolsa, whatsapp, retiro, plazo, recien } = loaderData;
  const vieja = quedoVieja(loaderData);
  const { conMails } = useRouteLoaderData<typeof raiz>('root')!;
  const [primera, segunda] = titulo(p, plazo);
  const espera = p.estado === 'reservado';
  const sumandolo = useNavigation().formMethod === 'POST';
  const [pagado, aFavor] = [(p.total ?? 0) - (p.saldo ?? 0), Math.max(0, -(p.saldo ?? 0))];
  const escribir = whatsapp ? enlaceWhatsApp(whatsapp, `Hola, les escribo por el pedido ${p.numero}.`) : '';
  useAlDia(!['entregado', 'cancelado', 'vencido'].includes(p.estado));
  return (
    <div className="pedido">
      <div className="escena saten pedido-cabeza" role="status">
        <Tarjeton>
          <Sello dibujar={recien && espera} espera={0.2} />
          <h1 className="titulo-escena">{primera} <em>{segunda}</em></h1>
          <p>Pedido {p.numero}{vieja && ' · Sin conexión'}</p>
        </Tarjeton>
      </div>

      <div className="pedido-cuerpo">
        {espera && antes && (
          <p className="aviso" role="status">
            Este pedido se guardó la primera vez que confirmaste. Si después cambiaste algo, {whatsapp ? <a className="enlace" href={enlaceWhatsApp(whatsapp, `Hola, quiero corregir un dato del pedido ${p.numero}.`)}>escribinos</a> : 'escribinos'} y lo corregimos.{enLaBolsa && <> Lo que sumaste después sigue en <Link className="enlace" to="/bolsa">tu bolsa</Link>.</>}
          </p>
        )}
        {espera && p.pago === 'transferencia' && (
          <section aria-labelledby="p-pagar">
            <h2 id="p-pagar" className="subtitulo">Cómo pagar</h2>
            <p>{pagado > 0 && <>Ya recibimos <span className="precio">{mostrarPrecio(pagado)}</span>. </>}Transferí <strong className="precio">{mostrarPrecio(p.saldo)}</strong> y mandanos el comprobante.{p.entrega === 'coordinar' && p.envio === null && ' El envío lo coordinamos después.'}</p>
            <DatosParaPagar texto={datos || '[DATOS PARA TRANSFERIR]'} />
            {whatsapp && <a className="boton principal ancho-total" href={enlaceWhatsApp(whatsapp, textoComprobante(p.numero))}>Mandar el comprobante</a>}
            <p className="suave">Se abre WhatsApp con tu número de pedido ya escrito.</p>
          </section>
        )}
        {espera && p.pago === 'efectivo' && (
          <section aria-labelledby="p-pagar">
            <h2 id="p-pagar" className="subtitulo">Cómo seguir</h2>
            <p>{pagado > 0 && <>Ya recibimos <span className="precio">{mostrarPrecio(pagado)}</span>. </>}Escribinos para coordinar cuándo pasás. Pagás {pagado > 0 && 'el resto '}{p.prendas.length > 1 ? 'cuando las retirás' : 'cuando la retirás'}.</p>
            {whatsapp && <a className="boton principal ancho-total" href={enlaceWhatsApp(whatsapp, `Hola, hice el pedido ${p.numero} en la tienda y quiero coordinar cuándo paso a retirarlo.`)}>Coordinar por WhatsApp</a>}
          </section>
        )}
        {aFavor > 0 && <p className="aviso">{p.estado === 'vencido' ? <>Tu pago de <strong className="precio">{mostrarPrecio(aFavor)}</strong> llegó cuando la reserva ya había vencido.</> : <>Tenés <strong className="precio">{mostrarPrecio(aFavor)}</strong> a favor.</>} {whatsapp ? <a className="enlace" href={escribir}>Escribinos</a> : 'Escribinos'} y lo resolvemos.</p>}
        {p.estado === 'vencido' && (
          <section>
            {aFavor === 0 && <p className="bajada">Si todavía {p.prendas.length > 1 ? 'las querés, podés pedirlas' : 'la querés, podés pedirla'} de nuevo. Si ya transferiste, escribinos y lo resolvemos.</p>}
            {/* Con plata a favor, lo primero es resolver eso. */}
            {whatsapp && aFavor > 0 && <a className="boton principal ancho-total" href={escribir}>Escribinos por WhatsApp</a>}
            <Link className={`boton ${whatsapp && aFavor > 0 ? 'secundario' : 'principal'} ancho-total`} to="/prendas">Ver la selección</Link>
            {whatsapp && aFavor === 0 && <a className="boton secundario ancho-total" href={escribir}>Escribinos por WhatsApp</a>}
          </section>
        )}

        {!['vencido', 'cancelado'].includes(p.estado) && (
          <section aria-labelledby="p-sigue">
            <h2 id="p-sigue" className="subtitulo">Cómo sigue</h2>
            <ol className="recorrido">
              {recorrido(p.entrega).map((e, i, todos) => {
                const va = todos.indexOf(p.estado);
                return <li key={e} className={i < va ? 'hecho' : i === va ? 'ahora' : undefined} aria-current={i === va ? 'step' : undefined}>{NOMBRE_ESTADO[e]}{i < va && <span className="oculto">, listo</span>}</li>;
              })}
            </ol>
          </section>
        )}

        <section aria-labelledby="p-prendas">
          <h2 id="p-prendas" className="subtitulo">{p.prendas.length > 1 ? 'Tus prendas' : 'Tu prenda'}</h2>
          <ul>
            {p.prendas.map((x, i) => (
              <li key={i} className="resumen-linea">
                <FotoPrenda foto={x.foto} prenda={x} lugar="chica" adorno />
                <p>{x.slug ? <Link className="nombre-prenda" to={`/prendas/${x.slug}`}>{sinViuda(x.nombre)}</Link> : <span className="nombre-prenda">{sinViuda(x.nombre)}</span>}<span className="suave">Talle {nombreTalle(x.talle)}{x.devuelta && '\u00A0· Devuelta'}</span></p>
                <p className="precio">{mostrarPrecio(x.precio)}</p>
              </li>
            ))}
          </ul>
          <dl className="cuentas">
            {p.descuento > 0 && <div><dt>Descuento</dt><dd className="precio">− {mostrarPrecio(p.descuento)}</dd></div>}
            <div><dt>{p.entrega === 'retiro' ? 'Retiro en el showroom' : p.zona ? `Envío: ${p.zona}` : 'Envío'}</dt><dd>{p.entrega === 'retiro' ? 'Sin costo' : p.entrega === 'coordinar' && p.envio === null ? 'A coordinar' : mostrarPrecio(p.envio)}</dd></div>
            <div className="cuentas-total"><dt>Total</dt><dd className="precio">{mostrarPrecio(p.total)}</dd></div>
          </dl>
          {p.entrega === 'retiro' && <p>{retiro.direccion || '[DIRECCIÓN]'}. {retiro.horario || '[HORARIO]'}</p>}
        </section>

        <section className="aviso pedido-guardar">
          {p.conCuenta ? <p>Este pedido está guardado en <Link className="enlace" to="/cuenta">tu cuenta</Link>.</p> : (
            <>
              <p>Guardá este enlace: con él podés ver cómo sigue tu pedido.{conMails && ' También te lo mandamos por mail.'}</p>
              {p.mismoMail ? <Form method="post"><button type="submit" className="texto-boton" aria-busy={sumandolo}>Sumarlo a mi cuenta</button>{actionData && <p className="error" role="alert">{actionData.aviso}</p>}</Form>
                : conSesion ? <p>Se hizo con otro mail, así que no se puede sumar a tu cuenta.</p>
                : conMails && <p><Link className="texto-boton" to={`/cuenta/crear?volver=/pedido/${p.codigo}`}>Crear una cuenta con ese mail</Link></p>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function DatosParaPagar({ texto }: { texto: string }) {
  const caja = useRef<HTMLParagraphElement>(null);
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto); setCopiado(true); setTimeout(() => setCopiado(false), 2500); } catch { getSelection()?.selectAllChildren(caja.current!); }
  };
  return (
    <div className="aviso datos-pago">
      <p ref={caja} className="renglones">{texto}</p>
      <button type="button" className="texto-boton" onClick={() => void copiar()}>{copiado ? 'Copiados' : 'Copiar los datos'}</button>
      <span role="status" className="oculto">{copiado && 'Datos copiados'}</span>
    </div>
  );
}
