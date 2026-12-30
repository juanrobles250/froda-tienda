import { useEffect, useRef, useState, type FormEvent } from 'react';
import { data, Link, replace, useActionData, useFetcher, useNavigate, useNavigation, useSearchParams, useSubmit } from 'react-router';
import { cuentaEscrita, leerVenta, ventaEscrita } from '../../aplicacion/leer-venta.ts';
import { leerPrenda } from '../../aplicacion/leer-prenda.ts';
import { PROVINCIAS } from '../../dominio/contacto.ts';
import { escribirPrecio, mostrarPrecio } from '../../dominio/dinero.ts';
import { Falla } from '../../dominio/falla.ts';
import { hoy, sumarDias } from '../../dominio/plazo.ts';
import { nombreTalle } from '../../dominio/prenda.ts';
import { sinViuda } from '../../dominio/texto.ts';
import { CANALES, NOMBRE_CANAL, NOMBRE_SALIDA, type QuienLaTiene, type Salida } from '../../dominio/venta.ts';
import { useAlDia } from '../../presentacion/al-dia.ts';
import { useAncha } from '../../presentacion/pantalla-ancha.ts';
import { olvidarVenta, useBorrador, type Borrador } from '../../presentacion/borrador.ts';
import { nuevoId } from '../../presentacion/intento.ts';
import { AvisoALaVista, Campo, Fichas, Tilde, useErrores } from '../../presentacion/componentes/campos.tsx';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { ElegirClienta } from '../../presentacion/componentes/elegir-clienta.tsx';
import { ElegirPrendas, Reservada, talleEn, type Elegida } from '../../presentacion/componentes/elegir-prendas.tsx';
import { FotoPrenda } from '../../presentacion/componentes/foto.tsx';
import { abre, cerrarHoja, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { sinPerderLoEscrito, siCambio, quedoVieja } from '../../presentacion/sin-conexion.ts';
import { anotar } from '../../infraestructura/anotar.server.ts';
import { exigirPanel, visitaDe } from '../../visita.server.ts';
import { idDe, textoDe } from './comun.server.ts';
import type { Route } from './+types/vender';

export async function loader({ context, request }: Route.LoaderArgs) {
  const panel = await exigirPanel(context, '/panel/vender');
  const cita = new URL(request.url).searchParams.get('cita');
  const [prendas, medios, clientas, c] = await Promise.all([panel.paraVender(), panel.medios(), panel.clientas(), cita ? panel.cita(idDe(cita)) : null]);
  return {
    // Desde una cita: la venta ya es para quien vino.
    cita: c && { id: c.id, para: c.ficha ? { ficha: c.ficha } : { ficha: '', nombre: c.nombre, telefono: c.telefono } },
    prendas, medios: medios.filter((m) => m.activo).map(({ id, nombre }) => ({ valor: id, nombre })), clientas: clientas.map(({ id, nombre, telefono, instagram, debe, aFavor }) => ({ id, nombre, telefono, instagram, debe, aFavor })),
    tipos: [...new Set(prendas.map((p) => p.tipo))].sort((a, b) => a.localeCompare(b, 'es')), ahora: Date.now(),
  };
}

interface Ocupada { prenda: string; talle: string | null; ventas: QuienLaTiene[] }
type Respuesta = { tipo: 'errores'; errores: Record<string, string> } | { tipo: 'aviso'; aviso: string } | { tipo: 'ocupada'; cuales: Ocupada[] }
  | { tipo: 'entro'; id: string; numero: number; intento: string };
type Cargada = { tipo: 'cargada'; talle: string } | { tipo: 'entro'; id: string } | { tipo: 'errores'; errores: Record<string, string> } | { tipo: 'aviso'; aviso: string };

export async function action({ context, request }: Route.ActionArgs) {
  const panel = await exigirPanel(context, '/panel/vender');
  const { servicios: s, sitio } = visitaDe(context);
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) {
    // Una prenda que no estaba cargada: entra sin publicar, con lo justo para poder venderla.
    const f = await request.formData();
    const t = (k: string) => String(f.get(k) ?? '');
    const r = leerPrenda({ id: null, nueva: t('nueva'), version: null, nombre: t('nombre'), tipo: t('tipo'), color: t('color'), precio: t('precio'), descripcion: '', talles: [{ id: '', nombre: t('talle'), medidas: '', libres: '1', vistas: '0' }], combina: [] });
    if ('errores' in r) return data<Cargada>({ tipo: 'errores', errores: r.errores }, { status: 422 });
    try {
      const { id } = await panel.guardarPrenda(r.prenda);
      return data<Cargada>({ tipo: 'cargada', talle: (await panel.prenda(id))!.talles[0]!.id });
    } catch (e) { return data<Cargada>(e instanceof Falla && e.motivo === 'ya_habia_entrado' ? { tipo: 'entro', ...(e.detalle as { id: string }) } : { tipo: 'aviso', aviso: textoDe(e) }, { status: 409 }); }
  }
  const r = leerVenta(ventaEscrita(await request.json()), hoy(Date.now()));
  if ('errores' in r) return data<Respuesta>({ tipo: 'errores', errores: r.errores }, { status: 422 });
  let id: string;
  try { ({ id } = await panel.registrar(r.venta)); } catch (e) {
    if (e instanceof Falla && e.motivo === 'ocupada') return data<Respuesta>({ tipo: 'ocupada', cuales: e.detalle as Ocupada[] }, { status: 409 });
    if (e instanceof Falla && e.motivo === 'ya_habia_entrado') return data<Respuesta>({ tipo: 'entro', ...(e.detalle as { id: string; numero: number }), intento: r.venta.intento }, { status: 409 });
    return data<Respuesta>({ tipo: 'aviso', aviso: textoDe(e) }, { status: 409 });
  }
  void s.mantenimiento(sitio).catch((e: unknown) => anotar('mails', e));
  return replace(`/panel/pedidos/${id}?recien`);
}
const SIN_SENAL = 'No llegó la respuesta. Tocá de nuevo: si ya había entrado, no se repite.';
export const clientAction = async ({ serverAction }: Route.ClientActionArgs) => {
  try { return await sinPerderLoEscrito(() => serverAction(), SIN_SENAL); } catch (e) {
    if (e instanceof Response && e.status >= 300 && e.status < 400) olvidarVenta(); // Ya entró.
    throw e;
  }
};

