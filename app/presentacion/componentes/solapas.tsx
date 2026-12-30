import { useEffect, useRef } from 'react';
import { Link } from 'react-router';

/** Las solapas de una lista. En el celular se corren con el dedo, y la que está elegida queda siempre a la vista. */
export function Solapas({ nombre, actual, opciones }: { nombre: string; actual: string; opciones: { valor: string; nombre: string; a: string }[] }) {
  const nav = useRef<HTMLElement>(null);
  // Se corre solo la fila. Con `scrollIntoView` se movería también la página, y al volver de una ficha se perdería el lugar en la lista.
  const mostrar = (e: Element | null | undefined) => {
    const fila = nav.current;
    if (!fila || !e) return;
    const [a, b] = [fila.getBoundingClientRect(), e.getBoundingClientRect()];
    fila.scrollLeft += b.left + b.width / 2 - (a.left + a.width / 2);
  };
  useEffect(() => { mostrar(nav.current?.querySelector('[aria-current]')); }, [actual]);
  return (
    <nav ref={nav} className="solapas" aria-label={nombre} onFocus={(e) => mostrar(e.target)}>
      {opciones.map((o) => <Link key={o.valor} to={o.a} replace preventScrollReset aria-current={actual === o.valor ? 'true' : undefined}>{o.nombre}</Link>)}
    </nav>
  );
}
