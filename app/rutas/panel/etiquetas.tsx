import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useRouteLoaderData, useSearchParams, type LinksFunction } from 'react-router';
import type { loader as raiz } from '../../root.tsx';
import estilos from '../../presentacion/estilos/etiquetas.css?url';
import { libres, nombreTalle } from '../../dominio/prenda.ts';
import { sinViuda } from '../../dominio/texto.ts';
import { buscarPrendas, porModelo } from '../../dominio/venta.ts';
import { Fichas, Tilde } from '../../presentacion/componentes/campos.tsx';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { Etiqueta, type ParaEtiqueta } from '../../presentacion/componentes/etiqueta.tsx';
import { exigirPanel } from '../../visita.server.ts';
import type { Route } from './+types/etiquetas';

export async function loader({ context }: Route.LoaderArgs) {
  const panel = await exigirPanel(context, '/panel/etiquetas');
  const [prendas, viajes] = await Promise.all([panel.prendas(), panel.viajes()]);
  return {
    viajes: viajes.filter((v) => v.libres > 0).map(({ id, nombre }) => ({ id, nombre })),
    // Lo que se vendió no necesita etiqueta. Lo reservado sí: sigue en el perchero.
    prendas: prendas.filter((p) => p.talles.some((t) => t.unidades > t.vendidas)).map(({ id, codigo, modelo, nombre, color, tipo, precio, viaje, talles }) => ({ id, codigo, modelo, nombre, color, tipo, precio, viaje,
      talles: talles.filter((t) => t.unidades > t.vendidas).map((t) => ({ codigo: t.codigo, nombre: t.nombre, hay: libres(t) + t.reservadas })) })),
  };
}
export const links: LinksFunction = () => [{ rel: 'stylesheet', href: estilos }];
export const meta: Route.MetaFunction = () => [{ title: 'Etiquetas · Panel de FRODA' }];

type Prenda = Route.ComponentProps['loaderData']['prendas'][number];
type Papel = 'rollo' | 'hoja';
type Cuantas = Record<string, number>;
const [POR_HOJA, POCAS, TOPE, LLAVE] = [36, 12, 99, 'froda-etiquetas'];
const unaPorUnidad = (prendas: Prenda[]): Cuantas => Object.fromEntries(prendas.flatMap((p) => p.talles.map((t) => [t.codigo, t.hay])));

