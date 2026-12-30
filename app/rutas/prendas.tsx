import { useEffect, useRef } from 'react';
import { Form, Link, useNavigation, useSubmit } from 'react-router';
import { cuantosFiltros, escribirFiltros, filtrar, leerFiltros, leerHasta, opcionesDe, ordenar, rubrosDe, TANDA, type Filtros } from '../dominio/catalogo.ts';
import { resumir } from '../dominio/prenda.ts';
import { abre, cierra, Hoja } from '../presentacion/componentes/hoja.tsx';
import { IconoCerrar, IconoFiltros } from '../presentacion/componentes/iconos.tsx';
import { Grilla, Rubros } from '../presentacion/componentes/tarjeta.tsx';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/prendas';

export async function loader({ context, request }: Route.LoaderArgs) {
  const todas = await visitaDe(context).servicios.inventario.catalogo();
  const q = new URL(request.url).searchParams;
  const [filtros, hasta] = [leerFiltros(q), leerHasta(q)];
  const enOrden = ordenar(todas);
  const halladas = filtrar(enOrden, filtros);
  return { prendas: halladas.slice(0, hasta).map(resumir), hay: halladas.length, hasta, filtros, opciones: opcionesDe(todas), rubros: rubrosDe(enOrden), total: todas.length };
}

export const meta: Route.MetaFunction = () => [
  { title: 'La selección · FRODA' }, { name: 'description', content: 'Las prendas que elegimos, con su talle y su precio. De la mayoría hay una sola.' },
];

const CAMPOS = [['tipo', 'Prenda'], ['talle', 'Talle'], ['color', 'Color']] as const;
const cuantas = (n: number) => (n === 1 ? '1 prenda' : `${n} prendas`);

export default function Prendas({ loaderData: { prendas, hay, hasta, filtros, opciones, rubros, total } }: Route.ComponentProps) {
  const enviar = useSubmit();
  const yendo = useNavigation().location;
  const buscando = yendo?.pathname === '/prendas';
  const sumando = buscando && leerHasta(new URLSearchParams(yendo.search)) > hasta;
  // Al pedir más, quien usa teclado o lector de pantalla sigue por la primera que se sumó.
  const primeraNueva = useRef(0);
  useEffect(() => {
    if (!primeraNueva.current || prendas.length <= primeraNueva.current) return;
    document.querySelectorAll<HTMLElement>('.tarjeta-nombre a')[primeraNueva.current]?.focus({ preventScroll: true });
    primeraNueva.current = 0;
  }, [prendas]);
  const puestos = cuantosFiltros(filtros);
  const sin = (k: 'tipo' | 'talle' | 'color' | 'disponibles', v?: string): string => {
    const f: Filtros = k === 'disponibles' ? { ...filtros, disponibles: false } : { ...filtros, [k]: filtros[k].filter((x) => x !== v) };
    return `/prendas${escribirFiltros(f)}`;
  };
  return (
    <>
      <h1 className="catalogo-titulo titulo ancho">La selección</h1>
      <Rubros rubros={rubros} conTodo elegido={filtros.tipo.length === 1 ? filtros.tipo[0] : filtros.tipo.length ? '' : undefined} enlace={(tipo) => `/prendas${escribirFiltros({ ...filtros, tipo: tipo ? [tipo] : [] })}`} />
      <div className="catalogo-barra ancho">
        {total > 1 && <button className="catalogo-filtrar" {...abre('filtros')}><IconoFiltros />Filtrar{puestos > 0 && <span className="cuenta">{puestos}<span className="oculto"> puestos</span></span>}</button>}
        <p className="suave" role="status">{cuantas(hay)}</p>
      </div>
      {puestos > 0 && (
        <ul className="puestos ancho" aria-label="Filtros puestos">
          {CAMPOS.flatMap(([k]) => filtros[k].map((v) => <li key={k + v}><Link to={sin(k, v)} replace preventScrollReset className="puesto">{v}<span className="oculto">, quitar</span></Link></li>))}
          {filtros.disponibles && <li><Link to={sin('disponibles')} replace preventScrollReset className="puesto">Disponibles<span className="oculto">, quitar</span></Link></li>}
          <li><Link to="/prendas" replace preventScrollReset className="texto-boton">Quitar todos</Link></li>
        </ul>
      )}

      {prendas.length > 0 ? (
        <>
          <Grilla prendas={prendas} prioridad={1} nivel="h2" sigue={prendas.length < hay} />
          {prendas.length < hay && <p className="tras-grilla ancho"><Link to={`/prendas${escribirFiltros(filtros, hasta + TANDA)}`} replace preventScrollReset className="boton secundario ancho-total" aria-busy={sumando} onClick={() => { primeraNueva.current = prendas.length; }}>Ver más prendas</Link></p>}
        </>
      ) : (
        <div className="ancho vacio pila">
          <p className="bajada">{total === 0 ? 'Todavía no hay prendas en la selección.' : 'No hay prendas con esos filtros. Probá sacando alguno.'}</p>
          {total > 0 && <Link to="/prendas" replace preventScrollReset className="boton principal">Ver toda la selección</Link>}
        </div>
      )}
      <div className="aire" />

      <Hoja id="filtros" borde="inferior" nombre="Filtros" clase="filtros">
        <Form method="get" action="/prendas" replace preventScrollReset key={escribirFiltros(filtros)} onChange={(e) => void enviar(e.currentTarget, { replace: true, preventScrollReset: true, flushSync: true })}>
          <div className="hoja-cabeza"><p className="hoja-titulo">Filtrar</p><button className="enc-icono" aria-label="Cerrar" {...cierra('filtros')}><IconoCerrar /></button></div>
          <div className="filtros-cuerpo">
            {CAMPOS.filter(([k]) => opciones[k].length > 1).map(([k, nombre]) => (
              <fieldset key={k}>
                <legend className="rotulo">{nombre}</legend>
                <div className="pastillas">
                  {opciones[k].map((v) => <label key={v} className="pastilla"><input type="checkbox" name={k} value={v} defaultChecked={filtros[k].includes(v)} />{v}</label>)}
                </div>
              </fieldset>
            ))}
            <label className="opcion"><input type="checkbox" name="disponibles" value="si" defaultChecked={filtros.disponibles} /><span>Solo las disponibles</span></label>
          </div>
          <div className="hoja-pie">
            <button type="submit" className="boton principal ancho-total" onClick={(e) => e.currentTarget.closest('dialog')?.close()}>{buscando ? 'Buscando' : hay ? `Ver ${cuantas(hay)}` : 'No hay prendas así'}</button>
          </div>
        </Form>
      </Hoja>
    </>
  );
}
