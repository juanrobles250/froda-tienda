import { useDeferredValue, useMemo, useState } from 'react';
import { Link, useRouteLoaderData, useSearchParams } from 'react-router';
import type { CuentaPendiente } from '../../aplicacion/puertos-panel.ts';
import { mostrarPrecio } from '../../dominio/dinero.ts';
import { dia, hoy } from '../../dominio/plazo.ts';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { buscarClientas } from '../../presentacion/componentes/elegir-clienta.tsx';
import { RenglonDeVenta } from '../../presentacion/componentes/renglon-de-venta.tsx';
import { Solapas } from '../../presentacion/componentes/solapas.tsx';
import { useDeAPocas } from '../../presentacion/de-a-pocas.ts';
import type { loader as raiz } from '../../root.tsx';
import { exigirPanel } from '../../visita.server.ts';
import type { Route } from './+types/clientas';

export async function loader({ context, request }: Route.LoaderArgs) {
  const panel = await exigirPanel(context, '/panel/clientas');
  const ver = new URL(request.url).searchParams.get('ver');
  const [clientas, cuentas, web] = await Promise.all([panel.clientas(), ver === 'cuentas' ? panel.cuentas() : null, ver === 'web' ? panel.cuentasWeb() : null]);
  return { clientas, cuentas, web, ahora: Date.now() };
}
export const meta: Route.MetaFunction = () => [{ title: 'Clientas · Panel de FRODA' }];

const VER = [{ valor: 'todas', nombre: 'Todas', a: '/panel/clientas' }, { valor: 'cuentas', nombre: 'Cuentas', a: '?ver=cuentas' }, { valor: 'web', nombre: 'En la web', a: '?ver=web' }];
const deVarias = (n: number) => (n === 1 ? '1 clienta' : `${n} clientas`);

