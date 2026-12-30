import { useEffect, useRef, useState } from 'react';
import { data, Form, Link, useNavigation } from 'react-router';
import { leerViaje } from '../../aplicacion/leer-prenda.ts';
import type { ViajeDelPanel } from '../../aplicacion/puertos-panel.ts';
import { dia, hoy } from '../../dominio/plazo.ts';
import { AvisoALaVista, Campo, useErrores } from '../../presentacion/componentes/campos.tsx';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { abrirHoja, cerrarHoja, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { siCambio, sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirPanel } from '../../visita.server.ts';
import { idDe, textoDe } from './comun.server.ts';
import type { Route } from './+types/viajes';

export async function loader({ context }: Route.LoaderArgs) { return { viajes: await (await exigirPanel(context, '/panel/viajes')).viajes(), hoy: hoy(Date.now()) }; }
type Respuesta = { tipo: 'hecho'; que: string } | { tipo: 'errores'; errores: Record<string, string> } | { tipo: 'aviso'; aviso: string };
export async function action({ context, request }: Route.ActionArgs) {
  const panel = await exigirPanel(context, '/panel/viajes');
  const f = await request.formData();
  const t = (k: string) => String(f.get(k) ?? '');
  const id = t('id') ? idDe(t('id')) : null;
  try {
    if (t('accion') === 'borrar' && id) { await panel.borrarViaje(id); return data<Respuesta>({ tipo: 'hecho', que: 'Borramos el viaje.' }); }
    const r = leerViaje({ nombre: t('nombre'), fecha: t('fecha') }, hoy(Date.now()), !!id);
    if ('errores' in r) return data<Respuesta>({ tipo: 'errores', errores: { ...r.errores } }, { status: 422 });
    await panel.guardarViaje({ ...r.viaje, id, version: t('version') || null });
    return data<Respuesta>({ tipo: 'hecho', que: id ? 'Guardamos los cambios.' : `Sumamos el viaje «${r.viaje.nombre}».` });
  } catch (e) { return data<Respuesta>({ tipo: 'aviso', aviso: textoDe(e) }, { status: 409 }); }
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos guardar. Revisá tu conexión y probá de nuevo.');
export const shouldRevalidate = siCambio;
export const meta: Route.MetaFunction = () => [{ title: 'Viajes de compra · Panel de FRODA' }];

export default function Viajes({ loaderData: { viajes, hoy: este }, actionData: r }: Route.ComponentProps) {
  // Cada vez que se abre es una hoja nueva: sin lo que quedó escrito ni lo que se contestó en la anterior.
  const [abierto, setAbierto] = useState<{ v: ViajeDelPanel | null; vez: number }>({ v: null, vez: 0 });
  const abrir = (v: ViajeDelPanel | null) => setAbierto((a) => ({ v, vez: a.vez + 1 }));
  return (
    <div className="pagina panel-angosto">
      <div className="cabeza"><h1 className="titulo">Viajes</h1><button type="button" className="boton principal chico" aria-haspopup="dialog" onClick={() => abrir(null)}>Sumar un viaje</button></div>
      <p className="suave">Cada prenda dice de qué viaje es. Con eso se ve cuánto queda de cada compra y cuánto se recuperó.</p>
      {r?.tipo === 'hecho' && <p className="aviso" role="status">{r.que}</p>}
      {viajes.length === 0 && <p className="panel-vacio">Todavía no hay ninguno. También se pueden sumar al cargar una prenda.</p>}
      <ul className="viajes">
        {viajes.map((v) => (
          <li key={v.id}>
            <div className="venta-cabeza"><h2 className="viaje-nombre">{v.nombre}</h2><span className="suave">{v.fecha ? dia(v.fecha, este) : 'Sin fecha'}</span></div>
            <p>{v.prendas === 0 ? 'Todavía no tiene prendas.' : <Datos de={[v.prendas === 1 ? '1 prenda' : `${v.prendas} prendas`, v.unidades === 0 ? 'sin unidades cargadas' : v.unidades === 1 ? '1 unidad' : `${v.unidades} unidades`, v.unidades > 0 && (v.libres === 0 ? 'no queda ninguna para vender' : v.libres === 1 ? 'queda 1 para vender' : `quedan ${v.libres} para vender`)]} />}</p>
            <div className="panel-tiempo">
              {v.prendas > 0 && <><Link className="texto-boton" to={`/panel/prendas?ver=todas&viaje=${v.id}`}>Ver las prendas</Link>{v.libres > 0 && <Link className="texto-boton" to={`/panel/etiquetas?viaje=${v.id}`}>Etiquetas</Link>}</>}
              <button type="button" className="texto-boton" aria-haspopup="dialog" onClick={() => abrir(v)}>Corregir<span className="oculto"> {v.nombre}</span></button>
            </div>
          </li>
        ))}
      </ul>
      <EditarViaje key={abierto.vez} {...abierto} hoy={este} respuesta={r} />
    </div>
  );
}

function EditarViaje({ v, vez, hoy: este, respuesta }: { v: ViajeDelPanel | null; vez: number; hoy: string; respuesta: Respuesta | undefined }) {
  const [alAbrir] = useState(respuesta);
  const r = respuesta === alAbrir ? undefined : respuesta;
  const form = useRef<HTMLFormElement>(null);
  const guardando = useNavigation().state !== 'idle';
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  useEffect(() => { if (vez) abrirHoja('viaje'); }, [vez]);
  useEffect(() => { if (r?.tipo === 'hecho') cerrarHoja('viaje'); }, [r]);
  const titulo = v ? 'Corregir el viaje' : 'Sumar un viaje';
  return (
    <Hoja id="viaje" borde="inferior" nombre={titulo} clase="sumada">
      <div className="hoja-cabeza"><p className="hoja-titulo">{titulo}</p></div>
      <Form ref={form} method="post" className="grupo" noValidate preventScrollReset onChange={alCorregir}>
        <input type="hidden" name="id" value={v?.id ?? ''} /><input type="hidden" name="version" value={v?.version ?? ''} />
        <Campo nombre="nombre" rotulo="Nombre" defaultValue={v?.nombre} maxLength={60} autoComplete="off" error={e.nombre} ayuda="Como le dicen ustedes: así lo van a encontrar al cargar una prenda." />
        <Campo nombre="fecha" rotulo="Cuándo fue" type="date" max={este} defaultValue={v ? v.fecha ?? '' : este} error={e.fecha} ayuda={v && !v.fecha ? 'Si todavía no la saben, puede quedar vacía.' : undefined} />
        {r?.tipo === 'aviso' && <AvisoALaVista por={r} clase="error">{r.aviso}</AvisoALaVista>}
        <div className="sumada-botones"><button type="submit" name="accion" value="guardar" className="boton principal" aria-busy={guardando}>Guardar</button><button className="boton secundario" {...cierra('viaje')}>Volver</button></div>
        {v && v.prendas === 0 && <p><button type="submit" name="accion" value="borrar" className="texto-boton" onClick={(x) => { if (!confirm(`¿Borrar el viaje «${v.nombre}»?`)) x.preventDefault(); }}>Borrar este viaje</button></p>}
      </Form>
    </Hoja>
  );
}
