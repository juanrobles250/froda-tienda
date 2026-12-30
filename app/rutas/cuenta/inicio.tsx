import { data, Form, Link, redirect, useFetcher, useNavigation } from 'react-router';
import { aLas, diaDe } from '../../dominio/cita.ts';
import { PROVINCIAS, soloNumeros } from '../../dominio/contacto.ts';
import { mostrarPrecio } from '../../dominio/dinero.ts';
import { Falla } from '../../dominio/falla.ts';
import { enCurso, NOMBRE_ESTADO } from '../../dominio/pedido.ts';
import { cualDia, fecha, hoy } from '../../dominio/plazo.ts';
import { saludo } from '../../dominio/texto.ts';
import { Campo } from '../../presentacion/componentes/campos.tsx';
import { FotoPrenda } from '../../presentacion/componentes/foto.tsx';
import { abre, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { IconoFlecha } from '../../presentacion/componentes/iconos.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirPersona, guardarSesion, visitaDe } from '../../visita.server.ts';
import type { Route } from './+types/inicio';
import { campo } from './comun.server.ts';

export async function loader({ context }: Route.LoaderArgs) {
  const { id, mail } = await exigirPersona(context, '/cuenta');
  const cuenta = visitaDe(context).servicios.cuenta(id);
  const [pedidos, citas, perfil, rol] = await Promise.all([cuenta.pedidos(), cuenta.citas(), cuenta.perfil(), cuenta.rol()]);
  return { mail, pedidos, citas, perfil, equipo: !!rol, ahora: Date.now() };
}

export async function action({ context, request }: Route.ActionArgs) {
  const { servicios: s, sesion } = visitaDe(context);
  const { id } = await exigirPersona(context, '/cuenta');
  const f = await request.formData();
  const accion = f.get('accion');
  if (accion === 'salir') {
    if (sesion) await s.identidad.salir(sesion);
    throw redirect('/', { headers: { 'Set-Cookie': await guardarSesion(null) } });
  }
  if (accion === 'borrar') {
    // Primero se quitan los datos de los pedidos y después la cuenta: si algo falla en el medio, se puede repetir.
    try { await s.cuenta(id).olvidarme(); } catch (e) {
      if (e instanceof Falla && (e.motivo === 'pedido_en_curso' || e.motivo === 'es_del_equipo')) return data({ espera: true as const }, { status: 409 });
      throw e;
    }
    await s.identidad.borrar(id);
    throw redirect('/', { headers: { 'Set-Cookie': await guardarSesion(null) } });
  }
  const t = (k: string) => campo(f, k, 300).trim();
  const telefono = t('telefono');
  if (telefono && (soloNumeros(telefono).length < 8 || soloNumeros(telefono).length > 15)) return data({ error: 'Escribí el teléfono con la característica, solo números.' }, { status: 422 });
  const d = { calle: t('calle'), piso: t('piso'), localidad: t('localidad'), provincia: PROVINCIAS.includes(t('provincia')) ? t('provincia') : '', codigoPostal: t('codigoPostal'), indicaciones: t('indicaciones') };
  await s.cuenta(id).guardarPerfil({ nombre: t('nombre'), telefono, direccion: Object.values(d).some(Boolean) ? d : null });
  return data({ guardado: true as const });
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos hacerlo. Revisá tu conexión y probá de nuevo.');

export const meta: Route.MetaFunction = () => [{ title: 'Mi cuenta · FRODA' }];

export default function Cuenta({ loaderData: { mail, pedidos, citas, perfil, equipo, ahora }, actionData }: Route.ComponentProps) {
  const [datos, baja] = [useFetcher<typeof clientAction>(), useFetcher<typeof clientAction>()];
  const espera = equipo || pedidos.some((p) => enCurso(p.estado)) || (baja.data && 'espera' in baja.data);
  const saliendo = useNavigation().state !== 'idle';
  const d = perfil?.direccion;
  return (
    <div className="pagina angosta mi-cuenta">
      <h1 className="titulo">{perfil?.nombre ? saludo(perfil.nombre) : 'Tu cuenta'}</h1>
      <p className="suave">{mail}</p>
      {equipo && <p><Link className="boton principal" to="/panel">Ir al panel</Link></p>}

      {citas.length > 0 && (
        <section aria-labelledby="k-citas">
          <h2 id="k-citas" className="subtitulo">{citas.length === 1 ? 'Tu cita' : 'Tus citas'}</h2>
          <ul className="separado">{citas.map((c) => <li key={c.codigo} className="cuenta-cita"><Link to={`/cita/${c.codigo}`}><span className="fuerte">{cualDia(diaDe(c.inicio), hoy(ahora))}, {aLas(c.inicio)}</span><IconoFlecha /></Link></li>)}</ul>
        </section>
      )}

      <section aria-labelledby="k-pedidos">
        <h2 id="k-pedidos" className="subtitulo">Tus pedidos</h2>
        {pedidos.length === 0 ? <><p>Todavía no hiciste pedidos.</p><p><Link className="boton secundario" to="/prendas">Ver la selección</Link></p></> : (
          <ul className="separado">
            {pedidos.map((p) => (
              <li key={p.codigo} className="renglon">
                <FotoPrenda foto={p.prendas[0]?.foto ?? null} prenda={{ nombre: p.prendas[0]?.nombre ?? '', color: '' }} lugar="chica" adorno />
                <div>
                  <h3><Link to={`/pedido/${p.codigo}`}>Pedido {p.numero}</Link></h3>
                  <p className="suave">{fecha(p.creadoEn)}&nbsp;· {p.prendas.length === 1 ? '1 prenda' : `${p.prendas.length} prendas`}&nbsp;· {mostrarPrecio(p.total)}</p>
                  <p className="fuerte">{NOMBRE_ESTADO[p.estado]}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="k-datos">
        <h2 id="k-datos" className="subtitulo">Tus datos</h2>
        <p className="suave">Los completamos solos cuando compres.</p>
        <datos.Form method="post" className="grupo" noValidate>
          <Campo nombre="nombre" rotulo="Nombre y apellido" opcional autoComplete="name" autoCapitalize="words" maxLength={120} defaultValue={perfil?.nombre} />
          <Campo nombre="telefono" rotulo="Teléfono" opcional type="tel" inputMode="tel" autoComplete="tel" maxLength={30} defaultValue={perfil?.telefono} error={datos.data && 'error' in datos.data ? datos.data.error : undefined} />
          <Campo nombre="calle" rotulo="Calle y número" opcional autoComplete="address-line1" maxLength={160} defaultValue={d?.calle} />
          <Campo nombre="piso" rotulo="Piso y departamento" opcional autoComplete="address-line2" maxLength={60} defaultValue={d?.piso} />
          <Campo nombre="localidad" rotulo="Localidad" opcional autoComplete="address-level2" maxLength={100} defaultValue={d?.localidad} />
          <Campo como="select" nombre="provincia" rotulo="Provincia" opcional autoComplete="address-level1" defaultValue={d?.provincia ?? ''}><option value="">Elegí tu provincia</option>{PROVINCIAS.map((p) => <option key={p}>{p}</option>)}</Campo>
          <Campo nombre="codigoPostal" rotulo="Código postal" opcional autoComplete="postal-code" maxLength={12} defaultValue={d?.codigoPostal} />
          <Campo nombre="indicaciones" rotulo="Indicaciones para la entrega" opcional maxLength={300} defaultValue={d?.indicaciones} />
          <SinSenal de={datos.data} />
          <button type="submit" name="accion" value="guardar" className="boton principal" aria-busy={datos.state !== 'idle'}>Guardar mis datos</button>
          <p role="status">{datos.state === 'idle' && datos.data && 'guardado' in datos.data && 'Guardamos tus datos.'}</p>
        </datos.Form>
      </section>

      <section className="cuenta-salir separado">
        <Form method="post"><button type="submit" name="accion" value="salir" className="texto-boton" aria-busy={saliendo}>Salir de mi cuenta</button></Form>
        <button className="texto-boton" {...abre('borrar-cuenta')}>Borrar mi cuenta</button>
        <SinSenal de={actionData} />
      </section>

      <Hoja id="borrar-cuenta" borde="inferior" nombre="Borrar mi cuenta" clase="sumada">
        {espera ? (
          <div role="status">
            <div className="hoja-cabeza"><p className="hoja-titulo">Todavía no se puede borrar</p></div>
            <p>{equipo ? 'Con esta cuenta entrás al panel. Primero, una administradora tiene que sacarte del equipo.'
              : 'Tenés un pedido o una devolución en curso y necesitamos tus datos para terminarlo. Cuando se complete o se cancele, vas a poder borrar la cuenta desde acá.'}</p>
            <div className="sumada-botones"><button className="boton principal" {...cierra('borrar-cuenta')}>Entendido</button></div>
          </div>
        ) : (
          <>
            <div className="hoja-cabeza"><p className="hoja-titulo">¿Borrar tu cuenta?</p></div>
            <p>Borramos tu mail, tus datos y tu dirección. Los pedidos que ya hiciste quedan registrados sin tu nombre.{citas.length > 0 && ' La cita que tenés pedida se cancela.'} No se puede deshacer.</p>
            <SinSenal de={baja.data} />
            <div className="sumada-botones">
              <button className="boton principal" {...cierra('borrar-cuenta')}>Conservar mi cuenta</button>
              <baja.Form method="post"><button type="submit" name="accion" value="borrar" className="boton secundario ancho-total" aria-busy={baja.state !== 'idle'}>Borrarla</button></baja.Form>
            </div>
          </>
        )}
      </Hoja>
    </div>
  );
}

const SinSenal = ({ de }: { de: object | undefined }) => de && 'aviso' in de && <p className="error" role="alert">{String(de.aviso)}</p>;
