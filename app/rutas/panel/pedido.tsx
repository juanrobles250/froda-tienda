import { randomUUID } from 'node:crypto';
import { Fragment, useEffect, useRef, useState } from 'react';
import { data, Form, Link, useNavigation, useRouteLoaderData } from 'react-router';
import { telefonoWhatsApp } from '../../dominio/contacto.ts';
import { escribirPrecio, leerPrecio, mostrarPrecio } from '../../dominio/dinero.ts';
import { Falla } from '../../dominio/falla.ts';
import { enlaceWhatsApp, pasoSiguiente, puedePasar, type Estado } from '../../dominio/pedido.ts';
import { dia, fechaYHora, hasta, hoy, sumarDias } from '../../dominio/plazo.ts';
import { nombreTalle } from '../../dominio/prenda.ts';
import { enLista, nombreDePila, saludo } from '../../dominio/texto.ts';
import { ESTADO_VENTA, NOMBRE_CANAL, plazoDeCambio } from '../../dominio/venta.ts';
import { NOMBRE_MOVIMIENTO } from '../../dominio/finanzas.ts';
import type { VentaEntera } from '../../aplicacion/puertos-panel.ts';
import type { loader as raiz } from '../../root.tsx';
import { AvisoALaVista, Campo, Fichas, useErrores } from '../../presentacion/componentes/campos.tsx';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { FotoPrenda } from '../../presentacion/componentes/foto.tsx';
import { abre, abrirHoja, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { UsarAFavor } from '../../presentacion/componentes/usar-a-favor.tsx';
import { sinPerderLoEscrito, siCambio } from '../../presentacion/sin-conexion.ts';
import { useIntento } from '../../presentacion/intento.ts';
import { anotar } from '../../infraestructura/anotar.server.ts';
import { exigirPanel, visitaDe } from '../../visita.server.ts';
import { idDe, textoDe } from './comun.server.ts';
import type { Route } from './+types/pedido';

const HECHO = { recien: 'Ya está registrada.', cambio: 'Registramos el cambio.', corregida: 'Guardamos los cambios.' };

export async function loader({ params, context, request }: Route.LoaderArgs) {
  const id = idDe(params.id);
  const panel = await exigirPanel(context, `/panel/pedidos/${id}`);
  const [v, medios] = await Promise.all([panel.venta(id), panel.medios()]);
  if (!v) throw new Response('No está', { status: 404 });
  const q = new URL(request.url).searchParams;
  return {
    v, medios: medios.filter((m) => m.activo).map((m) => ({ valor: m.id, nombre: m.nombre })), delPago: medios.find((m) => m.activo && m.web && m.web === v.pago)?.id,
    intento: randomUUID(), ahora: Date.now(), hecho: (Object.keys(HECHO) as (keyof typeof HECHO)[]).find((k) => q.has(k)) ?? null,
  };
}

type Respuesta = { tipo: 'hecho' } | { tipo: 'aviso'; aviso: string } | { tipo: 'errores'; errores: Record<string, string> }
  | { tipo: 'vencido'; libre: boolean; ocupadas: string[]; monto: string; medio: string; fecha: string } | { tipo: 'con_saldo'; hacia: string; saldo: number };

export async function action({ params, context, request }: Route.ActionArgs) {
  const id = idDe(params.id);
  const panel = await exigirPanel(context, `/panel/pedidos/${id}`);
  const { servicios: s, sitio } = visitaDe(context);
  const f = await request.formData();
  const t = (k: string) => String(f.get(k) ?? '');
  const [accion, intento, medio] = [t('accion'), t('intento'), t('medio')];
  const cobrado = Number(t('cobrado')) || 0; // Lo que mostraba la pantalla: la base se fija si sigue siendo así.
  try {
    if (accion === 'cobrar' || accion === 'devolver') {
      const monto = leerPrecio(t('monto'));
      const errores = { ...(medio ? {} : { medio: 'Elegí el medio de pago.' }), ...(monto ? {} : { monto: 'Poné el monto, solo con números.' }) };
      if (Object.keys(errores).length) return data<Respuesta>({ tipo: 'errores', errores }, { status: 422 });
      await panel.cobrar({ intento, id, cobrado, monto: monto!, medio, fecha: t('fecha') || null, reintegro: accion === 'devolver', igual: t('igual') === 'si', aFavor: t('igual') === 'a_favor' });
    } else if (accion === 'marcar') await panel.marcarPagado(id, t('igual') === 'si');
    else if (accion === 'quitar-pago') await panel.quitarPago(idDe(t('pago')));
    else if (accion === 'usar') await panel.usarAFavor({ intento, venta: id, debe: Number(t('debe')) || 0, aFavor: Number(t('aFavor')) || 0 });
    else if (accion === 'extender') await panel.extender({ intento, id, minutos: Number(t('minutos')) || 0 });
    else if (accion === 'cancelar') {
      if (cobrado > 0 && !medio) return data<Respuesta>({ tipo: 'errores', errores: { reintegro: 'Elegí qué pasa con la plata.' } }, { status: 422 });
      await panel.cancelar({ intento, id, cobrado, fallas: [], reintegro: cobrado > 0 && medio !== 'no' ? { monto: cobrado, medio } : null });
    } else await panel.avanzar(id, t('hacia') as Estado, t('igual') === 'si');
  } catch (e) {
    if (e instanceof Falla && e.motivo.startsWith('vencido_')) return data<Respuesta>({ tipo: 'vencido', libre: e.motivo === 'vencido_libre', ocupadas: (e.detalle as string[] | undefined) ?? [], monto: t('monto'), medio, fecha: t('fecha') }, { status: 409 });
    if (e instanceof Falla && e.motivo === 'con_saldo') return data<Respuesta>({ tipo: 'con_saldo', hacia: t('hacia'), saldo: Number(e.detalle) }, { status: 409 });
    return data<Respuesta>({ tipo: 'aviso', aviso: textoDe(e) }, { status: 409 });
  }
  void s.mantenimiento(sitio).catch((e: unknown) => anotar('mails', e));
  return data<Respuesta>({ tipo: 'hecho' });
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No llegó la respuesta. Tocá de nuevo: si ya había entrado, no se repite.');

export const shouldRevalidate = siCambio;

export const meta: Route.MetaFunction = ({ loaderData: d }) => [{ title: `Venta ${d?.v.numero ?? ''} · Panel de FRODA` }];

const PASO: Partial<Record<Estado, { boton: string; avisa: boolean }>> = {
  preparado: { boton: 'Ya está preparada', avisa: false }, enviado: { boton: 'Ya salió', avisa: true }, listo: { boton: 'Ya se puede retirar', avisa: true }, entregado: { boton: 'Ya la recibió', avisa: false },
};
const cerrarTodo = () => document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((x) => x.close());

export default function VentaDelPanel({ loaderData: d, actionData: r }: Route.ComponentProps) {
  const { v, medios, ahora } = d;
  const guardando = useNavigation().state !== 'idle';
  const { rol, conMails } = useRouteLoaderData<typeof raiz>('root')!;
  const administra = rol === 'administradora';
  const intento = useIntento(d.intento, r);
  useEffect(() => {
    if (r?.tipo === 'hecho') cerrarTodo();
    if (r?.tipo === 'vencido' || r?.tipo === 'con_saldo') { cerrarTodo(); abrirHoja(r.tipo); }
    if (r?.tipo === 'aviso') cerrarTodo();
  }, [r]);
  const [saldo, pila, wa, web] = [v.saldo ?? 0, nombreDePila(v.nombre), telefonoWhatsApp(v.telefono), v.canal === 'web'];
  const quedan = v.lineas.filter((l) => !l.devueltaEl);
  const varias = quedan.length > 1;
  const abierta = v.estado !== 'cancelado' && v.estado !== 'vencido';
  const sigue = pasoSiguiente(v.estado, v.entrega);
  const paso = sigue && sigue !== 'pagado' ? PASO[sigue] : undefined;
  // Una reserva vencida no debe nada, pero el pago puede haber llegado tarde. Si ya se lo devolvieron o lo usó en otra compra, está resuelto.
  const falta = v.estado === 'vencido' ? (v.pagos.some((x) => x.neto < 0) ? 0 : (v.total ?? 0) - v.cobrado) : saldo;
  const cobrable = falta > 0 && v.estado !== 'cancelado';
  const sinPrecio = v.total === null && (v.estado === 'reservado' || v.estado === 'vencido');
  const saltear = abierta && sigue !== 'entregado' && puedePasar(v.estado, 'entregado', v.entrega);
  const plazo = plazoDeCambio(v.cambioHasta, hoy(ahora));
  const quien = pila || 'la clienta';
  return (
    <div className="pagina panel-angosto panel-pedido">
      <p><Link className="texto-boton" to="/panel/pedidos">Volver a las ventas</Link></p>
      <h1 className="titulo">Venta {v.numero}</h1>
      <p className="bajada" role="status"><Datos de={[<><span className="fuerte">{ESTADO_VENTA[v.estado]}</span>{v.estado === 'reservado' && (v.venceEn ? ` hasta ${hasta(v.venceEn, ahora)}` : v.cobrado > 0 ? ' con seña' : ' sin vencimiento')}</>, NOMBRE_CANAL[v.canal], dia(v.fecha, hoy(ahora))]} /></p>
      {r?.tipo === 'aviso' && <AvisoALaVista por={r} clase="error">{r.aviso}</AvisoALaVista>}

      {d.hecho && r?.tipo !== 'aviso' && (
        <div className="aviso venta-hecha" role="status">
          <p className="fuerte">{HECHO[d.hecho]}</p>
          {d.hecho === 'recien' && <p className="venta-hecha-botones"><Link className="boton principal" to="/panel/vender">Vender otra</Link>{wa && <a className="boton secundario" href={enlaceWhatsApp(wa, detalleDe(v, ahora))}>Mandarle el detalle</a>}</p>}
        </div>
      )}

      <div className="panel-acciones">
        {cobrable && <div className="venta-falta"><p>{v.cobrado > 0 ? 'Falta cobrar' : 'Sin cobrar'} <strong className="precio">{mostrarPrecio(falta)}</strong></p><button className={`boton ${paso ? 'secundario' : 'principal'}`} {...abre('cobrar')}>Cobrar</button></div>}
        {abierta && saldo > 0 && v.aFavor > 0 && <div className="venta-falta"><p>A favor de otra compra <strong className="precio">{mostrarPrecio(v.aFavor)}</strong></p><button className="boton secundario" {...abre('usar')}>Usarlo acá</button></div>}
        {sinPrecio && <Form method="post"><button type="submit" name="accion" value="marcar" className="boton principal ancho-total" aria-busy={guardando}>Ya está pagada</button></Form>}
        {v.estado === 'vencido' && (cobrable || sinPrecio) && <p className="suave">Si el pago llegó tarde, anotalo: te decimos si {varias ? 'las prendas siguen libres' : 'la prenda sigue libre'}.</p>}
        {saldo < 0 && <div className="venta-falta"><p>A favor de {quien} <strong className="precio">{mostrarPrecio(-saldo)}</strong></p><button className="boton principal" {...abre('devolver')}>Devolvérselo</button></div>}
        {paso && <Form method="post"><input type="hidden" name="hacia" value={sigue!} /><button type="submit" name="accion" value="avanzar" className="boton principal ancho-total" aria-busy={guardando}>{paso.boton}</button></Form>}
        {paso?.avisa && web && <p className="suave">{conMails ? `A ${quien} le llega un mail.` : 'Todavía no salen mails: avisale vos.'}</p>}
        {saltear && <Form method="post"><input type="hidden" name="hacia" value="entregado" /><button type="submit" name="accion" value="avanzar" className={cobrable || paso ? 'texto-boton' : 'boton principal ancho-total'}>{PASO.entregado!.boton}</button></Form>}
        {v.estado === 'reservado' && v.venceEn && <div className="panel-tiempo"><span>Dar más tiempo:</span>{([[60, 'Una hora'], [1440, 'Un día']] as const).map(([m, t]) => <Form key={m} method="post"><input type="hidden" name="intento" value={intento} /><input type="hidden" name="minutos" value={m} /><button type="submit" name="accion" value="extender" className="texto-boton">{t}</button></Form>)}</div>}
      </div>

      <section aria-labelledby="q-prendas">
        <h2 id="q-prendas" className="subtitulo">{v.lineas.length > 1 ? 'Prendas' : 'Prenda'}</h2>
        <ul>
          {v.lineas.map((l) => (
            <li key={l.id} className={`resumen-linea${l.devueltaEl ? ' devuelta' : ''}`}>
              <FotoPrenda foto={l.foto} prenda={l} lugar="chica" adorno />
              <p>{l.prendaId ? <Link className="nombre-prenda" to={`/panel/prendas/${l.prendaId}`}>{l.nombre}</Link> : <span className="nombre-prenda">{l.nombre}</span>}
                <span className="suave">{l.devueltaEl ? `Devuelta el ${dia(l.devueltaEl)}${l.devolucion === 'falla' ? ', con una falla' : ''}` : <Datos de={[l.color, `Talle ${nombreTalle(l.talle)}`]} />}</span></p>
              <p className="precio">{mostrarPrecio(l.precio)}</p>
            </li>
          ))}
        </ul>
        <dl className="cuentas">
          {v.descuento > 0 && <div><dt>Descuento</dt><dd className="precio">− {mostrarPrecio(v.descuento)}</dd></div>}
          {v.entrega !== 'retiro' && <div><dt>Envío</dt><dd className="precio">{v.envio === null ? 'A coordinar' : mostrarPrecio(v.envio)}</dd></div>}
          <div className="cuentas-total"><dt>Total</dt><dd className="precio">{mostrarPrecio(v.total)}</dd></div>
        </dl>
        {plazo && <p className="suave">Cambios hasta el {dia(v.cambioHasta!)}. {plazo}.</p>}
        {abierta && v.estado !== 'enviado' && <p><Link className="boton secundario" to="cambio">{v.estado === 'entregado' ? 'Cambiar o devolver' : 'Cambiar las prendas'}</Link></p>}
      </section>

      {v.pagos.length > 0 && (
        <section aria-labelledby="q-pagos">
          <h2 id="q-pagos" className="subtitulo">Pagos</h2>
          <ul className="movimientos">
            {v.pagos.map((x) => (
              <li key={x.id}>
                <p><span>{quePago(x)}</span><span className="suave"><Datos de={[x.medio, dia(x.fecha, hoy(ahora)), x.quien]} /></span>
                  {x.medio && x.con.length > 0 && <span className="suave">De un pago de {mostrarPrecio(x.monto + x.con.reduce((n, y) => n + y.monto, 0))} por {x.con.length + 1} compras</span>}</p>
                <p className="precio">{x.neto < 0 && '− '}{mostrarPrecio(x.monto)}</p>
                {administra && <Form method="post" onSubmit={(e) => { if (!confirm(`¿Quitar este movimiento de ${mostrarPrecio(x.monto)}? ${x.con.length ? `También se quita de ${x.con.length > 1 ? 'las ventas' : 'la venta'} ${enLista(x.con.map((y) => String(y.numero)))}. ` : ''}Es para corregir algo mal cargado.`)) e.preventDefault(); }}><input type="hidden" name="pago" value={x.id} /><button type="submit" name="accion" value="quitar-pago" className="texto-boton">Quitar</button></Form>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="q-quien">
        <h2 id="q-quien" className="subtitulo">{v.nombre || 'Sin clienta'}</h2>
        {v.nombre === 'Clienta' && !v.telefono && !v.mail && <p className="suave">Sus datos se borraron.</p>}
        {(v.telefono || v.mail) && <p className="renglones">{[v.telefono, v.mail].filter(Boolean).join('\n')}</p>}
        <p className="fila-botones">{wa && <a className="boton secundario" href={enlaceWhatsApp(wa, `${saludo(v.nombre)} Te escribimos de FRODA por tu ${web ? 'pedido' : 'compra'} ${v.numero}.`)}>Escribirle</a>}{v.ficha && <Link className="boton secundario" to={`/panel/clientas/${v.ficha.id}`}>Ver su ficha</Link>}</p>
      </section>

      {(abierta || v.entregadaEl) && (
        <section aria-labelledby="q-entrega">
          <h2 id="q-entrega" className="subtitulo">Entrega</h2>
          <p className="renglones">{[v.entregadaEl ? `La recibió el ${dia(v.entregadaEl, hoy(ahora))}.` : v.entrega === 'retiro' ? 'Retira en el showroom.' : v.entrega === 'zona' ? `Envío: ${v.zona ?? ''}` : 'Envío a coordinar', v.envioForma, v.direccion && direccionDe(v.direccion)].filter(Boolean).join('\n')}</p>
        </section>
      )}
      {v.notas && <section aria-labelledby="q-notas"><h2 id="q-notas" className="subtitulo">Notas</h2><p className="renglones">{v.notas}</p></section>}

      <section aria-labelledby="q-historia">
        <h2 id="q-historia" className="subtitulo">Qué pasó</h2>
        <ul className="historia">{v.historia.map((h, i) => <li key={i}><span>{h.que.charAt(0).toUpperCase() + h.que.slice(1)}{h.quien && `, por ${h.quien}`}</span><span className="suave">{fechaYHora(h.cuando)}</span></li>)}</ul>
      </section>

      <div className="panel-otras">
        {abierta && <Link className="texto-boton" to="corregir">Corregir los datos</Link>}
        {web && <Link className="texto-boton" to={`/pedido/${v.codigo}`}>Ver lo que ve {quien}</Link>}
        {puedePasar(v.estado, 'cancelado', v.entrega) && <button className="texto-boton" {...abre('cancelar')}>{v.estado === 'reservado' ? 'Cancelar la reserva' : 'Cancelar la venta'}</button>}
      </div>

      <Plata id="cobrar" titulo="Cobrar" boton="Anotar el pago" monto={falta} d={d} intento={intento} r={r} valor={d.delPago} guardando={guardando}>{web && v.mail && <p className="suave">Cuando quede todo pago, a {quien} le llega un mail.</p>}</Plata>
      <Plata id="devolver" titulo="Devolver plata" boton="Anotar la devolución" monto={-saldo} d={d} intento={intento} r={r} guardando={guardando} />
      <UsarAFavor debe={abierta ? saldo : 0} aFavor={v.aFavor} intento={intento} guardando={guardando} />

      <Hoja id="cancelar" borde="inferior" nombre="Cancelar" clase="sumada">
        <div className="hoja-cabeza"><p className="hoja-titulo">¿Cancelar la {v.estado === 'reservado' ? 'reserva' : 'venta'} {v.numero}?</p></div>
        <Form method="post" className="grupo">
          <input type="hidden" name="cobrado" value={v.cobrado} />
          <p>{varias ? 'Las prendas vuelven' : 'La prenda vuelve'} a estar para vender{web && !v.huboEntrega ? `, y a ${quien} hay que avisarle` : ''}. No se puede deshacer.</p>
          {v.huboEntrega && <p className="fuerte">{varias ? 'Las tiene ella o van en camino: cancelala cuando estén' : 'La tiene ella o va en camino: cancelala cuando esté'} de vuelta en el showroom.</p>}
          <input type="hidden" name="intento" value={intento} />
          {v.cobrado > 0 && <Fichas titulo={`Los ${mostrarPrecio(v.cobrado)} que pagó`} nombre="medio" opciones={[...medios.map((m) => ({ valor: m.valor, nombre: `Devueltos en ${m.nombre.toLowerCase()}` })), ...(v.ficha || web ? [{ valor: 'no', nombre: 'Le quedan a favor' }] : [])]} error={r?.tipo === 'errores' ? r.errores.reintegro : undefined} />}
          <div className="sumada-botones"><button className="boton principal" {...cierra('cancelar')}>Conservarla</button><button type="submit" name="accion" value="cancelar" className="boton secundario" aria-busy={guardando}>Cancelarla</button></div>
        </Form>
      </Hoja>
      <Hoja id="vencido" borde="inferior" nombre="La reserva venció" clase="sumada">
        <div className="hoja-cabeza"><p className="hoja-titulo">La reserva venció</p></div>
        {r?.tipo === 'vencido' && (r.libre ? (
          <><p>{varias ? 'Las prendas siguen libres' : 'La prenda sigue libre'}. ¿Anotamos el pago igual?</p>
            <Form method="post" className="sumada-botones"><DelPago r={r} v={v} intento={intento} igual="si" /><button type="submit" name="accion" value={r.monto ? 'cobrar' : 'marcar'} className="boton principal" aria-busy={guardando}>Sí, anotarlo</button><button className="boton secundario" {...cierra('vencido')}>No</button></Form></>
        ) : (
          <><p>Otra clienta ya se llevó: {enLista(r.ocupadas)}. {r.monto ? <>Si {quien} ya pagó, anotá la plata a su favor: queda pendiente de devolver.</> : <>Escribile a {quien} para resolverlo.</>}</p>
            {r.monto ? <Form method="post" className="sumada-botones"><DelPago r={r} v={v} intento={intento} igual="a_favor" /><button type="submit" name="accion" value="cobrar" className="boton principal" aria-busy={guardando}>Anotarla a su favor</button><button className="boton secundario" {...cierra('vencido')}>No pagó</button></Form>
              : <div className="sumada-botones"><button className="boton principal" {...cierra('vencido')}>Entendido</button></div>}</>
        ))}
      </Hoja>
      <Hoja id="con_saldo" borde="inferior" nombre="Todavía falta cobrar" clase="sumada">
        <div className="hoja-cabeza"><p className="hoja-titulo">Todavía falta cobrar</p></div>
        {r?.tipo === 'con_saldo' && (
          <><p>Faltan <span className="precio">{mostrarPrecio(r.saldo)}</span>. Si {r.hacia === 'entregado' ? 'se la lleva' : 'sale'} igual, queda anotado que los debe.</p>
            <div className="sumada-botones"><button className="boton principal" {...cierra('con_saldo')} onClick={() => { cerrarTodo(); abrirHoja('cobrar'); }}>Cobrar ahora</button><Form method="post"><input type="hidden" name="hacia" value={r.hacia} /><input type="hidden" name="igual" value="si" /><button type="submit" name="accion" value="avanzar" className="boton secundario ancho-total">Queda debiendo</button></Form></div></>
        )}
      </Hoja>
    </div>
  );
}

/** Un pago en palabras. Lo que pasó de unas ventas a otras lleva a las otras. */
function quePago(x: VentaEntera['pagos'][number]) {
  const usado = x.tipo === 'usado', otras = x.con.filter((y) => y.dio !== usado);
  if (x.medio || !otras.length) return NOMBRE_MOVIMIENTO[x.tipo];
  return <>{usado ? 'Usado en' : 'A favor, de'} {otras.length > 1 ? 'las ventas ' : 'la '}{otras.map((y, i) => <Fragment key={y.id}>{i > 0 && (i === otras.length - 1 ? ' y ' : ', ')}<Link className="enlace" to={`/panel/pedidos/${y.id}`}>{otras.length > 1 ? '' : 'venta '}{y.numero}</Link></Fragment>)}</>;
}

/** El mismo pago que se quiso anotar, para mandarlo de nuevo con la respuesta. */
const DelPago = ({ r, v, intento, igual }: { r: { monto: string; medio: string; fecha: string }; v: VentaEntera; intento: string; igual: 'si' | 'a_favor' }) => (
  Object.entries({ igual, intento, cobrado: v.cobrado, monto: r.monto, medio: r.medio, fecha: r.fecha }).map(([k, x]) => <input key={k} type="hidden" name={k} value={x} />)
);

/** Cobrar o devolver plata. Viene con todo el monto puesto. */
function Plata({ id, titulo, boton, monto, d, intento, r, valor, guardando, children }: { id: 'cobrar' | 'devolver'; titulo: string; boton: string; monto: number; d: Route.ComponentProps['loaderData']; intento: string; r: Route.ComponentProps['actionData']; valor?: string | undefined; guardando: boolean; children?: React.ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' && !r.errores.reintegro ? r.errores : undefined);
  const [escrito, setEscrito] = useState<string | null>(null);
  const [de, setDe] = useState(monto);
  if (de !== monto) { setDe(monto); setEscrito(null); }
  if (monto <= 0) return null;
  const dia = hoy(d.ahora);
  return (
    <Hoja id={id} borde="inferior" nombre={titulo} clase="sumada">
      <div className="hoja-cabeza"><p className="hoja-titulo">{titulo}</p></div>
      <Form ref={form} method="post" className="grupo" noValidate onChange={alCorregir}>
        <input type="hidden" name="intento" value={intento} /><input type="hidden" name="cobrado" value={d.v.cobrado} />
        <Fichas titulo="Medio de pago" nombre="medio" opciones={d.medios} valor={valor} error={e.medio} />
        <Campo nombre="monto" rotulo="Monto" inputMode="decimal" value={escrito ?? escribirPrecio(monto)} onChange={(x) => setEscrito(x.currentTarget.value)} maxLength={16} autoComplete="off" error={e.monto} />
        <Campo nombre="fecha" rotulo="Fecha" type="date" opcional min={sumarDias(dia, -365)} max={dia} defaultValue={dia} />
        {children}
        <div className="sumada-botones"><button type="submit" name="accion" value={id} className="boton principal" aria-busy={guardando}>{boton}</button><button className="boton secundario" {...cierra(id)}>Todavía no</button></div>
      </Form>
    </Hoja>
  );
}

const direccionDe = (d: NonNullable<VentaEntera['direccion']>): string =>
  [[d.calle, d.piso].filter(Boolean).join(', '), [d.localidad, d.provincia, d.codigoPostal && `CP ${d.codigoPostal}`].filter(Boolean).join(', '), d.indicaciones].filter(Boolean).join('\n');

/** El mensaje para la clienta, con las palabras del manual. */
function detalleDe(v: VentaEntera, ahora: number): string {
  const prendas = enLista(v.lineas.filter((l) => !l.devueltaEl).map((l) => `${l.nombre}, talle ${nombreTalle(l.talle)}`));
  const partes = v.estado === 'reservado'
    ? [`Te guardamos: ${prendas}${v.venceEn ? `, hasta ${hasta(v.venceEn, ahora)}` : ''}.`, v.cobrado > 0 && `Recibimos la seña de ${mostrarPrecio(v.cobrado)}.`, `Falta: ${mostrarPrecio(v.saldo)}.`]
    : [`Gracias por tu compra: ${prendas}.`, `Total: ${mostrarPrecio(v.total)}.`, (v.saldo ?? 0) > 0 && `Falta: ${mostrarPrecio(v.saldo)}.`, v.cambioHasta && `Cambios hasta el ${dia(v.cambioHasta)}, sin usar y con la etiqueta puesta.`];
  return [saludo(v.nombre), ...partes].filter(Boolean).join(' ').replaceAll('\u00A0', ' ');
}