export const shouldRevalidate = siCambio;

export const meta: Route.MetaFunction = () => [{ title: 'Vender · Panel de FRODA' }];

export default function Vender({ loaderData: d }: Route.ComponentProps) {
  const [q, ir] = useSearchParams();
  const ancha = useAncha();
  const [v, cambiar, vaciar] = useBorrador();
  const vieja = quedoVieja(d);
  useAlDia();
  // Desde la ficha de una clienta: la venta ya es para ella.
  const para = q.get('clienta');
  useEffect(() => { if (para) cambiar({ ficha: para }); }, [para, cambiar]);
  const { cita } = d;
  useEffect(() => { if (cita) cambiar(cita.para); }, [cita?.id, cambiar]);
  const enCuenta = q.get('paso') === 'cuenta' && v.lineas.length > 0;
  const antes = useRef(enCuenta);
  useEffect(() => { if (antes.current !== enCuenta) { antes.current = enCuenta; document.getElementById('contenido')?.focus({ preventScroll: true }); } }, [enCuenta]);
  const poner = ({ prenda: p, talle: t }: Elegida) => cambiar((b) => ({ lineas: [...b.lineas, { talle: t.id, precio: p.precio === null ? '' : escribirPrecio(p.precio), nombre: p.nombre, color: p.color, nombreTalle: t.nombre, foto: p.foto }] }));
  const sacar = (talle: string) => cambiar((b) => ({ lineas: b.lineas.filter((l) => l.talle !== talle) }));
  const cuenta = <Cuenta d={d} v={v} cambiar={cambiar} vaciar={vaciar} poner={poner} vieja={vieja} alLado={ancha} />;
  if (enCuenta && !ancha) return cuenta;
  // Lo que se leyó antes de entrar se suma una vez: después sale de la dirección, así recargar no lo repite.
  const entro = () => ir((t) => { t.delete('sumar'); t.delete('escanear'); return t; }, { replace: true, preventScrollReset: true });
  return (
    <div className="vender-dos">
      <Elegir d={d} v={v} cambiar={cambiar} poner={poner} sacar={sacar} codigo={v.intento ? q.get('sumar') : null} escanear={q.has('escanear')} alEntrar={entro} />
      {/* En la computadora la cuenta va al lado de la lista. En el celular es el paso siguiente. */}
      <aside className="vender-cuenta" aria-label="La cuenta">{ancha && v.lineas.length > 0 ? cuenta : <><h2 className="subtitulo">La cuenta</h2><p className="suave">Tocá el talle de lo que se lleva, o leé la etiqueta con el lector.</p></>}</aside>
    </div>
  );
}

