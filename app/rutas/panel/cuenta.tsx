import { randomUUID } from 'node:crypto';
import { useEffect, useRef, useState } from 'react';
import { data, Form, Link, useNavigation, useRouteLoaderData } from 'react-router';
import type { MovimientoDeCuenta, Venta } from '../../aplicacion/puertos-panel.ts';
import { telefonoWhatsApp } from '../../dominio/contacto.ts';
import { loQueDebe, loQueTieneAFavor, repartir } from '../../dominio/cuenta.ts';
import { escribirPrecio, leerPrecio, mostrarPrecio } from '../../dominio/dinero.ts';
import { enlaceWhatsApp } from '../../dominio/pedido.ts';
import { dia, hoy, sumarDias } from '../../dominio/plazo.ts';
import { enLista, saludo } from '../../dominio/texto.ts';
import type { loader as raiz } from '../../root.tsx';
import { AvisoALaVista, Campo, Fichas, useErrores } from '../../presentacion/componentes/campos.tsx';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { abre, abrirHoja, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { RenglonDeVenta } from '../../presentacion/componentes/renglon-de-venta.tsx';
import { UsarAFavor } from '../../presentacion/componentes/usar-a-favor.tsx';
import { useDeAPocas } from '../../presentacion/de-a-pocas.ts';
import { useIntento } from '../../presentacion/intento.ts';
import { sinPerderLoEscrito, siCambio } from '../../presentacion/sin-conexion.ts';
import { anotar } from '../../infraestructura/anotar.server.ts';
import { exigirPanel, visitaDe } from '../../visita.server.ts';
import { idDe, textoDe } from './comun.server.ts';
import type { Route } from './+types/cuenta';

export async function loader({ params, context }: Route.LoaderArgs) {
  const id = idDe(params.id);
  const panel = await exigirPanel(context, `/panel/clientas/${id}/cuenta`);
  const [c, medios] = await Promise.all([panel.cuenta(id), panel.medios()]);
  if (!c) throw new Response('No está', { status: 404 });
  return { c, medios: medios.filter((m) => m.activo).map((m) => ({ valor: m.id, nombre: m.nombre })), intento: randomUUID(), ahora: Date.now() };
}

type Respuesta = { tipo: 'hecho'; dice: string } | { tipo: 'aviso'; aviso: string } | { tipo: 'errores'; errores: Record<string, string> };
export async function action({ params, context, request }: Route.ActionArgs) {
  const id = idDe(params.id);
  const panel = await exigirPanel(context, `/panel/clientas/${id}/cuenta`);
  const { servicios: s, sitio } = visitaDe(context);
  const f = await request.formData();
  const t = (k: string) => String(f.get(k) ?? '');
  const [accion, intento, debe] = [t('accion'), t('intento'), Number(t('debe')) || 0]; // `debe` es lo que mostraba la pantalla: la base se fija si sigue siendo así.
  let dice = 'Lo quitamos.';
  try {
    if (accion === 'quitar') await panel.quitarPago(idDe(t('pago')));
    else if (accion === 'usar') {
      const aFavor = Number(t('aFavor')) || 0;
      await panel.usarAFavor({ intento, ficha: id, debe, aFavor });
      dice = `Usó ${mostrarPrecio(Math.min(debe, aFavor))} que tenía a favor.`;
    } else {
      const [monto, medio] = [leerPrecio(t('monto')), t('medio')];
      const errores = {
        ...(medio ? {} : { medio: 'Elegí el medio de pago.' }),
        ...(!monto ? { monto: 'Poné el monto, solo con números.' } : monto > debe ? { monto: `Es más de lo que debe: ${mostrarPrecio(debe)}.` } : {}),
      };
      if (Object.keys(errores).length) return data<Respuesta>({ tipo: 'errores', errores }, { status: 422 });
      await panel.cobrarCuenta({ intento, ficha: id, debe, monto: monto!, medio, fecha: t('fecha') || null });
      dice = `Anotado: pagó ${mostrarPrecio(monto!)}.`;
    }
  } catch (e) { return data<Respuesta>({ tipo: 'aviso', aviso: textoDe(e) }, { status: 409 }); }
  void s.mantenimiento(sitio).catch((e: unknown) => anotar('mails', e));
  return data<Respuesta>({ tipo: 'hecho', dice });
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No llegó la respuesta. Tocá de nuevo: si ya había entrado, no se repite.');
export const shouldRevalidate = siCambio;
export const meta: Route.MetaFunction = ({ loaderData: d }) => [{ title: `Cuenta de ${d?.c.nombre ?? ''} · Panel de FRODA` }];

const deCuales = (l: Venta[], hoy: string): string => (l.length === 1 ? `De su compra del ${dia(l[0]!.fecha, hoy)}` : `De ${l.length} compras, la más vieja del ${dia(l[0]!.fecha, hoy)}`);

export default function CuentaDeUnaClienta({ loaderData: d, actionData: r }: Route.ComponentProps) {
  const { c, ahora } = d;
  const guardando = useNavigation().state !== 'idle';
  const administra = useRouteLoaderData<typeof raiz>('root')?.rol === 'administradora';
  const intento = useIntento(d.intento, r);
  const [visto, setVisto] = useState<MovimientoDeCuenta | null>(null);
  const [cuantos, verMas] = useDeAPocas(40);
  useEffect(() => { if (r && r.tipo !== 'errores') document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((x) => x.close()); }, [r]);
  const actual = hoy(ahora);
  const [debe, aFavor] = [loQueDebe(c.ventas), loQueTieneAFavor(c.ventas)];
  const [deben, tienen] = [c.ventas.filter((v) => (v.saldo ?? 0) > 0), c.ventas.filter((v) => (v.saldo ?? 0) < 0)];
  const wa = telefonoWhatsApp(c.telefono);
  return (
    <div className="pagina panel-angosto panel-pedido">
      <p><Link className="texto-boton" to="/panel/clientas?ver=cuentas">Volver a las cuentas</Link></p>
      <h1 className="titulo">{c.nombre}</h1>
      <p className="oculto" role="status">{debe ? `Debe ${mostrarPrecio(debe)}` : aFavor ? `Tiene a favor ${mostrarPrecio(aFavor)}` : 'Está al día'}</p>
      {r?.tipo === 'aviso' && <AvisoALaVista por={r} clase="error">{r.aviso}</AvisoALaVista>}
      <dl className="numeros">
        <div className="numero-principal">
          <dt>{debe ? 'Debe' : aFavor ? 'Tiene a favor' : 'Su cuenta'}</dt>
          <dd>{debe || aFavor ? mostrarPrecio(debe || aFavor) : 'Al día'}</dd>
          <dd className="suave">{debe ? deCuales(deben, actual) : aFavor ? deCuales(tienen, actual) : 'No debe nada ni tiene nada a favor'}</dd>
        </div>
      </dl>
      {r?.tipo === 'hecho' && <AvisoALaVista por={r}>{r.dice}</AvisoALaVista>}
      {debe > 0 && aFavor > 0 && <div className="panel-acciones"><div className="venta-falta"><p>Tiene a favor <strong className="precio">{mostrarPrecio(aFavor)}</strong></p><button className="boton secundario" {...abre('usar')}>Usarlo</button></div></div>}
      <p className="fila-botones">
        {debe > 0 && <button className="boton principal" {...abre('cobrar')}>Cobrar</button>}
        {!debe && aFavor > 0 && <Link className="boton principal" to={`/panel/vender?clienta=${c.id}`}>Venderle</Link>}
        {wa && <a className="boton secundario" href={enlaceWhatsApp(wa, `${saludo(c.nombre)} ${debe ? `Te escribimos de FRODA por tu cuenta: quedan ${mostrarPrecio(debe)} por pagar.` : aFavor ? `Te escribimos de FRODA: tenés ${mostrarPrecio(aFavor)} a favor.` : 'Te escribimos de FRODA.'}`.replaceAll('\u00A0', ' '))}>Escribirle</a>}
      </p>

      {deben.length > 0 && <section aria-labelledby="k-debe"><h2 id="k-debe" className="subtitulo">Lo que debe</h2><ul className="panel-lista">{deben.map((v) => <RenglonDeVenta key={v.id} enSuFicha v={v} ahora={ahora} nivel="h3" />)}</ul></section>}
      {tienen.length > 0 && (
        <section aria-labelledby="k-favor">
          <h2 id="k-favor" className="subtitulo">Lo que tiene a favor</h2>
          <ul className="panel-lista">{tienen.map((v) => <RenglonDeVenta key={v.id} enSuFicha v={v} ahora={ahora} nivel="h3" />)}</ul>
          <p className="suave">Lo puede usar en otra compra: al venderle, te aparece en la cuenta. Para devolverle la plata, abrí esa venta.</p>
        </section>
      )}
      <section aria-labelledby="k-mov">
        <h2 id="k-mov" className="subtitulo">Movimientos</h2>
        {debe > 0 && aFavor > 0 && <p className="suave">A la derecha, cómo quedó su cuenta descontando lo que tiene a favor.</p>}
        {c.movimientos.length === 0 ? <p className="suave">Todavía no hay ninguno.</p> : (
          <ul className="movimientos">{c.movimientos.slice(0, cuantos).map((m) => <Renglon key={m.id} m={m} hoy={actual} alTocar={() => { setVisto(m); abrirHoja('movimiento'); }} />)}</ul>
        )}
        {c.movimientos.length > cuantos && <p><button type="button" className="texto-boton" onClick={verMas}>Ver más</button></p>}
      </section>
      <p className="panel-otras"><Link className="texto-boton" to={`/panel/clientas/${c.id}`}>Ver su ficha</Link></p>

      <Cobrar d={d} deben={deben} debe={debe} intento={intento} r={r} guardando={guardando} />
      <UsarAFavor debe={debe} aFavor={aFavor} intento={intento} guardando={guardando} />
      <Hoja id="movimiento" borde="inferior" nombre="Un movimiento de su cuenta" clase="sumada">
        {visto && (
          <>
            <div className="hoja-cabeza"><p className="hoja-titulo">{quePaso(visto)}</p></div>
            <p className="suave"><Datos de={[dia(visto.fecha, actual), visto.medio, visto.quien && `Lo anotó ${visto.quien}`]} /></p>
            <ul className="movimientos">
              {visto.ventas.map((v) => <li key={v.id}><p>{visto.tipo === 'uso' && (v.dio ? 'De la ' : 'En la ')}<Link className="enlace" to={`/panel/pedidos/${v.id}`}>{visto.tipo === 'uso' ? 'venta' : 'Venta'} {v.numero}</Link></p><p className="precio">{mostrarPrecio(v.monto ?? 0)}</p></li>)}
            </ul>
            {administra && (
              <Form method="post" onSubmit={(e) => { if (!confirm(`¿Quitar este movimiento? ${visto.ventas.length > 1 ? `Se quita de las ventas ${enLista(visto.ventas.map((v) => String(v.numero)))}. ` : ''}Es para corregir algo mal cargado.`)) e.preventDefault(); }}>
                <input type="hidden" name="pago" value={visto.id.slice(1)} /><button type="submit" name="accion" value="quitar" className="texto-boton">Quitarlo, está mal cargado</button>
              </Form>
            )}
            <div className="sumada-botones"><button className="boton secundario" {...cierra('movimiento')}>Volver</button></div>
          </>
        )}
      </Hoja>
    </div>
  );
}

const cuanto = (m: MovimientoDeCuenta) => mostrarPrecio(m.importe);
const masOMenos = (m: MovimientoDeCuenta) => `${cuanto(m)} ${m.mueve > 0 ? 'más' : 'menos'}`;
/** Qué pasó, dicho con palabras: sin signos, que en una cuenta se leen al revés según quién la mire. */
function quePaso(m: MovimientoDeCuenta): string {
  switch (m.tipo) {
    case 'compra': return `Compró por ${cuanto(m)}`;
    case 'reserva': return `Reservó por ${cuanto(m)}`;
    case 'cambio': return `Hizo un cambio: ${masOMenos(m)}`;
    case 'correccion': return `Corregimos la venta: ${masOMenos(m)}`;
    case 'cancelado': return `Se canceló su compra de ${cuanto(m)}`;
    case 'vencido': return `Venció su reserva de ${cuanto(m)}`;
    case 'pago': return `Pagó ${cuanto(m)}`;
    case 'devolucion': return `Le devolvimos ${cuanto(m)}`;
    case 'uso': return `Usó ${cuanto(m)} a favor`;
  }
}

/** Lo que pasó, y cómo quedó la cuenta. Un pago se abre acá, porque puede ser por varias ventas; lo demás lleva a su venta. */
function Renglon({ m, hoy, alTocar }: { m: MovimientoDeCuenta; hoy: string; alTocar(): void }) {
  const esPlata = m.tipo === 'pago' || m.tipo === 'devolucion' || m.tipo === 'uso';
  const venta = m.ventas.at(-1)!;
  return (
    <li>
      <p><span>{esPlata ? <button type="button" className="enlace" aria-haspopup="dialog" onClick={alTocar}>{quePaso(m)}</button> : <Link className="enlace" to={`/panel/pedidos/${venta.id}`}>{quePaso(m)}</Link>}</span>
        <span className="suave"><Datos de={[dia(m.fecha, hoy), m.medio, m.tipo === 'pago' && m.ventas.length > 1 ? `Por ${m.ventas.length} compras` : `Venta ${venta.numero}`]} /></span>
        {m.detalle && <span className="suave">{m.detalle}</span>}</p>
      <p className="cuenta-queda">{m.queda === 0 ? 'Al día' : <><span className="suave">{m.queda > 0 ? 'Debe' : 'A favor'}</span><span className="precio">{mostrarPrecio(Math.abs(m.queda))}</span></>}</p>
    </li>
  );
}

/** Un pago de su cuenta. Mientras se escribe el monto, muestra a qué compras va. */
function Cobrar({ d, deben, debe, intento, r, guardando }: { d: Route.ComponentProps['loaderData']; deben: Venta[]; debe: number; intento: string; r: Route.ComponentProps['actionData']; guardando: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  const [escrito, setEscrito] = useState<string | null>(null);
  const [de, setDe] = useState(debe);
  if (de !== debe) { setDe(debe); setEscrito(null); }
  if (debe <= 0) return null;
  const monto = escrito ?? escribirPrecio(debe);
  const dia = hoy(d.ahora);
  return (
    <Hoja id="cobrar" borde="inferior" nombre="Cobrar" clase="sumada">
      <div className="hoja-cabeza"><p className="hoja-titulo">Cobrar</p></div>
      <Form ref={form} method="post" className="grupo" noValidate onChange={alCorregir}>
        <input type="hidden" name="intento" value={intento} /><input type="hidden" name="debe" value={debe} />
        <Fichas titulo="Medio de pago" nombre="medio" opciones={d.medios} error={e.medio} />
        <Campo nombre="monto" rotulo="Monto" inputMode="decimal" value={monto} onChange={(x) => setEscrito(x.currentTarget.value)} maxLength={16} autoComplete="off" error={e.monto} />
        {deben.length > 1 && (
          <div className="cuenta-reparto">
            <p className="rotulo">A qué va</p>
            <dl className="cuentas">
              {repartir(deben, Math.min(debe, leerPrecio(monto) || 0)).map(({ venta, va, queda }) => <div key={venta.id}><dt><Datos de={[`Venta ${venta.numero}`, <span className="suave">{queda === 0 ? 'Queda paga' : `Faltan ${mostrarPrecio(queda)}`}</span>]} /></dt><dd className="precio">{mostrarPrecio(va)}</dd></div>)}
            </dl>
            <p className="ayuda">Paga primero la más vieja. Si es por una en particular, cobrala desde esa venta.</p>
          </div>
        )}
        <Campo nombre="fecha" rotulo="Fecha" type="date" opcional min={sumarDias(dia, -365)} max={dia} defaultValue={dia} />
        <div className="sumada-botones"><button type="submit" name="accion" value="cobrar" className="boton principal" aria-busy={guardando}>Anotar el pago</button><button className="boton secundario" {...cierra('cobrar')}>Todavía no</button></div>
      </Form>
    </Hoja>
  );
}
