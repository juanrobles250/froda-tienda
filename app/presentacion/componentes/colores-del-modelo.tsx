import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Form, Link, useNavigation } from 'react-router';
import type { OtroColor, PrendaDelPanel } from '../../aplicacion/puertos-panel.ts';
import { mostrarPrecio } from '../../dominio/dinero.ts';
import type { Foto } from '../../dominio/prenda.ts';
import { buscarPrendas } from '../../dominio/venta.ts';
import { AvisoALaVista } from './campos.tsx';
import { Datos } from './datos.tsx';
import { FotoPrenda } from './foto.tsx';
import { abre, cerrarHoja, cierra, Hoja } from './hoja.tsx';

const POCAS = 12;
interface ParaUnir { id: string; codigo: string; nombre: string; color: string; tipo: string; foto: Foto | null; talles: { nombre: string | null }[] }

export const queHayDe = (c: Pick<OtroColor, 'libres' | 'estado'>): string => (c.libres === 0 ? 'Sin unidades' : c.libres === 1 ? '1 para vender' : `${c.libres} para vender`) + (c.estado === 'borrador' ? ', sin publicar' : c.estado === 'retirada' ? ', fuera de la tienda' : '');

/** Los otros colores de una prenda. Cada uno es una prenda aparte, con su stock, su precio y sus fotos. Unir y separar no tocan lo que se está escribiendo en la ficha. */
export function ColoresDelModelo({ prenda, otras, respuesta }: { prenda: PrendaDelPanel; otras: ParaUnir[]; respuesta: { tipo: string; aviso?: string | undefined } | undefined }) {
  const [buscar, setBuscar] = useState('');
  const texto = useDeferredValue(buscar).trim();
  const uniendo = useNavigation().formData?.get('accion') === 'unir';
  // La cierra cualquier respuesta. Sin señal el aviso sale abajo, con los botones de guardar, y la hoja lo taparía.
  useEffect(() => { if (respuesta) cerrarHoja('unir'); }, [respuesta]);
  const aviso = respuesta?.tipo === 'colores' ? respuesta.aviso : undefined;
  const { colores } = prenda;
  // Lo más probable primero: las que se llaman igual.
  const halladas = useMemo(() => {
    const ya = new Set(colores.map((c) => c.id));
    const [nombre, l] = [prenda.nombre.toLowerCase(), otras.filter((p) => !ya.has(p.id))];
    return buscarPrendas([...l.filter((p) => p.nombre.toLowerCase() === nombre), ...l.filter((p) => p.nombre.toLowerCase() !== nombre)], texto);
  }, [otras, colores, prenda.nombre, texto]);
  return (
    <section className="panel-seccion" aria-labelledby="f-colores">
      <h2 id="f-colores" className="subtitulo">Otros colores</h2>
      {aviso && <AvisoALaVista por={respuesta} clase="error">{aviso}</AvisoALaVista>}
      {colores.length === 0 ? <p className="suave">Si vino en más de un color, cada uno se carga aparte: tiene sus fotos y sus unidades.</p> : (
        <ul className="panel-lista colores-lista">
          {colores.map((c) => (
            <li key={c.id} className="renglon">
              <FotoPrenda foto={c.foto} prenda={c} lugar="chica" adorno />
              <div>
                <div className="venta-cabeza"><h3><Link to={`/panel/prendas/${c.id}`}>{c.color}</Link></h3><span className="precio">{mostrarPrecio(c.precio)}</span></div>
                <p className="suave"><Datos de={[c.nombre !== prenda.nombre && c.nombre, c.codigo, queHayDe(c)]} /></p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="panel-otras">
        <Link className="texto-boton" to={`/panel/prendas/nueva?color=${prenda.id}`}>Sumar otro color</Link>
        {otras.length > 0 && <button className="texto-boton" {...abre('unir')}>Unir una ya cargada</button>}
        {colores.length > 0 && <Form method="post" preventScrollReset><button type="submit" name="accion" value="separar" className="texto-boton">No es el mismo modelo</button></Form>}
      </div>
      <Hoja id="unir" borde="inferior" nombre="Unir una prenda ya cargada" clase="sumada">
        <div className="hoja-cabeza"><p className="hoja-titulo">¿Cuál es el mismo modelo?</p></div>
        <div className="grupo">
          <p className="suave">Quedan juntas como dos colores del mismo modelo. Cada una sigue con su stock, su precio y sus fotos.</p>
          <div className="campo"><label htmlFor="unir-buscar" className="oculto">Buscar la prenda</label><input id="unir-buscar" type="search" className="entrada" placeholder="Nombre, código, color o talle" value={buscar} onChange={(e) => setBuscar(e.currentTarget.value)} autoComplete="off" enterKeyHint="search" maxLength={60} /></div>
          <p role="status" className="oculto">{texto && `${halladas.length} para «${texto}»`}</p>
          {halladas.length === 0 && <p className="panel-vacio">No hay nada con «{texto}».</p>}
          <Form method="post" preventScrollReset aria-busy={uniendo}>
            <input type="hidden" name="accion" value="unir" />
            <ul className="unir-lista">
              {halladas.slice(0, POCAS).map((p) => (
                <li key={p.id}><button type="submit" name="con" value={p.id}><FotoPrenda foto={p.foto} prenda={p} lugar="chica" adorno /><span><span>{p.nombre}</span> <span className="suave"><Datos de={[p.color, p.codigo]} /></span></span></button></li>
              ))}
            </ul>
          </Form>
          {halladas.length > POCAS && <p className="suave">Hay {halladas.length - POCAS} más. Escribí algo para encontrarla.</p>}
        </div>
        <div className="sumada-botones"><button className="boton secundario" {...cierra('unir')}>Volver</button></div>
      </Hoja>
    </section>
  );
}
