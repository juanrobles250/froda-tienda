import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { mostrarPrecio } from '../../dominio/dinero.ts';
import { libres, NOMBRE_FALTA, nombreTalle, SIN_COLOR, sinDefinir, type Falta } from '../../dominio/prenda.ts';
import { hayParaVender, resumenDeStock } from '../../dominio/stock.ts';
import { enLista } from '../../dominio/texto.ts';
import { buscarPrendas, porModelo } from '../../dominio/venta.ts';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { FotoPrenda } from '../../presentacion/componentes/foto.tsx';
import { Solapas } from '../../presentacion/componentes/solapas.tsx';
import { useDeAPocas } from '../../presentacion/de-a-pocas.ts';
import { recordarStock } from '../../presentacion/vuelta.ts';
import { quienEntra } from '../../visita.server.ts';
import type { Route } from './+types/prendas';

export async function loader({ context }: Route.LoaderArgs) {
  const { panel, rol } = await quienEntra(context, '/panel/prendas');
  const [prendas, viajes] = await Promise.all([panel.prendas(), panel.viajes()]);
  return {
    administra: rol === 'administradora', viajes: viajes.map(({ id, nombre }) => ({ id, nombre })),
    prendas: prendas.map(({ id, codigo, modelo, nombre, color, tipo, precio, costo, foto, referencia, estado, viaje, talles }) => ({ id, codigo, modelo, nombre, color, tipo, precio, costo, foto, referencia, estado, viaje, talles: talles.map(({ codigo: c, nombre: n, unidades, vendidas, reservadas }) => ({ codigo: c, nombre: n, unidades, vendidas, reservadas })) })),
  };
}
export const meta: Route.MetaFunction = () => [{ title: 'Stock · Panel de FRODA' }];

type Fila = Route.ComponentProps['loaderData']['prendas'][number];
const suma = (p: Fila, k: 'vendidas' | 'reservadas') => p.talles.reduce((n, t) => n + t[k], 0);
const quedan = (p: Fila) => p.talles.some((t) => t.unidades > t.vendidas);
const VER: { valor: string; nombre: string; es(p: Fila): boolean }[] = [
  { valor: '', nombre: 'Para vender', es: (p) => hayParaVender(p) > 0 }, { valor: 'reservadas', nombre: 'Reservadas', es: (p) => suma(p, 'reservadas') > 0 }, { valor: 'vendidas', nombre: 'Vendidas', es: (p) => !quedan(p) && suma(p, 'vendidas') > 0 },
  { valor: 'borrador', nombre: 'Sin publicar', es: (p) => p.estado === 'borrador' && (quedan(p) || suma(p, 'vendidas') === 0) }, { valor: 'retirada', nombre: 'Fuera de la tienda', es: (p) => p.estado === 'retirada' }, { valor: 'todas', nombre: 'Todas', es: () => true },
];
const [RESUMEN, LISTAS, POR_COMPLETAR] = ['resumen', 'nada', 'por-completar'];
const enDireccion = (c: Record<string, string>): string => { const t = new URLSearchParams(Object.entries(c).filter(([, v]) => v)).toString(); return t ? `?${t}` : '/panel/prendas'; };
/** "Talles S y M" si hay para vender; si no, qué pasó con ella. */
function queHay(p: Fila): string[] {
  const [hay, reservadas, vendidas] = [p.talles.filter((t) => libres(t) > 0), suma(p, 'reservadas'), suma(p, 'vendidas')];
  const partes = [hay.length > 0 && hay.map((t) => `${nombreTalle(t.nombre)}${libres(t) > 1 ? ` × ${libres(t)}` : ''}`).join(', '), reservadas > 0 && (reservadas === 1 ? '1 reservada' : `${reservadas} reservadas`), vendidas > 0 && (vendidas === 1 ? '1 vendida' : `${vendidas} vendidas`)].filter((x) => x !== false);
  return partes.length ? partes : ['Sin unidades'];
}

