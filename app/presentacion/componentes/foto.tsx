import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { srcset, urlPara } from '../../dominio/foto.ts';
import { alternativoDe, type Foto, type Prenda } from '../../dominio/prenda.ts';
import { sinViuda } from '../../dominio/texto.ts';
import { alVer } from '../al-ver.ts';
import { Monograma } from './logo.tsx';

/** Qué tamaño baja cada pantalla. En los celulares, la foto grande es la de 720 y la de la grilla, la de 480: en un teléfono de 3 puntos por píxel
    la diferencia con una de 1080 no se ve, y esa pesa más del doble. La definición completa está en "Ver entera". */
const [FINA, CELULAR] = ['(max-width: 699px) and (min-resolution: 2.5dppx)', '(max-width: 699px)'];
export const LUGAR = {
  entera: `${FINA} 48vw, ${CELULAR} 86vw, 50vw`,
  media: `${FINA} 33vw, ${CELULAR} 48vw, (max-width: 1023px) 33vw, 360px`,
  grande: `${FINA} 48vw, ${CELULAR} 86vw, (max-width: 1023px) 33vw, 360px`,
  copia: `${FINA} 40vw, ${CELULAR} 72vw, 400px`,
  rubro: `${FINA} 60px, 104px`,
  chica: '88px',
  visor: '(max-width: 899px) 100vw, 900px',
} as const;

// Las que ya se descubrieron en esta visita no se vuelven a animar.
const descubiertas = new Set<string>();

interface Props {
  foto: Foto | null; prenda: Pick<Prenda, 'nombre' | 'color'>; lugar: keyof typeof LUGAR;
  /** La foto principal de la pantalla: se pide primero y no espera a nada. */
  prioridad?: boolean;
  /** Adorno: el nombre de la prenda ya está al lado y un lector de pantalla no tiene que repetirlo. */
  adorno?: boolean;
  /** Se muestra mientras baja la definitiva: la misma foto, más chica, que ya estaba en la pantalla anterior. */
  previa?: string | undefined;
  /** Se descubre de abajo hacia arriba la primera vez que aparece al bajar. */
  descubrir?: boolean;
  proporcion?: string;
}

export function FotoPrenda({ foto, prenda, lugar, prioridad = false, adorno = false, previa, descubrir = false, proporcion }: Props) {
  const caja = useRef<HTMLSpanElement>(null);
  const [falla, setFalla] = useState(false);

  useEffect(() => {
    const img = caja.current?.querySelector('img');
    if (!img || !foto) return;
    if (img.complete && img.naturalWidth === 0 && img.currentSrc) { setFalla(true); return; }
    if (!descubrir || descubiertas.has(foto.clave)) return;
    const c = caja.current!;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || c.getBoundingClientRect().top < innerHeight) { descubiertas.add(foto.clave); return; }
    c.dataset.ver = 'no';
    const dejar = alVer(c, () => {
      descubiertas.add(foto.clave);
      const mostrar = () => { c.dataset.ver = 'si'; };
      if (img.complete) mostrar(); else { img.addEventListener('load', mostrar, { once: true }); img.addEventListener('error', mostrar, { once: true }); }
    });
    return () => { dejar(); delete c.dataset.ver; };
  }, [foto, descubrir]);

  const estilo: CSSProperties = { ...(proporcion ? { aspectRatio: proporcion } : {}) };
  // Sin foto va el nombre. En un cuadrito no entra: ahí va el monograma, como en cualquier lugar donde la marca no tiene espacio.
  if (!foto || falla) return (
    <span className="foto" style={estilo}>
      {lugar === 'chica' || lugar === 'rubro' ? <span className="sin-foto chico"><Monograma />{!adorno && <span className="oculto">{prenda.nombre}</span>}</span> : <span className="sin-foto">{sinViuda(prenda.nombre)}</span>}
    </span>
  );
  const foco = `${foto.focoX}% ${foto.focoY}%`;
  return (
    <span ref={caja} className="foto" style={estilo}>
      <img src={urlPara(foto, 720)} srcSet={srcset(foto)} sizes={LUGAR[lugar]} width={foto.ancho} height={foto.alto} alt={adorno ? '' : alternativoDe(prenda, foto)}
        loading={prioridad ? 'eager' : 'lazy'} decoding={prioridad ? 'sync' : 'async'} fetchPriority={prioridad ? 'high' : 'auto'} onError={() => setFalla(true)}
        style={{ objectPosition: foco, ...(previa ? { backgroundImage: `url(${JSON.stringify(previa)})`, backgroundSize: 'cover', backgroundPosition: foco } : {}) }} />
    </span>
  );
}
