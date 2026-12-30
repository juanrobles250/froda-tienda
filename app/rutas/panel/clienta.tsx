import { randomUUID } from 'node:crypto';
import { useRef, useState } from 'react';
import { data, Form, Link, redirect, replace, useNavigation, useRouteLoaderData } from 'react-router';
import { leerClienta } from '../../aplicacion/leer-clienta.ts';
import { telefonoWhatsApp } from '../../dominio/contacto.ts';
import { mostrarPrecio } from '../../dominio/dinero.ts';
import { Falla } from '../../dominio/falla.ts';
import { enlaceWhatsApp } from '../../dominio/pedido.ts';
import { dia, hoy } from '../../dominio/plazo.ts';
import { saludo } from '../../dominio/texto.ts';
import type { loader as raiz } from '../../root.tsx';
import { AlGuardar, AvisoALaVista, Campo, Tilde, useErrores } from '../../presentacion/componentes/campos.tsx';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { abre, cerrarHoja, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { RenglonDeCita } from '../../presentacion/componentes/renglon-de-cita.tsx';
import { RenglonDeVenta } from '../../presentacion/componentes/renglon-de-venta.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirPanel } from '../../visita.server.ts';
import { avisoDe, idDe } from './comun.server.ts';
import type { Route } from './+types/clienta';

export async function loader({ params, context, request }: Route.LoaderArgs) {
  const panel = await exigirPanel(context, `/panel/clientas/${params.id}`);
  const c = params.id === 'nueva' ? null : await panel.clienta(idDe(params.id));
  if (!c && params.id !== 'nueva') throw new Response('No está', { status: 404 });
  return { c, nueva: randomUUID(), vez: new URL(request.url).searchParams.get('guardada') ?? '', ahora: Date.now() };
}

type Respuesta = { tipo: 'errores'; errores: Record<string, string> } | ReturnType<typeof avisoDe> | { tipo: 'repetida'; id: string; nombre: string } | { tipo: 'entro'; id: string };
export async function action({ params, context, request }: Route.ActionArgs) {
  const panel = await exigirPanel(context, `/panel/clientas/${params.id}`);
  const f = await request.formData();
  const t = (k: string) => String(f.get(k) ?? '');
  const id = params.id === 'nueva' ? null : idDe(params.id);
  try {
    if (id && t('accion') === 'borrar') { await panel.borrarClienta(id); return redirect('/panel/clientas'); }
    const r = leerClienta(t, id);
    if ('errores' in r) return data<Respuesta>({ tipo: 'errores', errores: r.errores }, { status: 422 });
    const guardada = await panel.guardarClienta(r.clienta);
    return replace(`/panel/clientas/${guardada.id}?guardada=${Date.now().toString(36)}`);
  } catch (e) {
    if (e instanceof Falla && e.motivo === 'clienta_repetida') return data<Respuesta>({ tipo: 'repetida', ...(e.detalle as { id: string; nombre: string }) }, { status: 409 });
    if (e instanceof Falla && e.motivo === 'ya_habia_entrado') return data<Respuesta>({ tipo: 'entro', ...(e.detalle as { id: string }) }, { status: 409 });
    return data<Respuesta>(avisoDe(e), { status: 409 });
  }
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos guardar. Revisá tu conexión y probá de nuevo: lo que escribiste sigue acá.');
export const meta: Route.MetaFunction = ({ loaderData: d }) => [{ title: `${d?.c?.nombre ?? 'Clienta nueva'} · Panel de FRODA` }];

export default function Clienta({ loaderData: { c, nueva, vez, ahora }, actionData: r }: Route.ComponentProps) {
  const form = useRef<HTMLFormElement>(null);
  const guardando = useNavigation().state !== 'idle';
  const administra = useRouteLoaderData<typeof raiz>('root')?.rol === 'administradora';
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  const [sucia, setSucia] = useState('');
  const [nace] = useState(nueva);
  const cambio = sucia === `si${vez}`;
  const wa = c && telefonoWhatsApp(c.telefono);
  return (
    <div className="pagina panel-angosto panel-pedido">
      <p><Link className="texto-boton" to="/panel/clientas">Volver a las clientas</Link></p>
      <h1 className="titulo">{c?.nombre ?? 'Clienta nueva'}</h1>
      {c && <p className="bajada">{c.compras === 0 ? 'Sin compras' : <Datos de={[<><strong className="precio">{mostrarPrecio(c.comprado)}</strong> en {c.compras === 1 ? '1 compra' : `${c.compras} compras`}</>, `${c.compras === 1 ? 'el' : 'la última, el'} ${dia(c.ultima!, hoy(ahora))}`]} />}</p>}
      {c && <p className="fila-botones"><Link className="boton principal" to={`/panel/vender?clienta=${c.id}`}>Venderle</Link>{wa && <a className="boton secundario" href={enlaceWhatsApp(wa, saludo(c.nombre))}>Escribirle</a>}</p>}
      {c && c.ventas.length > 0 && (
        <div className="venta-falta cuenta-corta">
          <p>{c.debe || c.aFavor ? <>{c.debe > 0 && <span>Debe <strong className="precio">{mostrarPrecio(c.debe)}</strong></span>}{c.aFavor > 0 && <span>Tiene a favor <strong className="precio">{mostrarPrecio(c.aFavor)}</strong></span>}</> : <>Su cuenta <strong>Al día</strong></>}</p>
          <Link className="boton secundario" to="cuenta">Ver su cuenta</Link>
        </div>
      )}
      {c?.web && <p className="suave cuenta-web">Tiene cuenta en la tienda desde el {dia(c.web.desde, hoy(ahora))}. Entra con {c.web.mail}.</p>}
      {r?.tipo === 'repetida' && <AvisoALaVista por={r}><p>Ya hay una clienta con ese teléfono o ese mail: <Link className="enlace" to={`/panel/clientas/${r.id}`}>{r.nombre}</Link>.</p></AvisoALaVista>}
      {r?.tipo === 'entro' && <AvisoALaVista por={r}><p>Ya estaba cargada, con lo que escribiste la primera vez. <Link className="enlace" to={`/panel/clientas/${r.id}`}>Abrir su ficha</Link></p></AvisoALaVista>}
      <Form id="f-clienta" ref={form} method="post" noValidate preventScrollReset onChange={(x) => { setSucia(`si${vez}`); alCorregir(x); }}>
        <section key={`${c?.id}${vez}`} className="panel-seccion grupo" aria-labelledby="k-datos">
          <h2 id="k-datos" className="subtitulo">Datos</h2>
          {c ? <input type="hidden" name="version" value={c.version} /> : <input type="hidden" name="nueva" value={nace} />}
          <Campo nombre="nombre" rotulo="Nombre" defaultValue={c?.nombre} maxLength={120} autoComplete="off" autoCapitalize="words" error={e.nombre} />
          <Campo nombre="telefono" rotulo="Teléfono" opcional type="tel" inputMode="tel" defaultValue={c?.telefono} maxLength={30} autoComplete="off" error={e.telefono} />
          <Campo nombre="instagram" rotulo="Instagram" opcional defaultValue={c?.instagram} maxLength={80} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          <Campo nombre="mail" rotulo="Mail" opcional type="email" inputMode="email" defaultValue={c?.mail} maxLength={200} autoComplete="off" error={e.mail} />
          <Campo nombre="localidad" rotulo="Localidad" opcional defaultValue={c?.localidad} maxLength={100} autoComplete="off" />
          <Campo nombre="talles" rotulo="Talles que usa" opcional defaultValue={c?.talles} maxLength={100} autoComplete="off" />
          <Campo como="textarea" nombre="notas" rotulo="Notas" opcional rows={4} defaultValue={c?.notas} maxLength={1000} ayuda="Colores, looks que le gustaron, fechas. El cuerpo no se comenta, tampoco acá." />
          <Tilde nombre="aceptaDatos" titulo="Aceptó que guardemos sus datos" puesto={c?.aceptaDatos ?? false}>Para contactarla. Si pide que la borremos, se borra.</Tilde>
        </section>
      </Form>
      {c && c.citas.length > 0 && <section aria-labelledby="k-citas"><h2 id="k-citas" className="subtitulo">{c.citas.length === 1 ? 'Su cita' : 'Sus citas'}</h2><ul className="panel-lista">{c.citas.map((x) => <RenglonDeCita key={x.id} conDia c={x} ahora={ahora} />)}</ul></section>}
      {c && c.ventas.length > 0 && <section aria-labelledby="k-ventas"><h2 id="k-ventas" className="subtitulo">Sus compras</h2><ul className="panel-lista">{c.ventas.map((v) => <RenglonDeVenta key={v.id} enSuFicha v={v} ahora={ahora} nivel="h3" />)}</ul></section>}
      {c && administra && (
        <div className="panel-otras">
          <button className="texto-boton" {...abre('borrar')}>Borrar sus datos</button>
          <Hoja id="borrar" borde="inferior" nombre="Borrar sus datos" clase="sumada">
            <div className="hoja-cabeza"><p className="hoja-titulo">¿Borrar los datos de {c.nombre}?</p></div>
            <p>Sus compras quedan en las cuentas, sin su nombre ni su teléfono. Si tiene una cuenta en la tienda, la borra ella desde ahí. No se puede deshacer.</p>
            <div className="sumada-botones"><button className="boton principal" {...cierra('borrar')}>Conservarlos</button><Form method="post" onSubmit={() => cerrarHoja('borrar')}><button type="submit" name="accion" value="borrar" className="boton secundario ancho-total">Borrarlos</button></Form></div>
          </Hoja>
        </div>
      )}
      <div className="panel-guardar">
        <AlGuardar r={r} errores={e}>{cambio ? 'Hay cambios sin guardar.' : vez && 'Guardamos los cambios.'}</AlGuardar>
        <div className="panel-guardar-botones"><button type="submit" form="f-clienta" className="boton principal" aria-busy={guardando}>{c ? 'Guardar los cambios' : 'Cargarla'}</button></div>
      </div>
    </div>
  );
}