export default function Stock({ loaderData: { prendas, viajes, administra } }: Route.ComponentProps) {
  const [q, ir] = useSearchParams();
  const { search, hash } = useLocation();
  const navegar = useNavigate();
  useEffect(() => recordarStock(search + hash), [search, hash]);
  const [buscar, setBuscar] = useState('');
  const [cuantas, verMas] = useDeAPocas(40);
  const texto = useDeferredValue(buscar).trim();
  const [pedido, tipo, viaje] = [q.get('ver') ?? '', q.get('tipo') ?? '', q.get('viaje') ?? ''];
  const ver = VER.find((v) => v.valor === pedido) ?? VER[0]!;
  const resumen = pedido === RESUMEN && !texto;
  const delFiltro = useMemo(() => prendas.filter((p) => (!tipo || p.tipo === tipo) && (!viaje || (p.viaje ?? 'sin') === viaje)), [prendas, tipo, viaje]);
  // Los colores de un modelo, juntos: el que sigue al otro no lleva la línea que los separa.
  const lista = useMemo(() => porModelo(texto ? buscarPrendas(prendas, texto) : delFiltro.filter(ver.es)).flatMap((g) => g.map((p, i) => ({ p, sigue: i < g.length - 1 }))), [prendas, delFiltro, texto, ver]);
  const tipos = useMemo(() => [...new Set(prendas.map((p) => p.tipo))].sort((a, b) => a.localeCompare(b, 'es')), [prendas]);
  const nombreDeViaje = useMemo(() => new Map(viajes.map((v) => [v.id, v.nombre])), [viajes]);
  const filtrar = (c: { tipo?: string; viaje?: string }) => ir(new URLSearchParams(Object.entries({ ver: ver.valor, tipo, viaje, ...c }).filter(([, v]) => v)), { replace: true, preventScrollReset: true });
  return (
    <div className="pagina panel-angosto panel-ancho panel-stock">
      <div className="cabeza"><h1 className="titulo">Stock</h1>
        <nav className="stock-atajos" aria-label="Del stock"><Atajos administra={administra} /></nav>
        <Link className="boton principal chico" to="/panel/prendas/nueva">Cargar una prenda</Link></div>
      <div className="elegir-buscar"><label htmlFor="buscar" className="oculto">Buscar en el stock</label><input id="buscar" type="search" className="entrada" placeholder="Nombre, código, color o talle" value={buscar} onChange={(e) => setBuscar(e.currentTarget.value)} autoComplete="off" maxLength={60} /></div>
      <Solapas nombre="Qué prendas ver" actual={texto ? 'busca' : resumen ? RESUMEN : ver.valor} opciones={[
        ...VER.map((v) => { const n = delFiltro.filter(v.es).length; return { valor: v.valor, nombre: n ? `${v.nombre} ${n}` : v.nombre, a: enDireccion({ ver: v.valor, tipo, viaje }) }; }), { valor: RESUMEN, nombre: 'Resumen', a: `?ver=${RESUMEN}` }]} />
      {resumen ? <Resumen prendas={prendas} administra={administra} falta={q.get('falta') ?? ''} alFiltrar={(falta) => navegar({ search: enDireccion({ ver: RESUMEN, falta }), hash: POR_COMPLETAR }, { replace: true, preventScrollReset: true })} /> : (
        <>
          {!texto && (tipos.length > 1 || viajes.length > 0) && (
            <div className="stock-filtros">
              {tipos.length > 1 && <div><label className="oculto" htmlFor="ver-tipo">Tipo de prenda</label><select id="ver-tipo" className="entrada" value={tipo} onChange={(e) => filtrar({ tipo: e.currentTarget.value })}><option value="">Tipo: todos</option>{tipos.map((t) => <option key={t}>{t}</option>)}</select></div>}
              {viajes.length > 0 && <div><label className="oculto" htmlFor="ver-viaje">Viaje de compra</label><select id="ver-viaje" className="entrada" value={viaje} onChange={(e) => filtrar({ viaje: e.currentTarget.value })}><option value="">Viaje: todos</option>{viajes.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}<option value="sin">Sin viaje</option></select></div>}
            </div>
          )}
          <p role="status" className="oculto">{(texto || tipo || viaje) && (lista.length === 1 ? '1 prenda' : `${lista.length} prendas`)}</p>
          {lista.length === 0 && <p className="panel-vacio">{texto ? `No hay nada con «${texto}».` : 'No hay prendas acá.'}</p>}
          {lista.length > 0 && <p className={`stock-columnas${administra ? ' con-costo' : ''}`} aria-hidden="true"><span>Prenda</span><span>Hay</span><span>Viaje</span>{administra && <span>Costo</span>}<span>Precio</span></p>}
          <ul className={`panel-lista stock${administra ? ' con-costo' : ''}`}>
            {lista.slice(0, cuantas).map(({ p, sigue }) => (
              <li key={p.id} className={sigue ? 'renglon sigue' : 'renglon'}>
                <FotoPrenda foto={p.foto ?? p.referencia} prenda={p} lugar="chica" adorno />
                <h2><Link to={`/panel/prendas/${p.id}`}>{p.nombre}</Link></h2>
                <p className="stock-hay"><Datos de={queHay(p)} /></p>
                <p className="stock-datos suave"><Datos de={[p.codigo, p.color, sinDefinir(p.nombre) && p.tipo, p.estado === 'borrador' && ver.valor !== 'borrador' && 'Sin publicar', p.estado === 'retirada' && ver.valor !== 'retirada' && 'Fuera de la tienda']} /></p>
                <p className="stock-viaje suave"><span className="oculto">Viaje: </span>{p.viaje ? nombreDeViaje.get(p.viaje) : 'Sin viaje'}</p>
                {administra && <p className="stock-costo precio suave"><span className="oculto">Costo: </span>{p.costo === null ? 'Sin costo' : mostrarPrecio(p.costo)}</p>}
                <p className="stock-precio precio"><span className="oculto">Precio: </span>{mostrarPrecio(p.precio)}</p>
              </li>
            ))}
          </ul>
          {lista.length > cuantas && <p className="elegir-mas"><button type="button" className="texto-boton" onClick={verMas}>Ver más prendas</button></p>}
        </>
      )}
    </div>
  );
}