type Datos = Route.ComponentProps['loaderData'];
type Cambiar = ReturnType<typeof useBorrador>[1];

function Elegir({ d, v, cambiar, poner, sacar, codigo, escanear, alEntrar }: { d: Datos; v: Borrador; cambiar: Cambiar; poner(e: Elegida): void; sacar(talle: string): void; codigo: string | null; escanear: boolean; alEntrar(): void }) {
  const ir = useNavigate();
  const { total } = cuentaEscrita(v);
  const elegida = d.clientas.find((c) => c.id === v.ficha);
  const para = elegida?.nombre ?? v.nombre.trim();
  const seguir = (medio?: string) => {
    if (medio) cambiar({ pagos: [{ medio, monto: null }], sinElegirPago: false });
    void ir('/panel/vender?paso=cuenta');
  };
  return (
    <div className="pagina panel-angosto panel-vender">
      <h1 className="titulo">Vender</h1>
      {para && <p className="suave">Para {para}{elegida && elegida.aFavor > 0 && <>, que tiene <span className="precio">{mostrarPrecio(elegida.aFavor)}</span> a favor</>}. <button type="button" className="texto-boton en-linea" onClick={() => cambiar({ ficha: '', nombre: '', telefono: '' })}>Es para otra</button></p>}
      <ElegirPrendas prendas={d.prendas} elegidas={v.lineas.map((l) => l.talle)} ahora={d.ahora} vender={{ alSumar: poner, codigo, escanear, alEntrar }} alTocar={(e) => { if (v.lineas.some((l) => l.talle === e.talle.id)) sacar(e.talle.id); else poner(e); }}>
        <p className="elegir-mas"><button className="texto-boton" {...abre('sin-cargar')}>No está en la lista</button></p>
      </ElegirPrendas>
      <SinCargar d={d} poner={poner} />
      {v.lineas.length > 0 && (
        <div className="panel-guardar vender-barra">
          <div className="vender-resumen">
            <p role="status"><span className="fuerte">{v.lineas.length === 1 ? '1 prenda' : `${v.lineas.length} prendas`}</span> <span className="precio">{mostrarPrecio(total)}</span></p>
            <button type="button" className="texto-boton" onClick={() => seguir()}>Ver la cuenta</button>
          </div>
          <p id="como-paga" className="suave vender-pregunta">¿Cómo paga?</p>
          <div className="panel-guardar-botones" role="group" aria-labelledby="como-paga">
            {d.medios.slice(0, 2).map((m) => <button key={m.valor} type="button" className="boton principal" onClick={() => seguir(m.valor)}>{m.nombre}</button>)}
          </div>
        </div>
      )}
    </div>
  );
}

