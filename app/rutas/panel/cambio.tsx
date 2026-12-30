import { randomUUID } from 'node:crypto';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { data, Link, replace, useNavigation, useSubmit } from 'react-router';
import { cambioEscrito, leerCambio, subtotalDe, type CambioEscrito } from '../../aplicacion/leer-venta.ts';
import type { VentaEntera } from '../../aplicacion/puertos-panel.ts';
import { escribirPrecio, mostrarPrecio } from '../../dominio/dinero.ts';
import { Falla } from '../../dominio/falla.ts';
import { nombreTalle } from '../../dominio/prenda.ts';
import { nombreDePila, sinViuda } from '../../dominio/texto.ts';
import { cuentaDeCambio, type Cuenta, type QuienLaTiene } from '../../dominio/venta.ts';
import type { LineaPuesta } from '../../presentacion/borrador.ts';
import { useIntento } from '../../presentacion/intento.ts';
import { AlGuardar, AvisoALaVista, Campo, Fichas, useErrores } from '../../presentacion/componentes/campos.tsx';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { ElegirPrendas, Reservada } from '../../presentacion/componentes/elegir-prendas.tsx';
import { FotoPrenda } from '../../presentacion/componentes/foto.tsx';
import { siCambio, sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirPanel } from '../../visita.server.ts';
import { idDe, textoDe } from './comun.server.ts';
import type { Route } from './+types/cambio';

export async function loader({ params, context }: Route.LoaderArgs) {
  const id = idDe(params.id);
  const panel = await exigirPanel(context, `/panel/pedidos/${id}/cambio`);
  const [v, prendas, medios] = await Promise.all([panel.venta(id), panel.paraVender(), panel.medios()]);
  if (!v) throw new Response('No está', { status: 404 });
  if (['cancelado', 'vencido', 'enviado'].includes(v.estado)) throw replace(`/panel/pedidos/${id}`);
  return { v, prendas, medios: medios.filter((m) => m.activo).map((m) => ({ valor: m.id, nombre: m.nombre })), ahora: Date.now(), intento: randomUUID() };
}

/** Cómo queda la venta con el cambio. Es la misma cuenta que hace la base. */
function quedaria(v: VentaEntera, devueltas: string[], nuevas: { precio: string }[]): Cuenta {
  const vuelven = v.lineas.filter((l) => devueltas.includes(l.id)).map((l) => l.precio ?? 0);
  return cuentaDeCambio({ subtotal: v.subtotal ?? 0, descuento: v.descuento, envio: v.envio ?? 0, cobrado: v.cobrado }, vuelven, [subtotalDe(nuevas.map((n) => ({ talle: '', precio: n.precio })))]);
}
/** Devolver todo sin llevarse nada es cancelar la venta: se devuelve lo que se había cobrado, envío incluido. */
const devuelveTodo = (v: VentaEntera, devueltas: string[], nuevas: unknown[]): boolean => !nuevas.length && v.lineas.every((l) => l.devueltaEl || devueltas.includes(l.id));

interface Ocupada { prenda: string; talle: string | null; ventas: QuienLaTiene[] }
type Respuesta = { tipo: 'errores'; errores: Record<string, string> } | { tipo: 'aviso'; aviso: string; entro?: boolean } | { tipo: 'ocupada'; cuales: Ocupada[] };

