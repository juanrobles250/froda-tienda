import { randomUUID } from 'node:crypto';
import { useRef, useState, type ReactNode } from 'react';
import { data, Form, Link, redirect, replace, useNavigation, useSearchParams, type ShouldRevalidateFunction } from 'react-router';
import { leerCita } from '../../aplicacion/leer-cita.ts';
import type { CitaEntera } from '../../aplicacion/puertos-panel.ts';
import { AVISOS, aLas, cuando, diaDe, termina, type DiaLibre } from '../../dominio/cita.ts';
import { telefonoWhatsApp } from '../../dominio/contacto.ts';
import { Falla } from '../../dominio/falla.ts';
import { enlaceWhatsApp } from '../../dominio/pedido.ts';
import { cualDia, duracion, fechaYHora, hora, hoy } from '../../dominio/plazo.ts';
import { disponibilidad } from '../../dominio/prenda.ts';
import { enLista, saludo, sinViuda } from '../../dominio/texto.ts';
import { CANALES, NOMBRE_CANAL } from '../../dominio/venta.ts';
import { AlGuardar, Campo, Fichas, useErrores } from '../../presentacion/componentes/campos.tsx';
import { FotoPrenda } from '../../presentacion/componentes/foto.tsx';
import { abre, cerrarHoja, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { diaElegido, Dias, Horas } from '../../presentacion/componentes/horario.tsx';
import { comoQuedo } from '../../presentacion/componentes/renglon-de-cita.tsx';
import { siCambio, sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirPanel, visitaDe } from '../../visita.server.ts';
import { avisoDe, idDe } from './comun.server.ts';
import type { Route } from './+types/cita';

export async function loader({ params, context, request }: Route.LoaderArgs) {
  const panel = await exigirPanel(context, `/panel/citas/${params.id}`);
  const id = params.id === 'nueva' ? null : idDe(params.id);
  const [c, libres, { retiroDireccion }] = await Promise.all([id ? panel.cita(id) : null, panel.libres(id ?? undefined), visitaDe(context).ajustes()]);
  if (id && !c) throw new Response('No está', { status: 404 });
  return { c, libres, direccion: retiroDireccion, intento: randomUUID(), vez: new URL(request.url).searchParams.get('guardada') ?? '', ahora: Date.now() };
}
/** Pasar de un día a otro no vuelve a pedir nada. */
export const shouldRevalidate: ShouldRevalidateFunction = (a) => {
  const sinDia = (u: URL) => { const q = new URLSearchParams(u.search); q.delete('dia'); return `${u.pathname}?${q}`; };
  return siCambio(a) && (!!a.formMethod || a.currentUrl.href === a.nextUrl.href || sinDia(a.currentUrl) !== sinDia(a.nextUrl));
};

type Respuesta = { tipo: 'errores'; errores: Record<string, string> } | ReturnType<typeof avisoDe> | { tipo: 'ocupada'; quienes: { nombre: string; inicio: string }[] };
export async function action({ params, context, request }: Route.ActionArgs) {
  const panel = await exigirPanel(context, `/panel/citas/${params.id}`);
  const id = params.id === 'nueva' ? null : idDe(params.id);
  const f = await request.formData();
  const t = (k: string) => String(f.get(k) ?? '');
  const vez = Date.now().toString(36);
  try {
    if (id && t('accion') === 'cancelar') { await panel.anularCita(id); return replace(`/panel/citas/${id}?guardada=${vez}`); }
    if (id && t('accion') === 'vino') { await panel.marcarCita(id, t('vino') === 'si' ? true : t('vino') === 'no' ? false : null); return replace(`/panel/citas/${id}?guardada=${vez}`); }
    if (id && t('accion') === 'vender') {
      const suya = await panel.cita(id);
      if (suya && diaDe(suya.inicio) <= hoy(Date.now())) await panel.marcarCita(id, true); // Si se la atiende antes del día, la cita sigue en pie.
      return redirect(`/panel/vender?cita=${id}`);
    }
    const r = leerCita(t, id);
    if ('errores' in r) return data<Respuesta>({ tipo: 'errores', errores: r.errores }, { status: 422 });
    const antes = id ? await panel.cita(id) : null;
    const guardada = await panel.guardarCita(r.cita);
    const movida = antes && Date.parse(antes.inicio) !== Date.parse(r.cita.inicio);
    return replace(`/panel/citas/${guardada.id}?guardada=${vez}${movida ? '&movida=si' : ''}`);
  } catch (e) {
    if (e instanceof Falla && e.motivo === 'hora_con_citas') return data<Respuesta>({ tipo: 'ocupada', quienes: e.detalle as { nombre: string; inicio: string }[] }, { status: 409 });
    return data<Respuesta>(avisoDe(e), { status: 409 });
  }
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos guardar. Revisá tu conexión y probá de nuevo: lo que escribiste sigue acá.');
export const meta: Route.MetaFunction = ({ loaderData: d }) => [{ title: `${d?.c ? `Cita de ${d.c.nombre}` : 'Cargar una cita'} · Panel de FRODA` }];

export default function Cita({ loaderData: d, actionData }: Route.ComponentProps) {
  const { c, ahora } = d;
  const [q] = useSearchParams();
  const terminada = !!c && (!!c.cancelo || termina(c.inicio, c.minutos) <= ahora);
  const wa = c && telefonoWhatsApp(c.telefono);
  const esElDia = !!c && diaDe(c.inicio) <= hoy(ahora);
  const [mensaje, boton] = !c ? ['', ''] : c.cancelo === 'clienta' ? [AVISOS.cancelaste(c.nombre, c.inicio, ahora), 'Escribirle'] : c.cancelo ? [AVISOS.cancelada(c.nombre, c.inicio, ahora), 'Avisarle'] : q.has('movida') ? [AVISOS.movida(c.nombre, c.inicio, ahora), 'Avisarle'] : terminada ? [saludo(c.nombre), 'Escribirle'] : [AVISOS.recordar(c.nombre, c.inicio, ahora, d.direccion), 'Recordársela'];
  const historia = c && c.historia.length > 0 && (
    <section aria-labelledby="c-historia">
      <h2 id="c-historia" className="subtitulo">Qué pasó</h2>
      <ul className="historia">{c.historia.map((h, i) => <li key={i}><span>{QUE_PASO[h.que] ?? h.que}{h.quien && `, por ${h.quien}`}</span><span className="suave">{fechaYHora(h.cuando)}</span></li>)}</ul>
    </section>
  );
  return (
    <div className="pagina panel-angosto panel-pedido">
      <p><Link className="texto-boton" to="/panel/citas">Volver a las citas</Link></p>
      <h1 className="titulo">{c?.nombre ?? 'Cargar una cita'}</h1>
      {c && <p className="bajada">{cualDia(diaDe(c.inicio), hoy(ahora))}, {aLas(c.inicio)}. {comoQuedo(c, ahora) ?? `Dura ${duracion(c.minutos)}`}.</p>}
      {c && q.has('movida') && !c.cancelo && <p className="aviso" role="status">Quedó para {cuando(c.inicio, ahora)}. La tienda no le avisa: escribile vos.</p>}
      {c && (
        <div className="fila-botones">
          {wa && !esElDia && <a className="boton principal" href={enlaceWhatsApp(wa, mensaje!)}>{boton}</a>}
          {!c.cancelo && <Form method="post"><button type="submit" name="accion" value="vender" className={esElDia ? 'boton principal ancho-total' : 'boton secundario ancho-total'}>Venderle</button></Form>}
          {wa && esElDia && <a className={c.cancelo ? 'boton principal' : 'boton secundario'} href={enlaceWhatsApp(wa, mensaje!)}>{boton}</a>}
        </div>
      )}
      {c && !c.cancelo && Date.parse(c.inicio) <= ahora && (
        <section aria-labelledby="c-vino">
          <h2 id="c-vino" className="subtitulo">¿Vino?</h2>
          <Form method="post" className="fila-botones" preventScrollReset>
            <input type="hidden" name="accion" value="vino" />
            <button type="submit" name="vino" value="si" className={c.vino === true ? 'boton principal' : 'boton secundario'} aria-pressed={c.vino === true}>Vino</button>
            <button type="submit" name="vino" value="no" className={c.vino === false ? 'boton principal' : 'boton secundario'} aria-pressed={c.vino === false}>No vino</button>
          </Form>
        </section>
      )}
      {c && (c.prenda || c.mensaje) && (
        <section aria-labelledby="c-busca">
          <h2 id="c-busca" className="subtitulo">Qué busca</h2>
          {c.prenda && (
            <div className="resumen-linea"><FotoPrenda foto={c.prenda.fotos[0] ?? null} prenda={c.prenda} lugar="chica" adorno /><p><Link className="nombre-prenda" to={`/panel/prendas/${c.prenda.id}`}>{sinViuda(c.prenda.nombre)}</Link><span className="suave">{{ disponible: 'Está disponible', reservada: 'Está reservada', vendida: 'Ya se vendió' }[disponibilidad(c.prenda)]}</span></p></div>
          )}
          {c.mensaje && <p className="renglones">«{c.mensaje}»</p>}
        </section>
      )}
      {terminada ? historia : <Formulario key={`${c?.id}${d.vez}`} d={d} r={actionData}>{historia}</Formulario>}
      {terminada && actionData?.tipo === 'aviso' && <p className="error" role="alert">{actionData.aviso}</p>}
    </div>
  );
}
const QUE_PASO: Record<string, string> = { 'cita pedida': 'La pidió por la web', 'cita cargada': 'Cargada', 'cita movida': 'Pasada a otro horario', 'cita corregida': 'Corregida', 'cita cancelada': 'Cancelada', 'cita cancelada por la clienta': 'La canceló desde su enlace' };

/** Los datos de la cita. `children` va entre el formulario y la barra de guardar, que queda siempre última. */
function Formulario({ d: { c, libres, intento: nuevo, vez, ahora }, r, children }: { d: { c: CitaEntera | null; libres: DiaLibre[]; intento: string; vez: string; ahora: number }; r: Route.ComponentProps['actionData']; children: ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const guardando = useNavigation().state !== 'idle';
  // Los dos quedan como al abrirla, aunque la página se actualice: repetirla no carga otra, y si otra persona la cambió en el medio, se avisa.
  const [[intento, version]] = useState([nuevo, c?.version]);
  const [mueve, setMueve] = useState(!c);
  const [sucia, setSucia] = useState(false);
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  const ocupada = r?.tipo === 'ocupada' ? r : null;
  return (
    <>
      <Form id="f-cita" ref={form} method="post" noValidate preventScrollReset onChange={(x) => { setSucia(true); alCorregir(x); }}>
        <input type="hidden" name="intento" value={intento} />{c && <input type="hidden" name="version" value={version} />}
        <section className="panel-seccion" aria-labelledby="c-cuando">
          <h2 id="c-cuando" className="subtitulo">Día y hora</h2>
          {mueve ? <Cuando libres={libres} ahora={ahora} errores={e} /> : <><input type="hidden" name="inicio" value={c!.inicio} /><p>{cualDia(diaDe(c!.inicio), hoy(ahora))}, {aLas(c!.inicio)}</p><p><button type="button" className="texto-boton" onClick={() => setMueve(true)}>Pasarla a otro día u hora</button></p></>}
        </section>
        <section className="panel-seccion grupo" aria-labelledby="c-quien">
          <h2 id="c-quien" className="subtitulo">Clienta</h2>
          <Campo nombre="nombre" rotulo="Nombre" defaultValue={c?.nombre} maxLength={80} autoComplete="off" autoCapitalize="words" error={e.nombre} />
          <Campo nombre="telefono" rotulo="Teléfono" opcional type="tel" inputMode="tel" defaultValue={c?.telefono} maxLength={30} autoComplete="off" error={e.telefono} />
          {c?.canal !== 'web' && <Fichas titulo="Por dónde la pidió" nombre="canal" valor={(c?.canal as (typeof CANALES)[number] | undefined) ?? 'whatsapp'} opciones={CANALES.map((x) => ({ valor: x, nombre: NOMBRE_CANAL[x] }))} />}
          <Campo como="textarea" nombre="notas" rotulo="Notas" opcional rows={3} defaultValue={c?.notas} maxLength={1000} ayuda="Qué busca o qué le preparan. Las ven solo ustedes." />
          {c?.ficha && <p><Link className="texto-boton" to={`/panel/clientas/${c.ficha}`}>Ver su ficha</Link></p>}
        </section>
      </Form>
      {c && <CancelarCita c={c} ahora={ahora} />}
      {children}
      <div className="panel-guardar">
        <AlGuardar r={ocupada ? { tipo: 'aviso', aviso: `A esa hora ya está ${enLista(ocupada.quienes.map((x) => `${x.nombre} (${hora(x.inicio)})`))}.` } : r} errores={e}>{sucia ? 'Hay cambios sin guardar.' : vez && 'Guardamos los cambios.'}</AlGuardar>
        <div className="panel-guardar-botones">
          {ocupada && <button type="submit" form="f-cita" name="igual" value="si" className="boton secundario" aria-busy={guardando}>Guardarla igual</button>}
          <button type="submit" form="f-cita" className="boton principal" aria-busy={guardando}>{c ? 'Guardar los cambios' : 'Cargarla'}</button>
        </div>
      </div>
    </>
  );
}

/** Los horarios libres o, si hace falta, cualquier otro. */
function Cuando({ libres, ahora, errores: e }: { libres: DiaLibre[]; ahora: number; errores: Record<string, string> }) {
  const [q] = useSearchParams();
  const [aMano, setAMano] = useState(!libres.length);
  const [tocada, setTocada] = useState('');
  const elegido = diaElegido(libres, q.get('dia'));
  if (aMano || !elegido) {
    return (
      <>
        {!libres.length && <p className="suave">No hay horarios libres cargados: poné el que quieras.</p>}
        <input type="hidden" name="inicio" value="otro" />
        <div className="panel-dos panel-a-mano"><Campo nombre="fecha" rotulo="Día" type="date" min={hoy(ahora)} error={e.fecha} /><Campo nombre="hora" rotulo="Hora" type="time" /></div>
        {elegido && <p><button type="button" className="texto-boton" onClick={() => setAMano(false)}>Ver los horarios libres</button></p>}
      </>
    );
  }
  const con = (dia: string) => { const n = new URLSearchParams(q); n.set('dia', dia); return `?${n}`; };
  return (
    <div className="panel-dias">
      <Dias dias={libres} dia={elegido.dia} a={con} />
      <Horas dia={elegido.dia} horas={elegido.horas} hoy={hoy(ahora)} elegida={elegido.horas.includes(tocada) ? tocada : ''} alElegir={setTocada} error={e.inicio} nivel="h3" />
      <p><button type="button" className="texto-boton" onClick={() => setAMano(true)}>Otra fecha u hora</button></p>
    </div>
  );
}

function CancelarCita({ c, ahora }: { c: CitaEntera; ahora: number }) {
  return (
    <div className="panel-otras">
      <button className="texto-boton" {...abre('cancelar-cita')}>Cancelar la cita</button>
      <Hoja id="cancelar-cita" borde="inferior" nombre="Cancelar la cita" clase="sumada">
        <div className="hoja-cabeza"><p className="hoja-titulo">¿Cancelar la cita de {c.nombre}?</p></div>
        <p>Es para {cuando(c.inicio, ahora)}. El horario vuelve a quedar libre en la tienda. La tienda no le avisa: después te dejamos el mensaje listo.</p>
        <div className="sumada-botones"><button className="boton principal" {...cierra('cancelar-cita')}>Conservarla</button><Form method="post" onSubmit={() => cerrarHoja('cancelar-cita')}><button type="submit" name="accion" value="cancelar" className="boton secundario ancho-total">Cancelarla</button></Form></div>
      </Hoja>
    </div>
  );
}