/** Lo que está en el perchero y nadie cargó: con cuatro datos ya se puede vender. */
function SinCargar({ d, poner }: { d: Datos; poner(e: Elegida): void }) {
  const f = useFetcher<Cargada>();
  const form = useRef<HTMLFormElement>(null);
  const [nueva, setNueva] = useState('');
  useEffect(() => setNueva(nuevoId()), []);
  const r = f.data;
  const { errores, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  // Al cargarse, la lista se vuelve a pedir: cuando aparece ahí, se suma sola a la cuenta.
  const [puesta, setPuesta] = useState('');
  useEffect(() => {
    if (r?.tipo !== 'cargada' || r.talle === puesta) return;
    const e = talleEn(d.prendas, r.talle);
    if (!e) return;
    setPuesta(r.talle); setNueva(nuevoId()); poner(e); form.current?.reset(); cerrarHoja('sin-cargar');
  }, [r, d.prendas, puesta, poner]);
  // Ya había entrado: lo que se escriba ahora es otra prenda.
  useEffect(() => { if (r?.tipo === 'entro') { setNueva(nuevoId()); form.current?.reset(); } }, [r]);
  return (
    <Hoja id="sin-cargar" borde="inferior" nombre="Cargar la prenda" clase="sumada">
      <div className="hoja-cabeza"><p className="hoja-titulo">Cargala ahora</p></div>
      <f.Form ref={form} method="post" className="grupo" noValidate onChange={alCorregir}>
        <input type="hidden" name="nueva" value={nueva} />
        <Campo nombre="nombre" rotulo="Qué es" maxLength={120} autoComplete="off" error={errores.nombre} />
        <div className="panel-dos">
          <Campo nombre="tipo" rotulo="Tipo" list="tipos" maxLength={40} autoComplete="off" error={errores.tipo} />
          <Campo nombre="color" rotulo="Color" maxLength={40} autoComplete="off" error={errores.color} />
          <Campo nombre="talle" rotulo="Talle" opcional maxLength={24} autoComplete="off" autoCapitalize="characters" error={errores['talle-nombre-0']} />
          <Campo nombre="precio" rotulo="Precio" opcional inputMode="decimal" maxLength={16} autoComplete="off" error={errores.precio} />
        </div>
        <datalist id="tipos">{d.tipos.map((t) => <option key={t} value={t} />)}</datalist>
        <p className="suave">Queda en el stock sin publicar. Después le podés sumar fotos y los demás datos.</p>
        {r?.tipo === 'aviso' && <AvisoALaVista por={r} clase="error">{r.aviso}</AvisoALaVista>}
        {r?.tipo === 'entro' && <AvisoALaVista por={r}><p>Ya estaba cargada, con lo que escribiste la primera vez. Buscala en la lista o <Link className="enlace" to={`/panel/prendas/${r.id}`}>abrí su ficha</Link> para corregirla.</p></AvisoALaVista>}
        <div className="sumada-botones"><button type="submit" className="boton principal" aria-busy={f.state !== 'idle'}>Cargarla y sumarla</button><button className="boton secundario" {...cierra('sin-cargar')}>Volver</button></div>
      </f.Form>
    </Hoja>
  );
}

function Cuenta({ d, v, cambiar, vaciar, poner, vieja, alLado }: { d: Datos; v: Borrador; cambiar: Cambiar; vaciar(): void; poner(e: Elegida): void; vieja: boolean; alLado: boolean }) {
  const respuesta = useActionData<Respuesta>();
  const mandar = useSubmit();
  const mandando = useNavigation().state !== 'idle';
  const form = useRef<HTMLFormElement>(null);
  const [propios, setPropios] = useState<Record<string, string>>();
  const [deServidor, setDeServidor] = useState(respuesta);
  if (respuesta !== deServidor) { setDeServidor(respuesta); setPropios(respuesta?.tipo === 'errores' ? respuesta.errores : undefined); }
  const { errores: e, alCorregir } = useErrores(form, propios);
  // Lo que tiene a favor se usa si se marcó para ella: con otra clienta, la marca no vale.
  const elegida = d.clientas.find((x) => x.id === v.ficha);
  const escrita = { ...v, aFavor: elegida && v.usaAFavor === elegida.id ? elegida.aFavor : 0 };
  const c = cuentaEscrita(escrita);
  const alcanza = c.aFavor > 0 && c.aFavor === c.total;
  const dia = hoy(d.ahora);
  const esReserva = v.salida !== 'llevada' && c.saldo > 0;
  const linea = (i: number, precio: string) => cambiar((b) => ({ lineas: b.lineas.map((l, k) => (k === i ? { ...l, precio } : l)) }));
  const pago = (i: number, p: { medio?: string; monto?: string | null }) => cambiar((b) => ({ pagos: b.pagos.map((x, k) => (k === i ? { ...x, ...p } : x)) }));
  const nombreMedio = (id: string) => d.medios.find((m) => m.valor === id)?.nombre ?? '';

  const registrar = (ev: FormEvent) => {
    ev.preventDefault();
    if (mandando) return;
    const r = leerVenta(escrita, dia);
    const errores = { ...('errores' in r ? r.errores : {}), ...(v.sinElegirPago && !alcanza ? { pago: 'Elegí cómo paga.' } : {}) };
    if (Object.keys(errores).length) { setPropios({ ...errores }); return; }
    void mandar(JSON.parse(JSON.stringify({ ...escrita, lineas: v.lineas.map(({ talle, precio }) => ({ talle, precio })) })) as never, { method: 'post', encType: 'application/json' });
  };

  return (
    <div className={alLado ? 'panel-cuenta' : 'pagina panel-angosto panel-cuenta'}>
      {alLado ? <h2 className="subtitulo">La cuenta</h2> : <><p><Link className="texto-boton" to="/panel/vender">Sumar otra prenda</Link></p><h1 className="titulo">La cuenta</h1></>}
      {respuesta?.tipo === 'ocupada' && (
        <AvisoALaVista por={respuesta}>
          <p className="fuerte">No la registramos: {respuesta.cuales.length > 1 ? 'hay prendas que ya no están libres.' : 'esa prenda ya no está libre.'}</p>
          {respuesta.cuales.map((o) => <Reservada key={o.prenda + (o.talle ?? '')} prenda={{ nombre: o.prenda }} talle={{ nombre: o.talle }} reservas={o.ventas} ahora={d.ahora} />)}
        </AvisoALaVista>
      )}
      {respuesta?.tipo === 'entro' && respuesta.intento === v.intento && (
        <AvisoALaVista por={respuesta} clase="aviso venta-hecha">
          <p className="fuerte">La que mandaste antes ya había entrado: es la venta {respuesta.numero}.</p>
          <p>Lo que cambiaste después no se guardó. Corregilo desde esa venta.</p>
          <p className="venta-hecha-botones"><Link className="boton principal" to={`/panel/pedidos/${respuesta.id}`} onClick={olvidarVenta}>Ver esa venta</Link><button type="button" className="boton secundario" onClick={() => cambiar({ intento: nuevoId() })}>Esta es otra</button></p>
        </AvisoALaVista>
      )}
      {/* Una venta se registra con su botón. Enter en un campo no la manda: un lector termina con Enter lo que lee. */}
      <form id="f-venta" ref={form} onSubmit={registrar} noValidate onChange={alCorregir} onKeyDown={(x) => { if (x.key === 'Enter' && x.target instanceof HTMLInputElement) x.preventDefault(); }}>
        <ul className="cuenta-lineas" aria-label="Qué se lleva">
          {v.lineas.map((l, i) => {
            const hay = talleEn(d.prendas, l.talle);
            const iguales = v.lineas.filter((x) => x.talle === l.talle).length;
            return (
              <li key={`${l.talle}-${i}`}>
                <FotoPrenda foto={l.foto} prenda={l} lugar="chica" adorno />
                <div className="cuenta-prenda">
                  <p>{sinViuda(l.nombre)}</p>
                  <p className="suave"><Datos de={[l.color, `Talle ${nombreTalle(l.nombreTalle)}`]} /></p>
                </div>
                <div className="cuenta-precio"><Campo nombre={`precio-${i}`} rotulo="Precio" inputMode="decimal" value={l.precio} onChange={(x) => linea(i, x.currentTarget.value)} maxLength={16} autoComplete="off" placeholder="[PRECIO]" error={e[`precio-${i}`]} /></div>
                <div className="cuenta-acciones">
                  <button type="button" className="texto-boton" onClick={() => cambiar((b) => ({ lineas: b.lineas.filter((_, k) => k !== i) }))}>Quitar</button>
                  {hay && hay.talle.libres > iguales && v.lineas.findIndex((x) => x.talle === l.talle) === i && <button type="button" className="texto-boton" onClick={() => poner(hay)}>Sumar otra igual</button>}
                </div>
              </li>
            );
          })}
        </ul>

        <section className="panel-seccion grupo" aria-labelledby="v-pago">
          <h2 id="v-pago" className="subtitulo">Cómo paga</h2>
          {alcanza ? <p>Queda paga con lo que tenía a favor.</p> : <>
          <Fichas titulo="Medio de pago" nombre="pago" error={e.pago} valor={v.sinElegirPago ? undefined : v.pagos[0]?.medio ?? 'no'} opciones={[...d.medios, { valor: 'no', nombre: 'Todavía no paga' }]}
            alElegir={(m) => cambiar((b) => ({ sinElegirPago: false, pagos: m === 'no' ? [] : [{ medio: m, monto: b.pagos[0]?.monto ?? null }, ...b.pagos.slice(1)] }))} />
          {v.pagos.map((p, i) => (
            <div key={i} className={v.pagos.length > 1 ? 'panel-dos' : undefined}>
              {i > 0 && <Campo como="select" nombre={`medio-${i}`} rotulo="Y con" value={p.medio} onChange={(x) => pago(i, { medio: x.currentTarget.value })}>{d.medios.map((m) => <option key={m.valor} value={m.valor}>{m.nombre}</option>)}</Campo>}
              <Campo nombre={`monto-${i}`} rotulo={v.pagos.length > 1 && i === 0 ? `En ${nombreMedio(p.medio).toLowerCase()}` : i > 0 ? 'Monto' : 'Cuánto paga'} inputMode="decimal" value={p.monto ?? (c.pagos[i] ? escribirPrecio(c.pagos[i]) : '')} onChange={(x) => pago(i, { monto: x.currentTarget.value })} maxLength={16} autoComplete="off" error={e[`monto-${i}`]} />
            </div>
          ))}
          {v.pagos.length === 1 && d.medios.length > 1 && <p className="pegado"><button type="button" className="texto-boton" onClick={() => cambiar((b) => ({ pagos: [{ ...b.pagos[0]!, monto: '' }, { medio: d.medios.find((m) => m.valor !== b.pagos[0]!.medio)!.valor, monto: null }] }))}>Paga una parte con otro medio</button></p>}
          {v.pagos.length > 1 && <p className="pegado"><button type="button" className="texto-boton" onClick={() => cambiar((b) => ({ pagos: [{ ...b.pagos[0]!, monto: null }] }))}>Paga todo con {nombreMedio(v.pagos[0]!.medio).toLowerCase()}</button></p>}
          </>}
        </section>

        <section className="panel-seccion grupo" aria-labelledby="v-entrega">
          <h2 id="v-entrega" className="subtitulo">Cómo fue</h2>
          <Fichas titulo="Por dónde compró" nombre="canal" valor={v.canal} opciones={CANALES.map((x) => ({ valor: x, nombre: NOMBRE_CANAL[x] }))}
            alElegir={(canal) => cambiar((b) => ({ canal, salida: canal === 'showroom' ? 'llevada' : b.salida === 'llevada' ? 'envio' : b.salida }))} />
          <Fichas titulo="Cómo la recibe" nombre="salida" valor={v.salida} opciones={(['llevada', 'retira', 'envio'] as Salida[]).map((x) => ({ valor: x, nombre: NOMBRE_SALIDA[x] }))} alElegir={(salida) => cambiar({ salida })} />
          {v.salida !== 'llevada' && !v.sinElegirPago && v.pagos.length === 0 && !c.aFavor && <Campo nombre="hasta" rotulo="Se la guardamos hasta" opcional type="date" min={dia} max={sumarDias(dia, 365)} value={v.hasta} onChange={(x) => cambiar({ hasta: x.currentTarget.value })} error={e.hasta} ayuda="Al terminar ese día se suelta sola. Vacío, queda reservada hasta que la cobren o la cancelen." />}
          {v.salida === 'envio' && (
            <>
              <div className="panel-dos">
                <Campo nombre="envio" rotulo="Costo del envío" opcional inputMode="decimal" value={v.envio} onChange={(x) => cambiar({ envio: x.currentTarget.value })} maxLength={16} autoComplete="off" error={e.envio} />
                <Campo nombre="envioForma" rotulo="Cómo sale" opcional value={v.envioForma} onChange={(x) => cambiar({ envioForma: x.currentTarget.value })} maxLength={60} autoComplete="off" />
              </div>
              <Direccion v={v} cambiar={cambiar} />
            </>
          )}
        </section>

        <section className="panel-seccion grupo" aria-labelledby="v-clienta">
          <h2 id="v-clienta" className="subtitulo">Clienta</h2>
          <ElegirClienta clientas={d.clientas} v={v} cambiar={cambiar} errores={e} />
          {elegida && elegida.debe > 0 && <p>Debe <span className="precio">{mostrarPrecio(elegida.debe)}</span> de antes.</p>}
          {elegida && elegida.aFavor > 0 && <Tilde nombre="usaAFavor" titulo={`Usar los ${mostrarPrecio(elegida.aFavor)} que tiene a favor`} checked={v.usaAFavor === elegida.id} onChange={(x) => cambiar({ usaAFavor: x.currentTarget.checked ? elegida.id : '' })}>No suma en la caja: esa plata ya había entrado.</Tilde>}
        </section>

        <details className="panel-seccion mas-datos" open={!!(e.descuento || e.fecha) || undefined}>
          <summary>Descuento, fecha y notas</summary>
          <div className="grupo">
            <Campo nombre="descuento" rotulo="Descuento" opcional value={v.descuento} onChange={(x) => cambiar({ descuento: x.currentTarget.value })} maxLength={16} autoComplete="off" error={e.descuento} ayuda="Un monto o un porcentaje, por ejemplo 10%." />
            <Campo nombre="fecha" rotulo="Fecha de la venta" type="date" opcional min={sumarDias(dia, -365)} max={dia} value={v.fecha || dia} onChange={(x) => cambiar({ fecha: x.currentTarget.value })} error={e.fecha} />
            <Campo como="textarea" nombre="notas" rotulo="Notas" opcional rows={3} value={v.notas} onChange={(x) => cambiar({ notas: x.currentTarget.value })} maxLength={1000} ayuda="Las ve solo el equipo." />
          </div>
        </details>
      </form>
      <p className="panel-otras"><button type="button" className="texto-boton" onClick={() => { if (confirm('¿Vaciar la cuenta?')) vaciar(); }}>Vaciar la cuenta</button></p>

      <div className="panel-guardar cuenta-barra">
        <dl className="cuentas">
          {c.descuento > 0 && <div><dt>Descuento</dt><dd className="precio">− {mostrarPrecio(c.descuento)}</dd></div>}
          {c.envio > 0 && <div><dt>Envío</dt><dd className="precio">{mostrarPrecio(c.envio)}</dd></div>}
          <div className="cuentas-total"><dt>Total</dt><dd className="precio">{mostrarPrecio(c.total)}</dd></div>
          {c.aFavor > 0 && <div><dt>Usa a favor</dt><dd className="precio">− {mostrarPrecio(c.aFavor)}</dd></div>}
          {c.aFavor > 0 && c.total > c.aFavor && (v.sinElegirPago || c.cobrado > c.aFavor) && <div><dt>{v.sinElegirPago ? 'Falta pagar' : 'Paga ahora'}</dt><dd className="precio">{mostrarPrecio(v.sinElegirPago ? c.saldo : c.cobrado - c.aFavor)}</dd></div>}
          {/* A la vista al registrar: es fácil olvidarse de que lo tenía. */}
          {elegida && elegida.aFavor > 0 && !c.aFavor && <div><dt>Tiene a favor, sin usar</dt><dd className="precio">{mostrarPrecio(elegida.aFavor)}</dd></div>}
          {!v.sinElegirPago && c.saldo > 0 && <div><dt>{v.pagos.length || c.aFavor ? 'Queda debiendo' : 'Sin cobrar'}</dt><dd className="precio">{mostrarPrecio(c.saldo)}</dd></div>}
        </dl>
        <p role="status" className={respuesta?.tipo === 'aviso' ? 'error' : 'suave'}>{respuesta?.tipo === 'aviso' ? respuesta.aviso : Object.keys(e).length ? 'Falta revisar lo marcado.' : vieja ? 'Sin conexión: probamos de nuevo en un momento.' : ''}</p>
        <div className="panel-guardar-botones"><button type="submit" form="f-venta" className="boton principal" aria-busy={mandando}>{esReserva ? 'Registrar la reserva' : 'Registrar la venta'}</button></div>
      </div>
    </div>
  );
}

function Direccion({ v, cambiar }: { v: Borrador; cambiar: Cambiar }) {
  const d = v.direccion;
  const poner = (k: keyof typeof d) => (x: { currentTarget: { value: string } }) => cambiar({ direccion: { ...d, [k]: x.currentTarget.value } });
  return (
    <details className="mas-datos">
      <summary>Dirección</summary>
      <div className="grupo">
        <Campo nombre="calle" rotulo="Calle y número" opcional value={d.calle} onChange={poner('calle')} maxLength={160} autoComplete="off" />
        <Campo nombre="piso" rotulo="Piso y departamento" opcional value={d.piso} onChange={poner('piso')} maxLength={60} autoComplete="off" />
        <Campo nombre="localidad" rotulo="Localidad" opcional value={d.localidad} onChange={poner('localidad')} maxLength={100} autoComplete="off" />
        <Campo como="select" nombre="provincia" rotulo="Provincia" opcional value={d.provincia} onChange={poner('provincia')}><option value="">Elegí la provincia</option>{PROVINCIAS.map((p) => <option key={p}>{p}</option>)}</Campo>
        <Campo nombre="codigoPostal" rotulo="Código postal" opcional value={d.codigoPostal} onChange={poner('codigoPostal')} maxLength={12} autoComplete="off" />
        <Campo nombre="indicaciones" rotulo="Indicaciones" opcional value={d.indicaciones} onChange={poner('indicaciones')} maxLength={300} autoComplete="off" />
      </div>
    </details>
  );
}
