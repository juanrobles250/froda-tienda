import type { Page } from '@playwright/test';

/** El celular primero, y después las pantallas más grandes. */
export const ANCHOS = [390, 320, 360, 412, 430, 768, 1280, 1440];

/** Corre adentro de la página y devuelve lo que no cumple la guía de márgenes. */
export function revisar({ separaciones }: { separaciones: boolean }): string[] {
  const mal: string[] = [];
  const W = document.documentElement.clientWidth;
  const quien = (e: Element) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? `.${e.className.trim().replace(/\s+/g, '.')}` : ''} «${(e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 28)}»`;
  const hoja = document.querySelector('dialog[open]');
  const raiz = hoja ?? document.body;
  const visible = (e: Element) => e.checkVisibility({ visibilityProperty: true }) && !e.closest('.oculto, .saltar, .cuenta-precio label') && (hoja ? true : !e.closest('dialog'));
  const alCostado = (e: Element) => { for (let p = e.parentElement; p && p !== raiz; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return true; return false; };

  // 1. La página no se corre para el costado.
  if (document.documentElement.scrollWidth > W || (hoja && hoja.scrollWidth > hoja.clientWidth)) {
    const culpable = [...raiz.querySelectorAll('*')].find((e) => visible(e) && !alCostado(e) && e.getBoundingClientRect().right > (hoja ?? document.documentElement).getBoundingClientRect().right + 1);
    mal.push(`se corre para el costado: ${culpable ? quien(culpable) : '?'}`);
  }

  // 2. El margen izquierdo y el derecho son iguales, bloque por bloque.
  const [izq, der] = hoja ? [hoja.getBoundingClientRect().left, hoja.getBoundingClientRect().right] : [0, W];
  let bloques: Element[] = hoja ? [hoja] : [...document.querySelectorAll('.cinta, .encabezado, .panel-cabeza, .panel-barra, .barra-compra, .panel-guardar, main > *, footer')];
  bloques = bloques.flatMap((b) => (b.matches('main > .pagina, .panel-prenda, article') ? [b, ...b.children] : [b])).filter(visible);
  const esCaja = (e: Element) => e.matches('img, .foto, input, select, textarea') || /^(block|flex|grid|table|list-item|flow-root)$/.test(getComputedStyle(e).display);
  for (const b of bloques) {
    if (getComputedStyle(b.parentElement!).display.includes('grid') && !hoja && b.getBoundingClientRect().width < W * 0.7) continue; // Una columna: se mide con su bloque.
    // La caja del bloque sin su relleno, y todo lo que tiene adentro.
    const [caja, s] = [b.getBoundingClientRect(), getComputedStyle(b)];
    let [l, r] = [caja.left + parseFloat(s.paddingLeft), caja.right - parseFloat(s.paddingRight)];
    for (const e of b.querySelectorAll('*')) {
      if (!visible(e) || !esCaja(e) || alCostado(e) || e.closest('svg')) continue;
      const c = e.getBoundingClientRect();
      if (c.width < 1 || c.height < 1) continue;
      l = Math.min(l, c.left); r = Math.max(r, c.right);
    }
    // La cuenta al lado de la lista se mide contra los bordes de su columna.
    const columna = b.closest('.vender-cuenta')?.getBoundingClientRect();
    const [i, d] = [l - (columna?.left ?? izq), (columna?.right ?? der) - r];
    if (Math.abs(i - d) > 1) mal.push(`márgenes distintos: ${Math.round(i)} a la izquierda y ${Math.round(d)} a la derecha en ${quien(b)}`);
  }

  // 3. Ningún texto a menos de 16 px del borde.
  const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
  const vistos = new Set<Element>();
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const e = n.parentElement!;
    if (!n.textContent!.trim() || vistos.has(e) || e.closest('option, script, style, noscript, title') || !visible(e) || alCostado(e)) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    for (const c of r.getClientRects()) if (c.width > 0 && (c.left - izq < 15.5 || der - c.right < 15.5)) { vistos.add(e); mal.push(`texto a ${Math.round(Math.min(c.left - izq, der - c.right))} px del borde: ${quien(e)}`); break; }
  }

  // 4. En cada fila de la grilla, los precios a la misma altura.
  const filas = new Map<number, number[]>();
  for (const t of raiz.querySelectorAll('.grilla .tarjeta')) { if (!visible(t)) continue; const y = Math.round(t.getBoundingClientRect().top); filas.set(y, [...(filas.get(y) ?? []), t.querySelector('.precio')!.getBoundingClientRect().top]); }
  for (const [y, tops] of filas) if (Math.max(...tops) - Math.min(...tops) > 1) mal.push(`precios a distinta altura en la fila de y=${y}`);

  // 5. Las separaciones van de a 4 px. Los botones y los campos se miden a la letra, aparte, y la muestra de una etiqueta es un dibujo a escala: sus medidas son milímetros.
  if (separaciones) {
    const raras = new Map<string, string>();
    for (const e of raiz.querySelectorAll('*')) {
      if (!visible(e) || e.closest('svg') || e.matches('.boton, .pastilla, .puesto, .entrada, .opcion, .opcion *, .cuenta, input, .tramos, .tramos *, .enc-cuantas, .cinta a, .texto-boton, .anio-dibujo *, .etiqueta-50, .etiqueta-50 *')) continue;
      const s = getComputedStyle(e);
      for (const k of ['marginTop', 'marginBottom', 'paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'rowGap', 'columnGap'] as const) {
        const v = parseFloat(s[k]);
        if (v === 2 && k.endsWith('Gap') && e.querySelector('.foto')) continue; // La línea fina entre foto y foto.
        if (Number.isFinite(v) && Math.abs(v / 4 - Math.round(v / 4)) > 0.02) raras.set(`${k} ${s[k]}`, quien(e));
      }
    }
    for (const [k, v] of raras) mal.push(`separación de ${k} en ${v}`);
  }

  // 6. El texto de un botón entra en un renglón, y lo elegido en una lista o el ejemplo de un campo vacío se leen enteros.
  const letra = document.createElement('canvas').getContext('2d')!;
  for (const e of raiz.querySelectorAll<HTMLElement>('.boton, select, input[placeholder]')) {
    if (!visible(e)) continue;
    if (e instanceof HTMLSelectElement || e instanceof HTMLInputElement) {
      const s = getComputedStyle(e);
      letra.font = s.font;
      const lugar = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - (e.type === 'search' ? 28 : 0); // La cruz para borrar ocupa su lugar aunque no se vea.
      const texto = e instanceof HTMLSelectElement ? e.selectedOptions[0]?.text ?? '' : e.value ? '' : e.placeholder;
      if (letra.measureText(texto).width > lugar + 0.5) mal.push(`cortado: «${texto}» en ${Math.round(lugar)} px`);
    } else {
      const r = document.createRange(); r.selectNodeContents(e);
      const altos = [...r.getClientRects()].filter((c) => c.width > 1).map((c) => c.top);
      if (Math.max(...altos) - Math.min(...altos) > 14) mal.push(`en dos renglones: ${quien(e)}`);
    }
  }
  return mal;
}

/** Con el teclado o con el dedo, lo que se elige queda a la vista: ni debajo del encabezado ni de la barra de abajo. */
export function tapados(): string[] {
  const mal: string[] = [];
  const raiz = document.querySelector('dialog[open]') ?? document.body;
  for (const e of raiz.querySelectorAll<HTMLElement>('a[href], button, input:not([type=hidden]), select, textarea, summary')) {
    if (!e.checkVisibility({ visibilityProperty: true }) || e.closest('.saltar, [inert], dialog:not([open])') || e.tabIndex < 0 || (e as HTMLButtonElement).disabled) continue;
    e.focus();
    const zona = e.closest('label') ?? e;
    const c = zona.getBoundingClientRect();
    if (c.width < 2 || c.height > innerHeight * 0.6) continue;
    // En un texto largo el navegador muestra el renglón donde se escribe, no todo el cuadro.
    for (const y of e.tagName === 'TEXTAREA' ? [c.top + 3] : [c.top + 3, c.top + c.height / 2, c.bottom - 3]) {
      const ahi = document.elementFromPoint(c.left + c.width / 2, y);
      if (!ahi || !(zona.contains(ahi) || ahi.contains(zona) || (ahi as HTMLElement).closest('.tarjeta, .renglon')?.contains(e))) { mal.push(`tapado: ${e.tagName.toLowerCase()} «${(e.textContent || e.getAttribute('aria-label') || e.getAttribute('name') || '').trim().slice(0, 30)}» por ${ahi ? `${ahi.tagName.toLowerCase()}.${ahi.className}` : 'el borde de la pantalla'}`); break; }
    }
  }
  return mal;
}

/** Lo que se está moviendo se mira cuando terminó de moverse. */
export const quieta = (p: Page): Promise<unknown> => p.evaluate(() => Promise.race([
  Promise.allSettled(document.getAnimations().filter((a) => a.playState === 'running' && a.timeline === document.timeline && a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished)).then(() => null),
  new Promise((si) => { setTimeout(() => si(null), 2500); }),
]));

export async function medir(p: Page, donde: string, anchos = ANCHOS): Promise<string[]> {
  const mal: string[] = [];
  const conTeclado = p.context().browser()!.browserType().name() !== 'webkit'; // En el iPhone los enlaces no toman el foco.
  for (const w of anchos) {
    await p.setViewportSize({ width: w, height: w < 700 ? 664 : 800 });
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await quieta(p);
    mal.push(...(await p.evaluate(revisar, { separaciones: w === 390 || w === 1280 })).map((x) => `${donde} a ${w}: ${x}`));
    if (conTeclado && (w === 390 || w === 320 || w === 1280)) mal.push(...(await p.evaluate(tapados)).map((x) => `${donde} a ${w}: ${x}`));
    if (w === 390 || w === 320) mal.push(...(await p.evaluate(chicos)).map((x) => `${donde} a ${w}: chico para el dedo, ${x}`));
    if (w === 390 || w === 320) mal.push(...(await p.evaluate(pegados)).map((x) => `${donde} a ${w}: muy juntos, ${x}`));
    await p.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); scrollTo(0, 0); });
  }
  await p.setViewportSize({ width: 390, height: 664 });
  return mal;
}

/** Lo que se toca mide 44 × 44 px o más, contando el aire que también responde. Los enlaces adentro de un renglón no cuentan. */
export function chicos(): string[] {
  const mal: string[] = [];
  const raiz = document.querySelector('dialog[open]') ?? document.body;
  for (const e of raiz.querySelectorAll<HTMLElement>('a[href], button, input:not([type=hidden]), select, textarea, summary')) {
    if (!e.checkVisibility({ visibilityProperty: true }) || e.closest('.saltar, [inert], dialog:not([open])') || (e as HTMLButtonElement).disabled || e.tabIndex < 0) continue;
    const zona = e.closest('label') ?? e;
    if (e.tagName === 'A' && getComputedStyle(e).display === 'inline' && !e.closest('.cinta') && e.parentElement!.matches('p, li, dd, .suave') && e.parentElement!.textContent!.trim() !== e.textContent!.trim()) continue;
    zona.scrollIntoView({ block: 'center', inline: 'center' });
    const c = zona.getBoundingClientRect();
    const [x, y] = [c.left + c.width / 2, c.top + c.height / 2];
    const suyo = (a: number, b: number) => { const h = document.elementFromPoint(a, b); return !!h && (zona === h || zona.contains(h) || (h.closest('a, button, label, summary') === zona)); };
    const largo = (dx: number, dy: number) => { let n = 1; for (const s of [1, -1]) for (let k = 1; k < 30 && suyo(x + dx * k * s, y + dy * k * s); k++) n++; return n; };
    if (!suyo(x, y)) continue; // La tarjeta entera es el enlace: el punto del medio cae en la foto.
    const [ancho, alto] = [largo(1, 0), largo(0, 1)];
    if (ancho < 44 || alto < 44) mal.push(`${e.tagName.toLowerCase()} «${(e.textContent || e.getAttribute('aria-label') || e.getAttribute('name') || '').trim().slice(0, 30)}»: ${ancho} × ${alto}`);
  }
  scrollTo(0, 0);
  return mal;
}

/** Entre dos cosas que se tocan quedan 8 px o más, medidos sobre lo que se ve: la caja si tiene borde o fondo; si no, la letra y las fotos. */
export function pegados(): string[] {
  const mal: string[] = [];
  const raiz = document.querySelector('dialog[open]') ?? document.body;
  const zonas = new Map<HTMLElement, { c: DOMRect; barra: Element | null }>();
  for (const e of raiz.querySelectorAll<HTMLElement>('a[href], button, input:not([type=hidden]), select, textarea, summary')) {
    if (!e.checkVisibility({ visibilityProperty: true }) || e.closest('.saltar, [inert], dialog:not([open])')) continue;
    const zona = e.closest('label') ?? e;
    if (e.tagName === 'A' && getComputedStyle(e).display === 'inline' && e.parentElement!.matches('p, li, dd, .suave') && e.parentElement!.textContent!.trim() !== e.textContent!.trim()) continue;
    const s = getComputedStyle(zona);
    const conCaja = zona.matches('input, select, textarea') || s.backgroundColor !== 'rgba(0, 0, 0, 0)' || (s.borderLeftStyle !== 'none' && parseFloat(s.borderLeftWidth) > 0);
    const letra = document.createRange(); letra.selectNodeContents(zona);
    const c = conCaja ? zona.getBoundingClientRect() : letra.getBoundingClientRect();
    if (c.width > 1 && c.height > 1) zonas.set(zona, { c, barra: zona.closest('.barra-compra, .panel-guardar, .panel-barra, .elegir-buscar, .encabezado, .panel-cabeza, .hoja-cabeza, .hoja-pie') });
  }
  const lista = [...zonas];
  const nombre = (e: HTMLElement) => `«${(e.textContent || e.getAttribute('aria-label') || e.getAttribute('name') || '').trim().slice(0, 24)}»`;
  lista.forEach(([a, x], i) => {
    for (const [b, y] of lista.slice(i + 1)) {
      if (x.barra !== y.barra || a.contains(b) || b.contains(a)) continue; // Una barra fija pasa por arriba de lo demás.
      const dx = Math.max(x.c.left, y.c.left) - Math.min(x.c.right, y.c.right);
      const dy = Math.max(x.c.top, y.c.top) - Math.min(x.c.bottom, y.c.bottom);
      if (Math.max(dx, dy) < 7.5) mal.push(`${nombre(a)} y ${nombre(b)}: ${Math.max(dx, dy).toFixed(1)} px`);
    }
  });
  return mal;
}