const Atajos = ({ administra }: { administra: boolean }) => (
  <>
    <Link className="texto-boton" to="/panel/etiquetas">Etiquetas</Link><Link className="texto-boton" to="/panel/viajes">Viajes</Link>
    {administra && <a className="texto-boton" href="/panel/planillas/stock" download>Bajar la planilla</a>}
  </>
);

/** Cuánto hay, de qué, y qué le falta a cada una para poder publicarse. */
function Resumen({ prendas, administra, falta, alFiltrar }: { prendas: Fila[]; administra: boolean; falta: string; alFiltrar(falta: string): void }) {
  const r = useMemo(() => resumenDeStock(prendas), [prendas]);
  const [cuantas, verMas] = useDeAPocas(12);
  const mayor = Math.max(1, ...r.tipos.map((t) => t.unidades));
  const sinPrecioConCosto = administra && prendas.some((p) => p.precio === null && p.costo !== null && quedan(p));
  const sin = (f: string) => r.porCompletar.filter((x) => (f === LISTAS ? x.faltan.length === 0 : !f || x.faltan.includes(f as Falta)));
  const opciones = [...(Object.keys(NOMBRE_FALTA) as Falta[]).map((f) => ({ valor: f as string, nombre: `Le falta ${NOMBRE_FALTA[f]}`, n: sin(f).length })), { valor: LISTAS, nombre: 'Listas para publicar', n: sin(LISTAS).length }].filter((o) => o.n > 0);
  const completar = sin(opciones.some((o) => o.valor === falta) ? falta : '');
  return (
    <div className="stock-resumen">
      <div>
        <dl className="numeros">
          <div className="numero-principal"><dt>Para vender</dt><dd>{r.unidades === 1 ? '1 unidad' : `${r.unidades} unidades`}</dd><dd className="suave">{r.modelos === 1 ? '1 modelo' : `${r.modelos} modelos`}{r.prendas > r.modelos && `, ${r.prendas} contando cada color`}</dd></div>
          <div><dt>Reservadas</dt><dd>{r.reservadas}</dd></div>
          <div><dt>Suman</dt><dd>{mostrarPrecio(r.valen)}</dd>{r.sinPrecio > 0 && <dd className="suave">Sin contar {r.sinPrecio === 1 ? '1 que no tiene' : `${r.sinPrecio} que no tienen`} precio</dd>}</div>
          <div><dt>Por completar</dt><dd>{r.porCompletar.length}</dd></div>
        </dl>
        {r.tipos.length > 0 && (
          <section className="panel-seccion" aria-labelledby="s-tipos">
            <h2 id="s-tipos" className="subtitulo">Qué hay</h2>
            <ul className="categorias se-tocan">{r.tipos.map((t) => <li key={t.tipo}><Link to={enDireccion({ tipo: t.tipo })}><span>{t.tipo}</span><span className="precio">{t.unidades}<span className="oculto"> para vender</span></span><i style={{ width: `${(t.unidades / mayor) * 100}%` }} /></Link></li>)}</ul>
          </section>
        )}
      </div>
      <div>
        <section className="panel-seccion" aria-labelledby={POR_COMPLETAR}>
          <h2 id={POR_COMPLETAR} className="subtitulo">Por completar</h2>
          {r.porCompletar.length === 0 ? <p className="suave">Todo lo que hay para vender está en la tienda.</p> : (
            <>
              <p className="suave">Están en el stock y todavía no se ven en la tienda.</p>
              {opciones.length > 1 && <div className="stock-filtros"><div><label className="oculto" htmlFor="ver-falta">Qué les falta</label><select id="ver-falta" className="entrada" value={opciones.some((o) => o.valor === falta) ? falta : ''} onChange={(e) => alFiltrar(e.currentTarget.value)}><option value="">Todas, {r.porCompletar.length}</option>{opciones.map((o) => <option key={o.valor} value={o.valor}>{o.nombre}, {o.n}</option>)}</select></div></div>}
              {/* Con la foto: a la que no tiene nombre se la reconoce por ella. */}
              <ul className="panel-lista completar">
                {completar.slice(0, cuantas).map(({ prenda: p, faltan }) => (
                  <li key={p.id} className="renglon">
                    <FotoPrenda foto={p.foto ?? p.referencia} prenda={p} lugar="chica" adorno />
                    <div>
                      <h3><Link to={`/panel/prendas/${p.id}`}>{p.nombre}</Link></h3>
                      <p>{faltan.length ? `Le falta ${enLista(faltan.map((f) => NOMBRE_FALTA[f]))}` : 'Lista para publicar'}</p>
                      <p className="suave"><Datos de={[p.codigo, p.color !== SIN_COLOR && p.color, sinDefinir(p.nombre) && p.tipo]} /></p>
                    </div>
                  </li>
                ))}
              </ul>
              {completar.length > cuantas && <p className="elegir-mas"><button type="button" className="texto-boton" onClick={verMas}>Ver más prendas</button></p>}
            </>
          )}
          {sinPrecioConCosto && <p className="fila-botones"><Link className="boton secundario" to="/panel/precios">Ponerles precio desde el costo</Link></p>}
        </section>
        <p className="panel-otras"><Atajos administra={administra} /></p>
      </div>
    </div>
  );
}
