import { useEffect, useId, useRef, useState } from 'react';
import { LOGOTIPO, MONOGRAMA, type Dibujo } from '../marca.ts';

/** El logo de la marca. Con `dibujar` se escribe a mano, trazo por trazo, y al terminar queda el original sin nada encima. */
function Firma({ dibujo, dibujar, nombre, espera = 0 }: { dibujo: Dibujo; dibujar: boolean; nombre?: string; espera?: number }) {
  const id = useId();
  const [listo, setListo] = useState(!dibujar);
  const svg = useRef<SVGSVGElement>(null);
  // Espera a que terminen todos los trazos. Sirve aunque el programa llegue cuando el dibujo ya terminó.
  useEffect(() => {
    if (listo) return;
    let sigue = true;
    Promise.all(svg.current!.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => { if (sigue) setListo(true); }, () => {});
    return () => { sigue = false; };
  }, [listo]);
  return (
    <svg ref={svg} viewBox={dibujo.caja} fill="currentColor" overflow="visible" {...(nombre ? { role: 'img', 'aria-label': nombre } : { 'aria-hidden': true })}>
      {!listo && (
        <defs>
          {dibujo.letras.map((_, i) => (
            <mask key={i} id={`${id}${i}`} maskUnits="userSpaceOnUse" x={-4000} y={-4000} width={10000} height={10000}>
              {dibujo.trazos.filter((t) => t.letra === i).map((t) => (
                <path key={t.camino} d={t.camino} pathLength={1} fill="none" stroke="#fff" strokeWidth={t.pluma} strokeLinecap="round" strokeLinejoin="round"
                  className={t.gesto ? 'trazo gesto' : 'trazo'} style={{ animationDelay: `${(espera + t.desde).toFixed(2)}s`, animationDuration: `${t.dura}s` }} />
              ))}
            </mask>
          ))}
        </defs>
      )}
      {dibujo.letras.map((d, i) => <path key={i} d={d} mask={listo ? undefined : `url(#${id}${i})`} />)}
    </svg>
  );
}

export const Logotipo = ({ dibujar = false }: { dibujar?: boolean }) => <Firma dibujo={LOGOTIPO} dibujar={dibujar} nombre="FRODA" />;
export const Monograma = ({ dibujar = false, espera }: { dibujar?: boolean; espera?: number }) => <Firma dibujo={MONOGRAMA} dibujar={dibujar} {...(espera ? { espera } : {})} />;