export async function action({ params, context, request }: Route.ActionArgs) {
  const id = idDe(params.id);
  const panel = await exigirPanel(context, `/panel/pedidos/${id}/cambio`);
  const c = cambioEscrito(await request.json());
  const v = await panel.venta(id);
  if (!v) throw new Response('No está', { status: 404 });
  const ids = c.devueltas.map((x) => x.linea);
  const todo = devuelveTodo(v, ids, c.nuevas);
  const r = leerCambio(c, id); // La diferencia viene de la pantalla: si es un reintento, la venta ya cambió y acá daría otra.
  if ('errores' in r) return data<Respuesta>({ tipo: 'errores', errores: r.errores }, { status: 422 });
  try {
    if (todo) await panel.cancelar({ intento: c.intento, id, cobrado: -c.saldo, fallas: c.devueltas.filter((x) => x.como === 'falla').map((x) => x.linea), reintegro: r.cambio.reintegro });
    else await panel.cambiarPrendas(r.cambio);
  } catch (e) {
    if (e instanceof Falla && e.motivo === 'ocupada') return data<Respuesta>({ tipo: 'ocupada', cuales: e.detalle as Ocupada[] }, { status: 409 });
    return data<Respuesta>({ tipo: 'aviso', aviso: textoDe(e), entro: e instanceof Falla && e.motivo === 'ya_habia_entrado' }, { status: 409 });
  }
  return replace(`/panel/pedidos/${id}?cambio`);
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No llegó la respuesta. Tocá de nuevo: si ya había entrado, no se repite.');
export const shouldRevalidate = siCambio;

export const meta: Route.MetaFunction = ({ loaderData: d }) => [{ title: `Cambio en la venta ${d?.v.numero ?? ''} · Panel de FRODA` }];

export default function Cambio({ loaderData: { v, prendas, medios, ahora, intento: nuevo }, actionData: r }: Route.ComponentProps) {
  const mandar = useSubmit();
  const mandando = useNavigation().state !== 'idle';
  const form = useRef<HTMLFormElement>(null);
  const intento = useIntento(nuevo, r);
  const [marcadas, setDevueltas] = useState<Record<string, 'vuelve' | 'falla'>>({});
  const [nuevas, setNuevas] = useState<LineaPuesta[]>([]);
  const [sale, setSale] = useState<'llevada' | 'envio'>('llevada');
  const [plata, setPlata] = useState<{ medio: string; monto: string | null } | null>(null);
  const [propios, setPropios] = useState<Record<string, string>>();
  const [deServidor, setDeServidor] = useState(r);
  if (r !== deServidor) {
    setDeServidor(r); setPropios(r?.tipo === 'errores' ? r.errores : undefined);
    if (r && 'entro' in r && r.entro) { setDevueltas({}); setNuevas([]); setPlata(null); } // Lo anterior ya está hecho: lo que se marque ahora es otro cambio.
  }
  const { errores: e, alCorregir } = useErrores(form, propios);

  const [entregada, sinDevolver] = [v.estado === 'entregado', v.lineas.filter((l) => !l.devueltaEl)];
  // La venta puede haber cambiado en el medio: lo que ya volvió no se cuenta dos veces.
  const devueltas = Object.fromEntries(Object.entries(marcadas).filter(([id]) => sinDevolver.some((l) => l.id === id)));
  const ids = Object.keys(devueltas);
  const todo = devuelveTodo(v, ids, nuevas);
  const cuenta = useMemo(() => quedaria(v, ids, nuevas), [v, ids.join(), nuevas]);
  const saldo = todo ? -v.cobrado : cuenta.saldo;
  const algo = ids.length > 0 || nuevas.length > 0;
  const quien = nombreDePila(v.nombre) || 'la clienta';
  const sinNombre = !v.ficha && v.canal !== 'web'; // Lo que queda pendiente siempre tiene nombre.
  const boton = todo ? 'Registrar la devolución' : nuevas.length && ids.length ? 'Registrar el cambio' : nuevas.length ? 'Sumarla a la venta' : 'Registrar la devolución';

  const registrar = (ev: FormEvent) => {
    ev.preventDefault();
    if (mandando) return;
    const c: CambioEscrito = { intento, version: v.version, devueltas: Object.entries(devueltas).map(([linea, como]) => ({ linea, como })), nuevas: nuevas.map(({ talle, precio }) => ({ talle, precio })), sale, saldo, medio: plata?.medio ?? '', monto: plata?.monto ?? null };
    const leido = leerCambio(c, v.id);
    const errores = { ...('errores' in leido ? leido.errores : {}), ...(algo && saldo !== 0 && !plata ? { plata: 'Elegí qué pasa con la diferencia.' } : {}) };
    if (Object.keys(errores).length) { setPropios({ ...errores }); return; }
    void mandar(c as never, { method: 'post', encType: 'application/json' });
  };

  return (
    <div className="pagina panel-angosto panel-cuenta">
      <p><Link className="texto-boton" to={`/panel/pedidos/${v.id}`}>Volver a la venta {v.numero}</Link></p>
      <h1 className="titulo">{entregada ? 'Cambiar o devolver' : 'Cambiar las prendas'}</h1>
      {r?.tipo === 'ocupada' && <AvisoALaVista por={r}><p className="fuerte">No hicimos el cambio: esa prenda ya no está libre.</p>{r.cuales.map((o) => <Reservada key={o.prenda + (o.talle ?? '')} prenda={{ nombre: o.prenda }} talle={{ nombre: o.talle }} reservas={o.ventas} ahora={ahora} />)}</AvisoALaVista>}
      <form id="f-cambio" ref={form} onSubmit={registrar} noValidate onChange={alCorregir}>
        <section className="panel-seccion" aria-labelledby="c-devuelve">
          <h2 id="c-devuelve" className="subtitulo">{entregada ? 'Qué devuelve' : 'Qué ya no lleva'}</h2>
          <ul className="cambio-lineas">
            {sinDevolver.map((l) => (
              <li key={l.id}>
                <label className="opcion"><input type="checkbox" checked={l.id in devueltas} onChange={(x) => { const si = x.currentTarget.checked; setDevueltas(({ [l.id]: _, ...otras }) => (si ? { ...otras, [l.id]: 'vuelve' } : otras)); }} />
                  <span>{sinViuda(l.nombre)}<span className="suave"><Datos de={[`Talle ${nombreTalle(l.talle)}`, <span className="precio">{mostrarPrecio(l.precio)}</span>]} /></span></span><FotoPrenda foto={l.foto} prenda={l} lugar="chica" adorno /></label>
                {l.id in devueltas && v.huboEntrega && <Fichas titulo="Cómo vuelve" nombre={`como-${l.id}`} valor={devueltas[l.id]} alElegir={(como) => setDevueltas((a) => ({ ...a, [l.id]: como }))} opciones={[{ valor: 'vuelve', nombre: 'Para vender de nuevo' }, { valor: 'falla', nombre: 'Con una falla' }]} />}
              </li>
            ))}
          </ul>
          {e.lineas && <p className="error">{e.lineas}</p>}
        </section>

        <section className="panel-seccion" aria-labelledby="c-lleva">
          <h2 id="c-lleva" className="subtitulo">Qué se lleva</h2>
          {nuevas.length > 0 && (
            <ul className="cuenta-lineas">
              {nuevas.map((l, i) => (
                <li key={l.talle}>
                  <FotoPrenda foto={l.foto} prenda={l} lugar="chica" adorno />
                  <div className="cuenta-prenda"><p>{sinViuda(l.nombre)}</p><p className="suave"><Datos de={[l.color, `Talle ${nombreTalle(l.nombreTalle)}`]} /></p></div>
                  <div className="cuenta-precio"><Campo nombre={`precio-${i}`} rotulo="Precio" inputMode="decimal" value={l.precio} onChange={(x) => { const precio = x.currentTarget.value; setNuevas((a) => a.map((y, k) => (k === i ? { ...y, precio } : y))); }} maxLength={16} autoComplete="off" placeholder="[PRECIO]" error={e[`precio-${i}`]} /></div>
                  <div className="cuenta-acciones"><button type="button" className="texto-boton" onClick={() => setNuevas((a) => a.filter((_, k) => k !== i))}>Quitar</button></div>
                </li>
              ))}
            </ul>
          )}
          <ElegirPrendas pocas prendas={prendas} elegidas={nuevas.map((l) => l.talle)} ahora={ahora} alTocar={({ prenda: p, talle: t }) => setNuevas((a) => (a.some((l) => l.talle === t.id) ? a.filter((l) => l.talle !== t.id)
            : [...a, { talle: t.id, precio: p.precio === null ? '' : escribirPrecio(p.precio), nombre: p.nombre, color: p.color, nombreTalle: t.nombre, foto: p.foto }]))} />
          {nuevas.length > 0 && entregada && <div className="cambio-sale"><Fichas titulo="Cómo la recibe" nombre="sale" valor={sale} alElegir={setSale} opciones={[{ valor: 'llevada', nombre: 'Se la lleva ahora' }, { valor: 'envio', nombre: 'Se la mandamos' }]} /></div>}
        </section>

        {algo && (
          <section className="panel-seccion grupo" aria-labelledby="c-plata">
            <h2 id="c-plata" className="subtitulo">La diferencia</h2>
            {todo && <p>Devuelve todo: la venta queda cancelada.</p>}
            {saldo === 0 ? <p>No hay nada para cobrar ni devolver.</p> : (
              <>
                <p className="bajada">{saldo > 0 ? 'Falta cobrar' : `A favor de ${quien}`} <strong className="precio">{mostrarPrecio(Math.abs(saldo))}</strong></p>
                <Fichas titulo={saldo > 0 ? 'Cómo la paga' : 'Cómo se la devolvemos'} nombre="plata" error={e.plata} valor={plata ? plata.medio || 'no' : undefined} alElegir={(m) => setPlata({ medio: m === 'no' ? '' : m, monto: null })}
                  opciones={[...medios, ...(sinNombre ? [] : [{ valor: 'no', nombre: saldo > 0 ? 'Queda debiendo' : 'Le queda a favor' }])]} />
                {sinNombre && <p className="suave">Para que {saldo > 0 ? 'quede debiendo' : 'le quede a favor'}, primero poné de quién es la venta en <Link className="enlace" to={`/panel/pedidos/${v.id}/corregir`}>Corregir los datos</Link>.</p>}
                {plata?.medio && !sinNombre && <Campo nombre="monto" rotulo="Monto" inputMode="decimal" value={plata.monto ?? escribirPrecio(Math.abs(saldo))} onChange={(x) => { const monto = x.currentTarget.value; setPlata((a) => a && { ...a, monto }); }} maxLength={16} autoComplete="off" error={e.monto} />}
              </>
            )}
          </section>
        )}
      </form>

      <div className="panel-guardar cuenta-barra">
        {algo && !todo && <dl className="cuentas">
          {cuenta.descuento > 0 && <div><dt>Descuento</dt><dd className="precio">− {mostrarPrecio(cuenta.descuento)}</dd></div>}
          <div className="cuentas-total"><dt>Total nuevo</dt><dd className="precio">{mostrarPrecio(cuenta.total)}</dd></div>
        </dl>}
        <AlGuardar r={r} errores={e} />
        <div className="panel-guardar-botones"><button type="submit" form="f-cambio" className="boton principal" aria-busy={mandando}>{boton}</button></div>
      </div>
    </div>
  );
}
