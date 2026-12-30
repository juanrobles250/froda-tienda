import { useEffect, type RefObject } from 'react';

let vigia: IntersectionObserver | undefined;
const hacer = new WeakMap<Element, () => void>();
/** Avisa una vez, cuando el elemento aparece al bajar. Uno solo para toda la página: cada vigía cuesta. */
export function alVer(e: Element, f: () => void): () => void {
  vigia ??= new IntersectionObserver((lista) => lista.forEach((x) => { if (x.isIntersecting) { hacer.get(x.target)?.(); vigia!.unobserve(x.target); } }), { rootMargin: '0px 0px -8% 0px' });
  hacer.set(e, f);
  vigia.observe(e);
  return () => vigia!.unobserve(e);
}

/** Marca el elemento cuando aparece, para que su movimiento empiece recién ahí. Sin programa, o con las animaciones apagadas, ya está en su lugar. */
export function useAlVer(caja: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const c = caja.current;
    if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    c.dataset.ver = 'no';
    const dejar = alVer(c, () => { c.dataset.ver = 'si'; });
    return () => { dejar(); delete c.dataset.ver; };
  }, [caja]);
}