export default function Etiquetas({ loaderData: { prendas, viajes } }: Route.ComponentProps) {
  const [q] = useSearchParams();
  const [desdePrenda, desdeViaje] = [q.get('prenda'), q.get('viaje')];
  const { sitio } = useRouteLoaderData<typeof raiz>('root')!;
  const [cuantas, setCuantas] = useState<Cuantas>(() => (desdePrenda || desdeViaje ? unaPorUnidad(prendas.filter((p) => (desdePrenda ? p.id === desdePrenda : p.viaje === desdeViaje))) : {}));
  const [conPrecio, setConPrecio] = useState(true);
  const [papel, setPapel] = useState<Papel>('rollo');
  // La impresora es siempre la misma: se acuerda de cómo se imprimió la última vez.
  useEffect(() => { try { const x = JSON.parse(localStorage.getItem(LLAVE) ?? '{}') as { papel?: unknown; conPrecio?: unknown }; if (x.papel === 'hoja') setPapel('hoja'); if (x.conPrecio === false) setConPrecio(false); } catch { /* Sin nada guardado, quedan las de siempre. */ } }, []);
  const recordar = (c: { papel?: Papel; conPrecio?: boolean }) => {
    if (c.papel) setPapel(c.papel);
    if (c.conPrecio !== undefined) setConPrecio(c.conPrecio);
    try { localStorage.setItem(LLAVE, JSON.stringify({ papel, conPrecio, ...c })); } catch { /* Sin permiso para guardar, se elige de nuevo la próxima. */ }
  };

  const puestas = prendas.filter((p) => p.talles.some((t) => t.codigo in cuantas));
  const etiquetas = puestas.flatMap((p) => p.talles.filter((t) => cuantas[t.codigo]).map((t) => ({ n: cuantas[t.codigo]!, e: { codigo: t.codigo, nombre: p.nombre, color: p.color, talle: t.nombre, precio: p.precio } satisfies ParaEtiqueta })));
  const total = etiquetas.reduce((n, x) => n + x.n, 0);
  const sinPrecio = conPrecio ? puestas.filter((p) => p.precio === null && p.talles.some((t) => cuantas[t.codigo])).length : 0;
  const muestra = etiquetas[0]?.e ?? (prendas[0] && { codigo: prendas[0].talles[0]!.codigo, nombre: prendas[0].nombre, color: prendas[0].color, talle: prendas[0].talles[0]!.nombre, precio: prendas[0].precio });
  const hojas = Math.ceil(total / POR_HOJA);

  // Las copias se dibujan recién al imprimir: con cien prendas elegidas, sumar una más tiene que seguir siendo inmediato.
  const [paraImprimir, setParaImprimir] = useState(false);
  useEffect(() => { const armar = () => flushSync(() => setParaImprimir(true)); addEventListener('beforeprint', armar); return () => removeEventListener('beforeprint', armar); }, []);
  useEffect(() => setParaImprimir(false), [cuantas]);
  const imprimir = () => { flushSync(() => setParaImprimir(true)); print(); };
  const copias = paraImprimir ? etiquetas.flatMap(({ n, e }) => Array.from({ length: n }, (_, i) => <Etiqueta key={`${e.codigo}-${i}`} e={e} sitio={sitio} conPrecio={conPrecio} />)) : [];

  const poner = (l: Prenda[]) => setCuantas((c) => ({ ...unaPorUnidad(l), ...c }));
  const sacar = (p: Prenda) => setCuantas((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !p.talles.some((t) => t.codigo === k))));
  const cambiar = (codigo: string, mas: number) => setCuantas((c) => ({ ...c, [codigo]: Math.min(TOPE, Math.max(0, (c[codigo] ?? 0) + mas)) }));

  return (
    <>
      <div className="pagina panel-angosto panel-ancho panel-etiquetas">
        <div className="etiquetas-cabeza"><p><Link className="texto-boton" to={desdePrenda ? `/panel/prendas/${desdePrenda}` : desdeViaje ? '/panel/viajes' : '/panel/prendas'}>{desdePrenda ? 'Volver a la prenda' : desdeViaje ? 'Volver a los viajes' : 'Volver al stock'}</Link></p>
          <h1 className="titulo">Etiquetas</h1><p className="suave">Una para cada prenda. Al vender se lee con la cámara del celular o con un lector, y se suma sola.</p></div>
        {prendas.length === 0 && <p className="panel-vacio">No hay prendas en el stock.</p>}
        {muestra && (
          <section className="etiquetas-como" aria-labelledby="t-como">
            <h2 id="t-como" className="oculto">Cómo se imprimen</h2>
            <div className="etiqueta-muestra" role="img" aria-label={`Así sale la de ${muestra.nombre}`}><Etiqueta e={muestra} sitio={sitio} conPrecio={conPrecio} /></div>
            <div className="grupo">
              <Fichas titulo="En qué papel" nombre="papel" valor={papel} alElegir={(p) => recordar({ papel: p })} opciones={[{ valor: 'rollo', nombre: 'Rollo de 50 × 30' }, { valor: 'hoja', nombre: 'Hoja A4' }]} />
              <p className="suave pegado">{papel === 'rollo' ? 'Para una impresora de etiquetas de 50\u00A0×\u00A030 milímetros.' : `Entran ${POR_HOJA} por hoja, con líneas para recortar. Imprimila al 100%, sin ajustar a la página.`}</p>
              <Tilde nombre="conPrecio" titulo="Con el precio" checked={conPrecio} onChange={(x) => recordar({ conPrecio: x.currentTarget.checked })}>{sinPrecio > 0 ? `${sinPrecio === 1 ? 'Una no tiene precio y sale' : `${sinPrecio} no tienen precio y salen`} sin él.` : 'Si cambia, hay que imprimirla de nuevo.'}</Tilde>
            </div>
          </section>
        )}
        <div className="etiquetas-cuales">
          {puestas.length > 0 && (
            <section aria-labelledby="t-salen">
              <div className="lista-cabeza"><h2 id="t-salen" className="subtitulo">Van a salir</h2><button type="button" className="texto-boton" onClick={() => setCuantas({})}>Vaciar</button></div>
              <ul className="etiquetas-puestas">
                {puestas.map((p) => (
                  <li key={p.id}>
                    <div className="venta-cabeza"><p><span className="fuerte">{sinViuda(p.nombre)}</span> <span className="suave"><Datos de={[p.color, p.codigo]} /></span></p><button type="button" className="texto-boton" onClick={() => sacar(p)}>Quitar<span className="oculto"> {p.nombre}, {p.color}</span></button></div>
                    {p.talles.map((t) => (
                      <div key={t.codigo} className="cuantas" role="group" aria-label={`Talle ${nombreTalle(t.nombre)} de ${p.nombre}, ${p.color}`}>
                        <span>{nombreTalle(t.nombre)}</span>
                        <button type="button" onClick={() => cambiar(t.codigo, -1)} disabled={!cuantas[t.codigo]} aria-label="Una menos"><Signo /></button>
                        <output className="precio">{cuantas[t.codigo] ?? 0}</output>
                        <button type="button" onClick={() => cambiar(t.codigo, 1)} disabled={cuantas[t.codigo] === TOPE} aria-label="Una más"><Signo mas /></button>
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {prendas.length > puestas.length && <Sumar prendas={prendas.filter((p) => !puestas.includes(p))} viajes={viajes} hayPuestas={puestas.length > 0} poner={poner} />}
        </div>
        {puestas.length > 0 && (
          <div className="panel-guardar">
            <p role="status" className="suave">{total === 0 ? 'Elegí de cuáles.' : <><span className="fuerte">{total === 1 ? '1 etiqueta' : `${total} etiquetas`}</span>{papel === 'hoja' && `, en ${hojas === 1 ? '1 hoja' : `${hojas} hojas`}`}</>}</p>
            <div className="panel-guardar-botones"><button type="button" className="boton principal" disabled={total === 0} onClick={imprimir}>Imprimir</button></div>
          </div>
        )}
      </div>
      <div className={`para-imprimir en-${papel}`}>
        {papel === 'rollo' ? copias : Array.from({ length: Math.ceil(copias.length / POR_HOJA) }, (_, i) => <div key={i} className="hoja-a4">{copias.slice(i * POR_HOJA, (i + 1) * POR_HOJA)}</div>)}
      </div>
    </>
  );
}

const Signo = ({ mas = false }: { mas?: boolean }) => <svg viewBox="0 0 16 16" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true"><path d={mas ? 'M8 2v12M2 8h12' : 'M2 8h12'} /></svg>;

/** Para elegir: todas las de un viaje de una vez, o una por una. */
function Sumar({ prendas, viajes, hayPuestas, poner }: { prendas: Prenda[]; viajes: { id: string; nombre: string }[]; hayPuestas: boolean; poner(l: Prenda[]): void }) {
  const [buscar, setBuscar] = useState('');
  const [viaje, setViaje] = useState('');
  const [ver, setVer] = useState(POCAS);
  const texto = useDeferredValue(buscar).trim();
  const lista = useMemo(() => porModelo(buscarPrendas(viaje ? prendas.filter((p) => p.viaje === viaje) : prendas, texto)).flat(), [prendas, viaje, texto]);
  return (
    <section aria-labelledby="t-sumar" className={hayPuestas ? 'panel-seccion' : undefined}>
      <h2 id="t-sumar" className="subtitulo">{hayPuestas ? 'Sumar otras' : 'De cuáles'}</h2>
      <div className="etiquetas-buscar">
        <div><label htmlFor="etiquetas-buscar" className="oculto">Buscar una prenda</label><input id="etiquetas-buscar" type="search" className="entrada" placeholder="Nombre, código, color o talle" value={buscar} onChange={(e) => setBuscar(e.currentTarget.value)} autoComplete="off" enterKeyHint="search" maxLength={60} /></div>
        {viajes.length > 0 && <div><label htmlFor="etiquetas-viaje" className="oculto">Viaje de compra</label><select id="etiquetas-viaje" className="entrada" value={viaje} onChange={(e) => setViaje(e.currentTarget.value)}><option value="">Viaje: todos</option>{viajes.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}</select></div>}
      </div>
      <p role="status" className="oculto">{(texto || viaje) && `${lista.length} prendas`}</p>
      {lista.length === 0 && <p className="panel-vacio">{texto ? `No hay nada con «${texto}».` : 'Ya están todas.'}</p>}
      {lista.length > 1 && <p><button type="button" className="texto-boton" onClick={() => poner(lista)}>Sumar las {lista.length}</button></p>}
      <ul className="etiquetas-sumar">
        {lista.slice(0, ver).map((p) => (
          <li key={p.id}><p><span>{sinViuda(p.nombre)}</span><span className="suave"><Datos de={[p.color, p.codigo, p.talles.map((t) => `${nombreTalle(t.nombre)}${t.hay > 1 ? ` × ${t.hay}` : ''}`).join(', ')]} /></span></p>
            <button type="button" className="boton secundario chico" onClick={() => poner([p])}>Sumar<span className="oculto"> {p.nombre}, {p.color}</span></button></li>
        ))}
      </ul>
      {lista.length > ver && <p className="elegir-mas"><button type="button" className="texto-boton" onClick={() => setVer((n) => n + 24)}>Ver más prendas</button></p>}
    </section>
  );
}
