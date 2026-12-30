import { memo, ViewTransition } from 'react';
import { Link } from 'react-router';
import { mostrarPrecio } from '../../dominio/dinero.ts';
import type { PrendaCorta } from '../../dominio/prenda.ts';
import { posicionesGrandes, type Rubro } from '../../dominio/catalogo.ts';
import { sinViuda } from '../../dominio/texto.ts';
import { FotoPrenda } from './foto.tsx';
import { Monograma } from './logo.tsx';

export const detalleDe = (p: PrendaCorta): string => {
  if (p.disponibilidad === 'reservada') return 'Reservada';
  if (p.disponibilidad === 'vendida') return 'Vendida';
  return `${p.talles.length > 1 ? 'Talles' : 'Talle'} ${p.talles.join(', ')}`;
};

/** Lleva la foto que ya bajó a la ficha, para que no aparezca un hueco mientras carga la grande. */
export const conFoto = (e: { currentTarget: Element }) => e.currentTarget.closest('[data-prenda]')?.querySelector('img')?.currentSrc;

/** `suelta`: fuera de la tienda, donde la foto no viaja a ninguna ficha. */
export function Tarjeta({ prenda: p, grande, prioridad = false, nivel: Titulo = 'h3', suelta = false }: { prenda: PrendaCorta; grande: boolean; prioridad?: boolean; nivel?: 'h2' | 'h3'; suelta?: boolean }) {
  const foto = <FotoPrenda foto={p.foto} prenda={p} lugar={grande ? 'grande' : 'media'} prioridad={prioridad} descubrir={!suelta} />;
  return (
    <li className={grande ? 'tarjeta grande' : 'tarjeta'} data-prenda>
      {suelta ? foto : <ViewTransition name={`foto-${p.id}`} share="foto-crece" default="none">{foto}</ViewTransition>}
      <Titulo className="tarjeta-nombre"><Link to={`/prendas/${p.slug}`} prefetch="intent" onClick={recordar}>{sinViuda(p.nombre)}</Link></Titulo>
      <div className="tarjeta-datos">
        <p className="precio">{mostrarPrecio(p.precio)}</p>
        <p className="tarjeta-detalle suave"><span>{detalleDe(p)}</span>{p.unica && p.disponibilidad === 'disponible' && <span>Pieza única</span>}</p>
      </div>
    </li>
  );
}

let previa: { slug: string; url: string } | undefined;
/** Para el enlace a una prenda que ya muestra su foto: la ficha arranca con esa mientras baja la grande. */
export function recordar(e: React.MouseEvent<HTMLAnchorElement>) {
  const url = conFoto(e);
  previa = url ? { slug: new URL(e.currentTarget.href).pathname.split('/').at(-1)!, url } : undefined;
}
export const fotoPrevia = (slug: string): string | undefined => (previa?.slug === slug ? previa.url : undefined);

/** La grilla con el ritmo de la marca: en el celular, una prenda a todo el ancho y después de a pares. `sigue`: hay más para ver.
    No se vuelve a dibujar si las prendas son las mismas: con muchas, cada toque en la página esperaría por ella. */
export const Grilla = memo(function Grilla({ prendas, prioridad = 0, nivel = 'h3', corta = false, parejas = false, sigue = false }: { prendas: PrendaCorta[]; prioridad?: number; nivel?: 'h2' | 'h3'; corta?: boolean; parejas?: boolean; sigue?: boolean }) {
  const grandes = new Set(parejas && prendas.length % 2 === 0 ? [] : posicionesGrandes(prendas.length));
  return (
    <ul className={`grilla${corta ? ' corta' : ''}${sigue ? ' sigue' : ''}`}>
      {prendas.map((p, i) => <Tarjeta key={p.id} prenda={p} grande={grandes.has(i)} prioridad={i < prioridad} nivel={nivel} />)}
    </ul>
  );
});

/** Los tipos de prenda, cada uno con su foto. Se deslizan con el dedo. */
export function Rubros({ rubros, enlace, elegido, conTodo = false }: { rubros: Rubro[]; enlace: (tipo: string | null) => string; elegido?: string | undefined; conTodo?: boolean }) {
  if (rubros.length < 2) return null;
  const lista: { nombre: string; tipo: string | null; prenda?: PrendaCorta }[] = [...(conTodo ? [{ nombre: 'Todo', tipo: null }] : []), ...rubros.map((r) => ({ ...r, tipo: r.nombre }))];
  return (
    <nav aria-label="Tipos de prenda" className="rubros">
      <ul>
        {lista.map((r) => (
          <li key={r.nombre}>
            <Link to={enlace(r.tipo)} aria-current={conTodo && (elegido ?? null) === r.tipo ? 'true' : undefined} preventScrollReset={conTodo} replace={conTodo}>
              {r.prenda ? <FotoPrenda foto={r.prenda.foto} prenda={r.prenda} lugar="rubro" adorno /> : <span className="foto rubro-todo" aria-hidden="true"><Monograma /></span>}
              <span className="rubro-nombre">{r.nombre}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
