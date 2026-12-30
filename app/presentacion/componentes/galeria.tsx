import { ViewTransition, type MouseEvent } from 'react';
import { fotosAnchas } from '../../dominio/catalogo.ts';
import type { Foto, Prenda } from '../../dominio/prenda.ts';
import { sinViuda } from '../../dominio/texto.ts';
import { abre, cierra, Hoja } from './hoja.tsx';
import { FotoPrenda } from './foto.tsx';
import { IconoCerrar } from './iconos.tsx';

/** Al tocar una foto se abren todas enteras, en esa. Mientras bajan las grandes se ven las que ya estaban en la ficha, y no un recuadro vacío. */
const verEntera = (i: number) => {
  const b = abre('fotos');
  return { ...b, onClick: (e: MouseEvent) => {
    const enteras = document.querySelectorAll('#fotos li');
    document.querySelectorAll('.ficha-foto .foto, .ficha-fotos .foto').forEach((foto, n) => {
      const [ya, entera] = [foto.querySelector('img'), enteras[n]?.querySelector('img')];
      if (ya?.complete && ya.naturalWidth && entera) entera.style.background = `url("${ya.currentSrc}") center / cover`;
    });
    b.onClick(e);
    enteras[i]?.scrollIntoView({ block: i ? 'center' : 'end' });
  } };
};
const Tapa = ({ i }: { i: number }) => <button className="tapa" {...verEntera(i)}><span className="oculto">Ver la foto {i + 1} entera</span></button>;

/** La primera foto manda: ocupa la pantalla y deja a la vista el nombre y el botón. */
export function FotoPrincipal({ prenda, previa }: { prenda: Prenda; previa?: string | undefined }) {
  const foto = <FotoPrenda foto={prenda.fotos[0] ?? null} prenda={prenda} lugar="entera" prioridad previa={previa} />;
  return <div className="ficha-foto"><ViewTransition name={`foto-${prenda.id}`} share="foto-crece" default="none">{foto}</ViewTransition>{prenda.fotos.length > 0 && <Tapa i={0} />}</div>;
}

/** Las demás van una debajo de la otra, como en una revista: una entera y dos de a par. */
export function OtrasFotos({ prenda }: { prenda: Prenda }) {
  const otras = prenda.fotos.slice(1);
  const anchas = new Set(fotosAnchas(otras.length));
  if (!otras.length) return null;
  return (
    <ul className="ficha-fotos" aria-label="Más fotos">
      {otras.map((f, i) => (
        <li key={f.clave} className={anchas.has(i) ? 'ancha' : undefined}>
          <FotoPrenda foto={f} prenda={prenda} lugar={anchas.has(i) ? 'entera' : 'media'} descubrir {...(anchas.has(i) ? { proporcion: `${f.ancho} / ${Math.min(f.alto, f.ancho * 1.5)}` } : {})} />
          <Tapa i={i + 1} />
        </li>
      ))}
    </ul>
  );
}

export function Visor({ prenda }: { prenda: Prenda }) {
  return (
    <Hoja id="fotos" borde="inferior" nombre={`Fotos de ${prenda.nombre}`} clase="visor">
      <div className="hoja-cabeza"><p className="hoja-titulo">{sinViuda(prenda.nombre)}</p><button className="enc-icono" aria-label="Cerrar" {...cierra('fotos')}><IconoCerrar /></button></div>
      <ul>{prenda.fotos.map((f: Foto) => <li key={f.clave}><FotoPrenda foto={f} prenda={prenda} lugar="visor" proporcion={`${f.ancho} / ${f.alto}`} /></li>)}</ul>
    </Hoja>
  );
}
