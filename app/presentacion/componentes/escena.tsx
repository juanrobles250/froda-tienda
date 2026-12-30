import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Foto, Prenda } from '../../dominio/prenda.ts';
import { alVer, useAlVer } from '../al-ver.ts';
import { FotoPrenda } from './foto.tsx';
import { Monograma } from './logo.tsx';

/** Los objetos de la marca sobre tela: lo que en un manual son etiquetas, tarjetas y stickers, acá sostiene lo que no es una prenda. */
export function Escena({ fondo, clase = '', id, titulo, children }: { fondo: 'saten' | 'lino-arena' | 'lino-rosa'; clase?: string; id?: string; titulo?: string; children: ReactNode }) {
  return <section id={id} className={`escena ${fondo} ${clase}`} aria-labelledby={titulo}>{children}</section>;
}

/** La etiqueta de la prenda, colgada de su hilo. Se mece una vez al aparecer. */
export function Colgante({ children }: { children: ReactNode }) {
  const caja = useRef<HTMLDivElement>(null);
  useAlVer(caja);
  return (
    <div ref={caja} className="colgante">
      <span className="hilo" aria-hidden="true" />
      <div className="colgante-papel"><span className="ojal" aria-hidden="true" />{children}</div>
    </div>
  );
}

export const Tarjeton = ({ children, clase = '' }: { children: ReactNode; clase?: string }) => <div className={`tarjeton ${clase}`}>{children}</div>;

/** Cuando no hay nada para mostrar: una tarjeta sobre lino, con una salida. */
export function Vacio({ titulo, nivel: Titulo = 'h1', children }: { titulo: ReactNode; nivel?: 'h1' | 'h2'; children: ReactNode }) {
  return <Escena fondo="lino-arena" clase="con-aviso"><Tarjeton><Sello /><Titulo className="titulo-escena">{titulo}</Titulo>{children}</Tarjeton></Escena>;
}

/** El monograma se escribe a mano: con `dibujar`, apenas carga la página; si no, la primera vez que aparece al bajar. */
export function Sello({ dibujar = false, espera }: { dibujar?: boolean; espera?: number }) {
  const caja = useRef<HTMLSpanElement>(null);
  const [estado, setEstado] = useState<'puesto' | 'por-verse' | 'a-la-vista'>('puesto');
  useEffect(() => {
    const c = caja.current!;
    if (dibujar || c.getBoundingClientRect().top < innerHeight || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setEstado('por-verse');
    return alVer(c, () => setEstado('a-la-vista'));
  }, [dibujar]);
  return <span ref={caja} className="sello" aria-hidden="true">{estado !== 'por-verse' && <Monograma key={estado} dibujar={dibujar || estado === 'a-la-vista'} {...(espera ? { espera } : {})} />}</span>;
}

/** Una foto impresa, con su borde de papel. */
export const Copia = ({ foto, prenda }: { foto: Foto; prenda: Pick<Prenda, 'nombre' | 'color'> }) => <div className="copia"><FotoPrenda foto={foto} prenda={prenda} lugar="copia" /></div>;
