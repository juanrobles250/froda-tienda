import { useEffect, useId, useRef, useState, type FocusEvent } from 'react';
import { Link } from 'react-router';
import { etiquetaDe, type DiaLibre } from '../../dominio/cita.ts';
import { cualDia, hora } from '../../dominio/plazo.ts';
import { IconoFlecha } from './iconos.tsx';

/** Los días con lugar, como etiquetas colgadas de un hilo. Son enlaces: se puede elegir aunque el programa no haya bajado. */
export function Dias({ dias, dia, a }: { dias: DiaLibre[]; dia: string; a(dia: string): string }) {
  const hilo = useRef<HTMLUListElement>(null);
  const yaEstaba = useRef(false);
  useEffect(() => {
    const [ul, li] = [hilo.current!, hilo.current!.querySelector('[aria-current]')?.parentElement];
    if (li) ul.scrollTo({ left: li.offsetLeft - (ul.clientWidth - li.offsetWidth) / 2, behavior: yaEstaba.current ? 'smooth' : 'instant' });
    yaEstaba.current = true;
  }, [dia]);
  // Con el dedo se corren; con el mouse, si no entran todos, hay dos flechas.
  const [hay, setHay] = useState({ antes: false, despues: false });
  const mirar = () => { const ul = hilo.current!; const [antes, despues] = [ul.scrollLeft > 4, ul.scrollLeft + ul.clientWidth < ul.scrollWidth - 4]; setHay((h) => (h.antes === antes && h.despues === despues ? h : { antes, despues })); };
  useEffect(() => { mirar(); addEventListener('resize', mirar); return () => removeEventListener('resize', mirar); }, [dias]);
  // El navegador deja donde está a la etiqueta que se ve apenas: acá se la trae entera. Con el dedo, sin moverla de abajo del dedo.
  const alFoco = (e: FocusEvent<HTMLElement>) => {
    const [ul, li, aire] = [hilo.current!, e.target.closest('li')!, e.target.matches(':focus-visible') ? 24 : 0];
    const [desde, hasta] = [li.offsetLeft - aire, li.offsetLeft + li.offsetWidth + aire - ul.clientWidth];
    if (ul.scrollLeft > desde) ul.scrollLeft = desde; else if (ul.scrollLeft < hasta) ul.scrollLeft = hasta;
  };
  const correr = (hacia: 1 | -1) => hilo.current!.scrollBy({ left: hacia * hilo.current!.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <nav aria-label="Días con lugar" className="colgados">
      {(hay.antes || hay.despues) && <div className="dias-flechas"><button type="button" className="antes" aria-label="Días anteriores" disabled={!hay.antes} onClick={() => correr(-1)}><IconoFlecha /></button><button type="button" aria-label="Más días" disabled={!hay.despues} onClick={() => correr(1)}><IconoFlecha /></button></div>}
      <ul ref={hilo} className="dias" onScroll={mirar} onFocus={alFoco}>
        {dias.map(({ dia: d }) => {
          const { semana, numero, mes } = etiquetaDe(d);
          return <li key={d}><Link to={a(d)} replace preventScrollReset className="dia" aria-current={d === dia ? 'date' : undefined}><span>{semana}</span> <span className="dia-numero">{numero}</span> <span>{mes}</span></Link></li>;
        })}
      </ul>
    </nav>
  );
}

/** Las horas libres de ese día. */
export function Horas({ dia, horas, hoy, elegida, alElegir, error, nivel: Nivel = 'h2' }: { dia: string; horas: string[]; hoy: string; elegida: string; alElegir(hora: string): void; error?: string | undefined; nivel?: 'h2' | 'h3' }) {
  const id = useId();
  return (
    <fieldset aria-describedby={error ? id : undefined} data-falla={error ? '' : undefined}>
      <legend><Nivel className={Nivel === 'h2' ? 'subtitulo' : 'rotulo-sans'}>{cualDia(dia, hoy)}</Nivel></legend>
      <div className="pastillas horas">
        {horas.map((h) => <label key={h} className="pastilla"><input type="radio" name="inicio" value={h} checked={h === elegida} onChange={() => alElegir(h)} />{hora(h)}</label>)}
      </div>
      {error && <p id={id} className="error" role="alert">{error}</p>}
    </fieldset>
  );
}

/** Los días con lugar cambian cuando alguien toma el último: se queda en el que estaba o pasa al que sigue. */
export const diaElegido = (dias: DiaLibre[], pedido: string | null): DiaLibre | undefined => dias.find((d) => d.dia >= (pedido ?? '')) ?? dias[0];
