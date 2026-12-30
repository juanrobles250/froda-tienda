import { useDeferredValue, useMemo, useState } from 'react';
import type { Foto } from '../../dominio/prenda.ts';
import { buscarPrendas } from '../../dominio/venta.ts';
import { FotoPrenda } from './foto.tsx';

const POCAS = 8;
interface ParaCombinar { id: string; codigo: string; nombre: string; color: string; tipo: string; foto: Foto | null; talles: { nombre: string | null }[] }

/** Con qué se combina una prenda. Las elegidas quedan siempre a la vista; las demás, de a pocas o buscando. Todas siguen en el formulario, aunque no se vean. */
export function ElegirCombina({ prendas, elegidas }: { prendas: ParaCombinar[]; elegidas: string[] }) {
  const [buscar, setBuscar] = useState('');
  const [cuantas, setCuantas] = useState(POCAS);
  const [puestas, setPuestas] = useState(() => new Set(elegidas));
  const texto = useDeferredValue(buscar).trim();
  const enOrden = useMemo(() => [...prendas.filter((p) => elegidas.includes(p.id)), ...prendas.filter((p) => !elegidas.includes(p.id))], [prendas, elegidas]);
  const halladas = useMemo(() => buscarPrendas(enOrden, texto), [enOrden, texto]);
  const aLaVista = new Set([...halladas.slice(0, cuantas).map((p) => p.id), ...(texto ? [] : puestas)]);
  return (
    <>
      {prendas.length > POCAS && (
        // Buscar no es un cambio de la prenda, y Enter no la guarda.
        <div className="combina-buscar" onChange={(e) => e.stopPropagation()}>
          <label htmlFor="combina-buscar" className="oculto">Buscar una prenda para combinar</label>
          <input id="combina-buscar" type="search" className="entrada" placeholder="Nombre, código, color o talle" value={buscar} onChange={(e) => setBuscar(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
            autoComplete="off" enterKeyHint="search" maxLength={60} />
          <p role="status" className="oculto">{texto && `${halladas.length} para «${texto}»`}</p>
        </div>
      )}
      {halladas.length === 0 && <p className="panel-vacio">No hay nada con «{texto}».</p>}
      <ul className="panel-combina">
        {enOrden.map((p) => (
          <li key={p.id} hidden={!aLaVista.has(p.id)}>
            <label className="opcion">
              <input type="checkbox" name="combina" value={p.id} defaultChecked={elegidas.includes(p.id)} onChange={(e) => { const { checked } = e.currentTarget; setPuestas((s) => { const n = new Set(s); if (checked) n.add(p.id); else n.delete(p.id); return n; }); }} />
              <span className="combina-nombre">{p.nombre}</span><FotoPrenda foto={p.foto} prenda={p} lugar="chica" adorno />
            </label>
          </li>
        ))}
      </ul>
      {halladas.length > cuantas && <p className="elegir-mas"><button type="button" className="texto-boton" onClick={() => setCuantas((n) => n + 24)}>Ver más prendas</button></p>}
    </>
  );
}
