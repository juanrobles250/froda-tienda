import { randomUUID } from 'node:crypto';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { data, Form, Link, redirect, replace, useBlocker, useNavigation, useRouteLoaderData } from 'react-router';
import { leerPrenda } from '../../aplicacion/leer-prenda.ts';
import { archivosDe } from '../../aplicacion/recibir-foto.ts';
import { esId } from '../../dominio/bolsa.ts';
import { escribirPrecio, leerPrecio, mostrarPlata, mostrarPrecio, precioDesdeCosto } from '../../dominio/dinero.ts';
import { Falla } from '../../dominio/falla.ts';
import { dia, diasEntre, fecha, hoy } from '../../dominio/plazo.ts';
import { libres, NOMBRE_FALTA, nombreTalle, SIN_COLOR, SIN_NOMBRE, sinDefinir, TIPOS_DE_PRENDA, type Falta, type Plano, type PrendaCorta, type TalleContado, type Viaje } from '../../dominio/prenda.ts';
import { porciento } from '../../dominio/finanzas.ts';
import { enLista, sinViuda } from '../../dominio/texto.ts';
import { avisosDeVoz, DESCRIPCION_LARGA, NOMBRE_LARGO } from '../../dominio/voz.ts';
import { AlGuardar, AvisoALaVista, Campo, useErrores } from '../../presentacion/componentes/campos.tsx';
import { ColoresDelModelo } from '../../presentacion/componentes/colores-del-modelo.tsx';
import { ElegirCombina } from '../../presentacion/componentes/elegir-combina.tsx';
import { FotosDelPanel } from '../../presentacion/componentes/fotos-del-panel.tsx';
import { abre, cerrarHoja, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { Tarjeta } from '../../presentacion/componentes/tarjeta.tsx';
import { sinPerderLoEscrito, quedoVieja } from '../../presentacion/sin-conexion.ts';
import { volverAlStock } from '../../presentacion/vuelta.ts';
import { useLoYaEscrito } from '../../presentacion/temprano.ts';
import type { loader as raiz } from '../../root.tsx';
import type { PrendaDelPanel } from '../../aplicacion/puertos-panel.ts';
import { exigirPanel, visitaDe } from '../../visita.server.ts';
import { avisoDe, idDe, textoDe } from './comun.server.ts';
import type { Route } from './+types/prenda';

const NINGUNA: string[] = [];
const VIAJE_RECIENTE = 45; // Días.
const unicos = (l: string[]) => [...new Set(l)].filter((x) => x && !sinDefinir(x)).sort((a, b) => a.localeCompare(b, 'es'));
/** Lo que se escribe en un campo. Lo que no se sabe es un campo vacío, no el corchete. */
const escrito = (x: string | undefined, vacio: string) => (x === undefined || x === vacio ? '' : x);
const esReciente = (v: Pick<Viaje, 'fecha'> | undefined, hoy: string) => !!v?.fecha && diasEntre(v.fecha, hoy) <= VIAJE_RECIENTE;

export async function loader({ params, context, request }: Route.LoaderArgs) {
  const panel = await exigirPanel(context, `/panel/prendas/${params.id}`);
  const esNueva = params.id === 'nueva';
  const q = new URL(request.url).searchParams;
  // "Sumar otro color" trae todo menos el color; "Cargar otra parecida", lo de la misma compra.
  const [color, base] = [q.get('color'), esNueva ? q.get('color') ?? q.get('como') : null];
  const [prenda, como, todas, viajes] = await Promise.all([esNueva ? null : panel.prenda(idDe(params.id)), esId(base) ? panel.prenda(base) : null, panel.prendas(), panel.viajes()]);
  if (!prenda && !esNueva) throw new Response('No está', { status: 404 });
  return {
    prenda, nueva: randomUUID(), viajes: viajes.map(({ id, nombre, fecha }) => ({ id, nombre, fecha })), tipos: unicos([...TIPOS_DE_PRENDA, ...todas.map((p) => p.tipo)]), colores: unicos(todas.map((p) => p.color)), proveedores: unicos(todas.map((p) => p.proveedor)), hoy: hoy(Date.now()),
    como: como && { id: como.id, nombre: como.nombre, tipo: como.tipo, proveedor: como.proveedor, viaje: como.viaje?.id ?? '',
      igual: color ? { colores: [como.color, ...como.colores.map((c) => c.color)], precio: como.precio, costo: como.costo, descripcion: como.descripcion, talles: como.talles.map((t) => ({ nombre: t.nombre, medidas: t.medidas })) } : null },
    // Para combinar se ofrece lo que todavía se puede vender. Las ya elegidas quedan, por si alguna vuelve.
    otras: todas.filter((p) => p.id !== prenda?.id).map((p) => ({ id: p.id, codigo: p.codigo, nombre: p.nombre, color: p.color, tipo: p.tipo, foto: p.foto ?? p.referencia, talles: p.talles.map((t) => ({ nombre: t.nombre })),
      combina: (p.estado !== 'retirada' && p.talles.some((t) => t.unidades > t.vendidas)) || !!prenda?.combina.includes(p.id) })),
    vez: q.get('guardada') ?? '', recien: q.has('publicada'), falta: (q.get('falta') ?? '').split(',').filter((f): f is Falta => f in NOMBRE_FALTA),
  };
}

type Respuesta = { tipo: 'errores'; errores: Record<string, string> } | ReturnType<typeof avisoDe> | { tipo: 'entro'; id: string } | { tipo: 'fotos' | 'colores'; aviso?: string };
/** Vuelve a pedir la página en vez de responder con lo guardado: así los talles nuevos ya traen su número y las unidades son las que quedaron. */
const guardada = (id: string, resto = '') => replace(`/panel/prendas/${id}?guardada=${Date.now().toString(36)}${resto}`);

export async function action({ params, context, request }: Route.ActionArgs) {
  const panel = await exigirPanel(context, `/panel/prendas/${params.id}`);
  const { fotos } = visitaDe(context).servicios;
  const f = await request.formData();
  const t = (k: string) => String(f.get(k) ?? '');
  const accion = t('accion');
  const id = params.id === 'nueva' ? null : idDe(params.id);
  try {
    if (id && accion === 'ordenar') { await panel.ordenarFotos(id, t('ids').split(',').map(idDe)); return data<Respuesta>({ tipo: 'fotos' }); }
    if (id && accion === 'foto') {
      const plano = t('plano');
      const foco = (k: string) => Math.min(100, Math.max(0, Math.round(Number(t(k)) || 0)));
      await panel.cambiarFoto({ id: idDe(t('foto')), alternativo: t('alternativo').slice(0, 200), plano: ['entero', 'medio', 'detalle', 'sola'].includes(plano) ? plano as Plano : null, focoX: foco('focoX'), focoY: foco('focoY') });
      return data<Respuesta>({ tipo: 'fotos' });
    }
    if (id && accion === 'quitar-foto') {
      const foto = await panel.quitarFoto(idDe(t('foto')));
      if (!foto.enPedidos) await fotos.borrar(archivosDe(foto));
      return data<Respuesta>({ tipo: 'fotos' });
    }
    if (id && accion === 'unir') { await panel.unirColor(id, idDe(t('con'))); return data<Respuesta>({ tipo: 'colores' }); }
    if (id && accion === 'separar') { await panel.separarColor(id); return data<Respuesta>({ tipo: 'colores' }); }
    if (id && accion === 'retirar') { await panel.retirar(id); return replace(`/panel/prendas/${id}`); }
    if (id && accion === 'arreglada') { await panel.arreglarFalla(idDe(t('linea'))); return guardada(id); }
    if (id && accion === 'borrar') { const sacadas = await panel.borrarPrenda(id); await fotos.borrar(sacadas.flatMap(archivosDe)); return redirect('/panel/prendas'); }
  } catch (e) { return data<Respuesta>(accion.includes('foto') || accion === 'ordenar' ? { tipo: 'fotos', aviso: textoDe(e) } : accion === 'unir' || accion === 'separar' ? { tipo: 'colores', aviso: textoDe(e) } : avisoDe(e), { status: 409 }); }

  const lista = (k: string) => f.getAll(k).map(String);
  const [nombres, medidas, cuantas, vistas] = [lista('talle-nombre'), lista('talle-medidas'), lista('talle-libres'), lista('talle-vistas')];
  const leida = leerPrenda({
    id, nueva: id ? null : t('nueva') || null, version: id ? t('version') : null, nombre: t('nombre'), tipo: t('tipo'), color: t('color'), precio: t('precio'), descripcion: t('descripcion'),
    talles: lista('talle-id').map((x, i) => ({ id: x, nombre: nombres[i] ?? '', medidas: medidas[i] ?? '', libres: cuantas[i] ?? '', vistas: vistas[i] ?? '' })), combina: lista('combina').map(idDe),
    colorDe: id || !t('colorDe') ? null : idDe(t('colorDe')), borrador: !!id && t('es') === 'borrador', conColores: t('conColores') === 'si', internos: { proveedor: t('proveedor'), viaje: t('viaje') === 'nuevo' || !t('viaje') ? t('viaje') : idDe(t('viaje')), viajeNombre: t('viajeNombre'), viajeFecha: t('viajeFecha'), costo: t('costo'), notas: t('notas') },
  });
  if ('errores' in leida) return data<Respuesta>({ tipo: 'errores', errores: leida.errores }, { status: 422 });
  let nacio: { id: string };
  try { nacio = await panel.guardarPrenda(leida.prenda); } catch (e) {
    if (e instanceof Falla && e.motivo === 'ya_habia_entrado') return data<Respuesta>({ tipo: 'entro', ...(e.detalle as { id: string }) }, { status: 409 });
    return data<Respuesta>(avisoDe(e), { status: 409 });
  }
  let paso = '';
  if (accion === 'publicar') {
    try { await panel.publicar(nacio.id); paso = '&publicada'; } catch (e) { if (e instanceof Falla && e.motivo === 'falta') paso = `&falta=${(e.detalle as Falta[]).join(',')}`; else throw e; }
  }
  return guardada(nacio.id, `${paso}${id ? '' : '#fotos'}`);
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos guardar. Revisá tu conexión y probá de nuevo: lo que escribiste sigue acá.');

export const meta: Route.MetaFunction = ({ loaderData: d }) => [{ title: `${d?.prenda?.nombre ?? 'Prenda nueva'} · Panel de FRODA` }];

/** `vistas` son las unidades que había al abrir la página: se guarda la diferencia, así lo que se vende mientras se edita no se pisa. */
interface FilaTalle { llave: string; id: string; nombre: string; medidas: string; libres: number; vistas: number; tomadas: boolean }
const filaDe = (t: TalleContado): FilaTalle => ({ llave: t.id, id: t.id, nombre: t.nombre ?? '', medidas: t.medidas, libres: libres(t), vistas: libres(t), tomadas: t.vendidas + t.reservadas > 0 });
const filaNueva = (n: number): FilaTalle => ({ llave: `n${n}`, id: '', nombre: '', medidas: '', libres: 1, vistas: 0, tomadas: false });

export default function EditarPrenda({ loaderData: d, actionData }: Route.ComponentProps) {
  const { prenda, vez, recien, falta } = d;
  const vieja = quedoVieja(d);
  const form = useRef<HTMLFormElement>(null);
  const navegando = useNavigation();
  const guardando = navegando.state !== 'idle' && navegando.formMethod === 'POST';
  const [sucia, setSucia] = useState(false);
  const { errores, alCorregir } = useErrores(form, actionData?.tipo === 'errores' ? actionData.errores : undefined);
  const cual = `${prenda?.id}:${vez}`;
  const [vista, setVista] = useState(cual);
  if (cual !== vista) { setVista(cual); setSucia(false); } // Se guardó, o es otra prenda: ya no hay nada pendiente.
  useAvisoAlSalir(sucia);
  const publicada = prenda?.estado === 'publicada';
  return (
    <div className="pagina panel-prenda">
      <p><Link className="texto-boton" to={volverAlStock()}>Volver al stock</Link></p>
      <h1 className="titulo">{prenda?.nombre ?? 'Prenda nueva'}</h1>
      {prenda && (
        <p className="suave">{prenda.codigo}. {publicada ? <>Publicada el {fecha(prenda.publicadaEn!)}. <Link className="enlace" to={`/prendas/${prenda.slug}`}>Verla en la tienda</Link></> : prenda.estado === 'retirada' ? 'Fuera de la tienda.' : 'Sin publicar: todavía no se ve en la tienda.'}</p>
      )}
      {d.como && <p className="aviso">{d.como.igual ? `Es ${d.como.nombre} en otro color. Traemos lo que se repite: revisá las unidades y la descripción.` : `De la misma compra que ${d.como.nombre}: ya tiene el tipo, el proveedor y el viaje.`}</p>}
      {actionData?.tipo === 'entro' && <AvisoALaVista por={actionData}><p>Ya estaba cargada, con lo que escribiste la primera vez. <Link className="enlace" to={`/panel/prendas/${actionData.id}`}>Abrir su ficha</Link></p></AvisoALaVista>}
      {falta.length > 0 && !sucia && <AvisoALaVista por={vez}><p>Guardamos los cambios. Para publicarla falta {enLista(falta.map((f) => NOMBRE_FALTA[f]))}.</p></AvisoALaVista>}

      {prenda && <FotosDelPanel prenda={prenda} aviso={actionData?.tipo === 'fotos' ? actionData.aviso : undefined} />}

      <Form id="f-prenda" ref={form} method="post" noValidate preventScrollReset onChange={(e) => { setSucia(true); alCorregir(e); }}>
        <CamposDePrenda key={cual} d={d} form={form} errores={errores} alTocar={() => setSucia(true)} />
      </Form>
      {prenda && <ColoresDelModelo prenda={prenda} otras={d.otras} respuesta={actionData} />}
      {prenda && prenda.fallas.length > 0 && <ConFallas prenda={prenda} sucia={sucia} />}

      <div className="panel-guardar">
        <AlGuardar r={actionData} errores={errores}>{vieja ? 'Sin conexión: probamos de nuevo en un momento.' : sucia ? 'Hay cambios sin guardar.' : vez && !falta.length && (recien ? 'La publicamos: ya se ve en la tienda.' : 'Guardamos los cambios.')}</AlGuardar>
        <div className="panel-guardar-botones">
          {prenda && !publicada && <button type="submit" form="f-prenda" name="accion" value="guardar" className="boton secundario" aria-busy={guardando}>Guardar</button>}
          <button type="submit" form="f-prenda" name="accion" value={!prenda || publicada ? 'guardar' : 'publicar'} className="boton principal" aria-busy={guardando}>{!prenda ? 'Guardar y sumar fotos' : publicada ? 'Guardar los cambios' : 'Publicar'}</button>
        </div>
      </div>

      {prenda && (
        <section className="panel-otras">
          <Link className="texto-boton" to={`/panel/prendas/nueva?como=${prenda.id}`}>Cargar otra parecida</Link>
          <Link className="texto-boton" to={`/panel/etiquetas?prenda=${prenda.id}`}>Imprimir etiquetas</Link>
          {prenda.conPedidos && <Link className="texto-boton" to={`/panel/pedidos?prenda=${prenda.id}`}>Ver sus ventas</Link>}
          {publicada && <Form method="post"><button type="submit" name="accion" value="retirar" className="texto-boton">Sacarla de la tienda</button></Form>}
          {!prenda.conPedidos && <button className="texto-boton" {...abre('borrar')}>Borrar la prenda</button>}
          <Hoja id="borrar" borde="inferior" nombre="Borrar la prenda" clase="sumada">
            <div className="hoja-cabeza"><p className="hoja-titulo">¿Borrar esta prenda?</p></div>
            <p>Se borran sus datos y sus fotos. No se puede deshacer.</p>
            <div className="sumada-botones"><button className="boton principal" {...cierra('borrar')}>Conservarla</button><Form method="post" onSubmit={() => cerrarHoja('borrar')}><button type="submit" name="accion" value="borrar" className="boton secundario ancho-total">Borrarla</button></Form></div>
          </Hoja>
        </section>
      )}
    </div>
  );
}

/** Las que volvieron con una falla. No están para vender: si una se arregla, vuelve al stock sin contarla como otra compra. */
function ConFallas({ prenda, sucia }: { prenda: PrendaDelPanel; sucia: boolean }) {
  return (
    <section className="panel-seccion" aria-labelledby="f-fallas">
      <h2 id="f-fallas" className="subtitulo">Con una falla</h2>
      <p className="suave">No se cuentan para vender. Cuando una esté arreglada, avisalo acá y vuelve al stock.</p>
      <ul className="movimientos">
        {prenda.fallas.map((x) => (
          <li key={x.linea}>
            <p><span>Talle {nombreTalle(x.talle)}</span><span className="suave">Volvió el {dia(x.volvio)}, de la <Link className="enlace" to={`/panel/pedidos/${x.venta}`}>venta {x.numero}</Link></span></p>
            <Form method="post" preventScrollReset onSubmit={(e) => { if (sucia && !confirm('Hay cambios sin guardar y se van a perder. ¿Seguir igual?')) e.preventDefault(); }}><input type="hidden" name="linea" value={x.linea} /><button type="submit" name="accion" value="arreglada" className="texto-boton">Ya está arreglada</button></Form>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CamposDePrenda({ d: { prenda, nueva, tipos, colores, otras, como, proveedores, viajes, hoy }, form, errores, alTocar }: { d: Route.ComponentProps['loaderData']; form: RefObject<HTMLFormElement | null>; errores: Record<string, string>; alTocar(): void }) {
  const igual = como?.igual; // Es otro color de una que ya está: se repite todo menos el color y las unidades.
  const de = prenda ?? igual;
  const borrador = prenda?.estado === 'borrador';
  const [nombre, setNombre] = useState(escrito(prenda?.nombre ?? (igual ? como!.nombre : ''), SIN_NOMBRE));
  const [descripcion, setDescripcion] = useState(de?.descripcion ?? '');
  const [precio, setPrecio] = useState(de?.precio == null ? '' : escribirPrecio(de.precio));
  const [costo, setCosto] = useState(de?.costo == null ? '' : escribirPrecio(de.costo));
  const [talles, setTalles] = useState<FilaTalle[]>(() => prenda?.talles.map(filaDe) ?? igual?.talles.map((t, i) => ({ ...filaNueva(i), nombre: t.nombre ?? '', medidas: t.medidas })) ?? [filaNueva(0)]);
  // Al cargar lo que se trajo de un viaje, el último ya viene puesto. Uno viejo no: sería adivinar.
  const [viaje, setViaje] = useState(prenda ? prenda.viaje?.id ?? '' : como ? como.viaje : esReciente(viajes[0], hoy) ? viajes[0]!.id : '');
  const elegido = viajes.find((v) => v.id === viaje);
  const administra = useRouteLoaderData<typeof raiz>('root')?.rol === 'administradora'; // El costo no lo ve quien solo vende.
  useLoYaEscrito(form, (f) => {
    const t = (k: string) => String(f.get(k) ?? '');
    const [nombres, medidas] = [f.getAll('talle-nombre').map(String), f.getAll('talle-medidas').map(String)];
    if (t('nombre') === nombre && t('descripcion') === descripcion && t('precio') === precio && t('costo') === costo && t('viaje') === viaje && talles.every((x, i) => x.nombre === nombres[i] && x.medidas === medidas[i])) return;
    setNombre(t('nombre')); setDescripcion(t('descripcion')); setPrecio(t('precio')); setCosto(t('costo')); setViaje(t('viaje'));
    setTalles((l) => l.map((x, i) => ({ ...x, nombre: nombres[i] ?? '', medidas: medidas[i] ?? '' })));
    alTocar();
  });
  const proxima = useRef(talles.length);
  const cambiar = (llave: string, c: Partial<FilaTalle>) => setTalles((l) => l.map((t) => (t.llave === llave ? { ...t, ...c } : t)));
  // Los dos quedan como al abrirla, aunque la página se actualice al sumar una foto: repetir el guardado no crea otra prenda, y si otra persona la cambió en el medio, se avisa.
  const [[nuevaId, version]] = useState([nueva, prenda?.version]);
  const conFalla = prenda?.fallas.length ?? 0;
  const combinables = useMemo(() => otras.filter((p) => p.combina), [otras]);
  const voz = useMemo(() => [...new Set([...avisosDeVoz(nombre), ...avisosDeVoz(descripcion)])], [nombre, descripcion]);
  const monto = leerPrecio(precio) ?? null;
  const costado = leerPrecio(costo) ?? null;
  const doble = costado && monto === null ? precioDesdeCosto(costado, 2) : null;
  const vista: PrendaCorta = {
    id: 'vista', slug: prenda?.slug ?? '', nombre: nombre.trim() || 'Nombre de la prenda', color: prenda?.color ?? '', precio: monto, foto: prenda?.fotos[0] ?? null, disponibilidad: 'disponible',
    talles: talles.map((t) => t.nombre.trim() || '[TALLE]'), unica: talles.reduce((n, t) => n + t.libres, 0) === 1 && !prenda?.colores.length && !igual,
  };
  return (
    <>
      {prenda ? <input type="hidden" name="version" value={version} /> : <input type="hidden" name="nueva" value={nuevaId} />}
      {igual && <input type="hidden" name="colorDe" value={como!.id} />}
      {prenda && <input type="hidden" name="es" value={prenda.estado} />}{!!prenda?.colores.length && <input type="hidden" name="conColores" value="si" />}
      {!prenda && elegido && <p className="suave prenda-viaje">Va al viaje «{elegido.nombre}»{elegido.fecha && `, del ${dia(elegido.fecha, hoy)}`}. <a className="enlace" href="#f-interno">Cambiarlo</a></p>}
      <section className="panel-seccion" aria-labelledby="f-datos">
        <h2 id="f-datos" className="subtitulo">Datos</h2>
        <div className="grupo">
          <Campo como="textarea" rows={2} nombre="nombre" rotulo="Nombre" className="entrada corta" value={nombre} onChange={(e) => setNombre(e.currentTarget.value.replace(/\n/g, ' '))} maxLength={140} autoComplete="off" error={errores.nombre}
            ayuda={nombre.trim().length > NOMBRE_LARGO ? `${nombre.trim().length} letras: es largo. Abajo podés ver cómo queda.` : borrador && !nombre.trim() ? 'Qué es la prenda, sin adjetivos. Se puede completar después: sin el nombre no se publica.' : 'Qué es la prenda, sin adjetivos.'} />
          <div className="panel-dos con-lugar">
            <Campo nombre="tipo" rotulo="Tipo" list="tipos" defaultValue={prenda?.tipo ?? como?.tipo} maxLength={40} autoComplete="off" error={errores.tipo} />
            <Campo nombre="color" rotulo="Color" list="colores" defaultValue={escrito(prenda?.color, SIN_COLOR)} maxLength={40} autoComplete="off" error={errores.color} ayuda={igual ? `Ya está en ${enLista(igual.colores.map((c) => c.toLowerCase()))}.` : borrador && sinDefinir(prenda.color) ? 'Todavía no se sabe. Sin el color no se publica.' : undefined} />
          </div>
          <datalist id="tipos">{tipos.map((t) => <option key={t} value={t} />)}</datalist><datalist id="colores">{colores.map((c) => <option key={c} value={c} />)}</datalist>
          <Campo nombre="precio" rotulo="Precio" opcional inputMode="decimal" value={precio} onChange={(e) => setPrecio(e.currentTarget.value)} maxLength={16} autoComplete="off" error={errores.precio} ayuda={monto === null ? 'Vacío, se muestra [PRECIO].' : `Se ve ${mostrarPrecio(monto)}.`} />
          <Campo como="textarea" nombre="descripcion" rotulo="Descripción" opcional value={descripcion} onChange={(e) => setDescripcion(e.currentTarget.value)} rows={5} maxLength={2000} error={errores.descripcion}
            ayuda={descripcion.length > DESCRIPCION_LARGA ? `${descripcion.length} letras: con dos o tres frases alcanza.` : 'Tela, corte y con qué va. Dos o tres frases.'} />
          {voz.length > 0 && <ul className="aviso" role="status" aria-label="Avisos del manual">{voz.map((v) => <li key={v}>{v}</li>)}</ul>}
        </div>
      </section>

      <section className="panel-seccion" aria-labelledby="f-talles">
        <h2 id="f-talles" className="subtitulo">Talles</h2>
        <p className="suave">{talles.length === 0 ? 'Todavía no tiene ninguno. Sumalos cuando sepas cuántas hay.' : 'Cuántas unidades hay para vender de cada uno. Las reservadas y vendidas no se cuentan.'}{conFalla > 0 && <> <a className="enlace" href="#f-fallas">{conFalla > 1 ? `Hay ${conFalla}` : 'Hay una'} con una falla</a>.</>}</p>
        {talles.map((t, i) => (
          <div key={t.llave} className="panel-talle" role="group" aria-label={`Talle ${t.nombre || i + 1}`}>
            <input type="hidden" name="talle-id" value={t.id} /><input type="hidden" name="talle-vistas" value={t.vistas} />
            <Campo nombre="talle-nombre" rotulo="Talle" value={t.nombre} onChange={(e) => cambiar(t.llave, { nombre: e.currentTarget.value })} maxLength={24} autoComplete="off" autoCapitalize="characters" placeholder="[TALLE]" error={errores[`talle-nombre-${i}`]} />
            <Campo nombre="talle-libres" rotulo="Unidades" type="number" inputMode="numeric" min={0} max={999} defaultValue={t.libres} onChange={(e) => cambiar(t.llave, { libres: e.currentTarget.valueAsNumber || 0 })} error={errores[`talle-libres-${i}`]} />
            <Campo nombre="talle-medidas" rotulo="Medidas" opcional value={t.medidas} onChange={(e) => cambiar(t.llave, { medidas: e.currentTarget.value })} maxLength={320} autoComplete="off" error={errores[`talle-medidas-${i}`]} />
            {(talles.length > 1 || borrador) && !t.tomadas && <button type="button" className="texto-boton" onClick={() => { alTocar(); setTalles((l) => l.filter((x) => x.llave !== t.llave)); }}>Quitar este talle</button>}
          </div>
        ))}
        {errores.talles && <p className="error">{errores.talles}</p>}
        <button type="button" className="boton secundario chico" onClick={() => { alTocar(); setTalles((l) => [...l, filaNueva(proxima.current++)]); }}>{talles.length ? 'Sumar otro talle' : 'Sumar un talle'}</button>
      </section>

      {combinables.length > 0 && (
        <section className="panel-seccion" aria-labelledby="f-combina">
          <h2 id="f-combina" className="subtitulo">Con qué va</h2>
          <p className="suave">Arma el look completo. Aparecen en su página.</p>
          <ElegirCombina prendas={combinables} elegidas={prenda?.combina ?? NINGUNA} />
        </section>
      )}

      <section className="panel-seccion" aria-labelledby="f-interno">
        <h2 id="f-interno" className="subtitulo">Solo para el equipo</h2>
        <p className="suave">Nada de esto se ve en la tienda.</p>
        <div className="grupo">
          <Campo como="select" nombre="viaje" rotulo="Viaje de compra" opcional value={viaje} onChange={(e) => setViaje(e.currentTarget.value)}>
            <option value="">Sin viaje</option><option value="nuevo">Un viaje nuevo</option>
            {viajes.map((v) => <option key={v.id} value={v.id}>{v.nombre}{v.fecha && `, ${dia(v.fecha, hoy)}`}</option>)}
          </Campo>
          {viaje === 'nuevo' && (
            <div className="panel-dos">
              <Campo nombre="viajeNombre" rotulo="Nombre del viaje" maxLength={60} autoComplete="off" error={errores.viajeNombre} />
              <Campo nombre="viajeFecha" rotulo="Cuándo fue" type="date" max={hoy} defaultValue={hoy} error={errores.viajeFecha} />
            </div>
          )}
          {administra && <Campo nombre="costo" rotulo="Costo" opcional inputMode="decimal" value={costo} onChange={(e) => setCosto(e.currentTarget.value)} maxLength={16} autoComplete="off" error={errores.costo} />}
          {monto !== null && costado !== null && <p className="suave pegado">Margen: {mostrarPlata(monto - costado)}, el {porciento(monto - costado, monto)}% del precio.</p>}
          {doble && <p className="pegado"><button type="button" className="texto-boton" onClick={() => { setPrecio(escribirPrecio(doble)); alTocar(); }}>Poner de precio el doble, {mostrarPrecio(doble)}</button></p>}
          <Campo nombre="proveedor" rotulo="Proveedor" opcional list="proveedores" defaultValue={prenda?.proveedor ?? como?.proveedor ?? ''} maxLength={80} autoComplete="off" />
          <datalist id="proveedores">{proveedores.map((x) => <option key={x} value={x} />)}</datalist>
          <Campo como="textarea" nombre="notas" rotulo="Notas" opcional rows={3} defaultValue={prenda?.notas} maxLength={1000} />
        </div>
      </section>

      <section className="panel-seccion" aria-labelledby="f-vista">
        <h2 id="f-vista" className="subtitulo">Así se ve en el celular</h2>
        <div className="vista" inert>
          <div><p className="etiqueta suave">En la selección</p><ul className="vista-grilla"><Tarjeta prenda={vista} grande={false} nivel="h3" suelta /></ul></div>
          <div className="vista-ficha"><p className="etiqueta suave">En su página</p><p className="vista-titulo">{sinViuda(vista.nombre)}</p><p className="precio">{mostrarPrecio(monto)}</p><p className="renglones">{descripcion}</p></div>
        </div>
      </section>
    </>
  );
}

/** Si hay cambios sin guardar, pregunta antes de irse. */
function useAvisoAlSalir(sucia: boolean) {
  const freno = useBlocker(({ currentLocation: a, nextLocation: b, historyAction }) => sucia && a.pathname !== b.pathname && !(historyAction === 'REPLACE') && !confirm('Hay cambios sin guardar. ¿Salir igual?'));
  useEffect(() => { if (freno.state === 'blocked') freno.reset(); }, [freno]);
  useEffect(() => {
    if (!sucia) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', avisar);
    return () => removeEventListener('beforeunload', avisar);
  }, [sucia]);
}