export default function Clientas({ loaderData: { clientas, cuentas, web, ahora } }: Route.ComponentProps) {
  const [q] = useSearchParams();
  const { conMails } = useRouteLoaderData<typeof raiz>('root')!;
  const [buscar, setBuscar] = useState('');
  const [cuantas, verMas] = useDeAPocas(40);
  const escrito = useDeferredValue(buscar).trim();
  const texto = escrito.length < 2 ? '' : escrito;
  const ver = VER.find((v) => v.valor === q.get('ver'))?.valor ?? 'todas';
  const actual = hoy(ahora);
  const halladas = useMemo(() => (texto ? buscarClientas(clientas, texto) : clientas), [clientas, texto]);
  // Lo que se busca, se busca en la solapa abierta.
  const deLaWeb = useMemo(() => (web && texto ? buscarClientas(web, texto) : web), [web, texto]);
  const pendientes = useMemo(() => {
    if (!cuentas || !texto) return cuentas;
    const son = new Set(halladas.map((c) => c.id)), es = (c: CuentaPendiente) => son.has(c.id);
    return { deben: cuentas.deben.filter(es), aFavor: cuentas.aFavor.filter(es), sinClienta: [] };
  }, [cuentas, texto, halladas]);
  const n = pendientes ? new Set([...pendientes.deben, ...pendientes.aFavor].map((c) => c.id)).size : (deLaWeb ?? halladas).length;
  const largo = pendientes ? Math.max(pendientes.deben.length, pendientes.aFavor.length, pendientes.sinClienta.length) : n;
  return (
    <div className="pagina panel-angosto">
      <div className="cabeza"><h1 className="titulo">Clientas</h1><Link className="boton principal chico" to="/panel/clientas/nueva">Cargar una clienta</Link></div>
      <div className="elegir-buscar"><label htmlFor="buscar" className="oculto">Buscar una clienta</label><input id="buscar" type="search" className="entrada" placeholder={web ? 'Nombre o mail' : 'Nombre, teléfono o Instagram'} value={buscar} onChange={(e) => setBuscar(e.currentTarget.value)} autoComplete="off" maxLength={60} /></div>
      <Solapas nombre="Qué ver de las clientas" actual={ver} opciones={VER} />
      <p role="status" className="oculto">{texto && deVarias(n)}</p>
      {texto && n === 0 && <p className="panel-vacio">No hay ninguna con «{texto}»{pendientes ? ' que tenga algo pendiente' : web ? ' entre las que tienen cuenta' : ''}.</p>}

      {pendientes && <Cuentas c={pendientes} buscando={!!texto} cuantas={cuantas} hoy={actual} ahora={ahora} />}

      {deLaWeb && (
        <>
          {!texto && <p className="solapa-dice suave">{deLaWeb.length ? 'Las que crearon su cuenta en la tienda y confirmaron su mail. Su contraseña no la ve nadie: si la olvida, pide otra desde «Entrar».' : conMails ? 'Todavía nadie creó su cuenta en la tienda.' : 'Todavía no pueden crear su cuenta: hace falta conectar un servicio que mande los mails. Para comprar no la necesitan.'}</p>}
          <ul className="panel-lista de-texto">
            {deLaWeb.slice(0, cuantas).map((w) => (
              <li key={w.id} className="renglon">
                <div>
                  <h2>{w.ficha ? <Link to={`/panel/clientas/${w.ficha}`}>{w.nombre || w.mail}</Link> : w.nombre || w.mail}</h2>
                  {w.nombre && <p className="de-mail">{w.mail}</p>}
                  <p className="suave"><Datos de={[`Desde el ${dia(w.desde, actual)}`, w.pedidos === 0 ? 'Sin pedidos' : w.pedidos === 1 ? '1 pedido' : `${w.pedidos} pedidos`]} /></p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {ver === 'todas' && (
        <>
          {clientas.length === 0 && <p className="panel-vacio">Se cargan solas con cada venta en la que ponés el nombre, y con las compras de la web ya pagas.</p>}
          <ul className="panel-lista de-texto">
            {halladas.slice(0, cuantas).map((c) => (
              <li key={c.id} className="renglon">
                <div>
                  <div className="venta-cabeza"><h2><Link to={`/panel/clientas/${c.id}`}>{c.nombre}</Link></h2>{c.comprado > 0 && <span className="precio">{mostrarPrecio(c.comprado)}</span>}</div>
                  <p className="suave">{c.compras === 0 ? 'Sin compras' : <Datos de={[c.compras === 1 ? '1 compra' : `${c.compras} compras`, `${c.compras === 1 ? 'el' : 'la última, el'} ${dia(c.ultima!, actual)}`]} />}</p>
                  {(c.debe > 0 || c.aFavor > 0) && <p><Datos de={[c.debe > 0 && `Debe ${mostrarPrecio(c.debe)}`, c.aFavor > 0 && `A favor ${mostrarPrecio(c.aFavor)}`]} /></p>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {largo > cuantas && <p className="elegir-mas"><button type="button" className="texto-boton" onClick={verMas}>Ver más clientas</button></p>}
    </div>
  );
}

type Pendientes = NonNullable<Route.ComponentProps['loaderData']['cuentas']>;
const total = (l: { monto: number }[]) => mostrarPrecio(l.reduce((n, c) => n + c.monto, 0));

/** Quiénes deben y quiénes tienen algo a favor. Los totales son los mismos de Hoy. */
function Cuentas({ c, buscando, cuantas, hoy, ahora }: { c: Pendientes; buscando: boolean; cuantas: number; hoy: string; ahora: number }) {
  const lista = (l: CuentaPendiente[]) => (
    <ul className="panel-lista de-texto">
      {l.slice(0, cuantas).map((x) => (
        <li key={x.id} className="renglon">
          <div>
            <div className="venta-cabeza"><h3><Link to={`/panel/clientas/${x.id}/cuenta`}>{x.nombre}</Link></h3><span className="precio">{mostrarPrecio(x.monto)}</span></div>
            <p className="suave"><Datos de={[x.compras === 1 ? '1 compra' : `${x.compras} compras`, `${x.compras === 1 ? 'del' : 'desde el'} ${dia(x.desde, hoy)}`]} /></p>
          </div>
        </li>
      ))}
    </ul>
  );
  if (!buscando && c.deben.length + c.aFavor.length + c.sinClienta.length === 0) return <p className="panel-vacio">Están todas al día. Cuando una venta quede sin terminar de cobrar, o con plata a favor de la clienta, aparece acá.</p>;
  return (
    <>
      {c.deben.length > 0 && (
        <section aria-labelledby="k-deben">
          <h2 id="k-deben" className={buscando ? 'subtitulo solapa-dice' : 'oculto'}>Por cobrar</h2>
          {!buscando && <dl className="numeros"><div className="numero-principal"><dt>Por cobrar</dt><dd>{total(c.deben)}</dd><dd className="suave">{deVarias(c.deben.length)}</dd></div></dl>}
          {lista(c.deben)}
        </section>
      )}
      {c.aFavor.length > 0 && (
        <section className="panel-seccion" aria-labelledby="k-favor">
          <div className="lista-cabeza"><h2 id="k-favor" className="subtitulo">A favor de clientas</h2>{!buscando && <span className="precio">{total(c.aFavor)}</span>}</div>
          {lista(c.aFavor)}
        </section>
      )}
      {c.sinClienta.length > 0 && (
        <section className="panel-seccion" aria-labelledby="k-nadie">
          <h2 id="k-nadie" className="subtitulo">Sin clienta</h2>
          <p className="suave">Tienen plata pendiente y no dicen de quién son. Abrilas y poné su nombre en «Corregir los datos».</p>
          <ul className="panel-lista">{c.sinClienta.slice(0, cuantas).map((v) => <RenglonDeVenta key={v.id} v={v} ahora={ahora} nivel="h3" />)}</ul>
        </section>
      )}
    </>
  );
}
