// Títulos, descripciones, precios y talles: de una palabra a 90 letras, sin cortes, sin puntos suspensivos y sin una palabra sola al final.
import type { Locator, Page } from '@playwright/test';
import { CASOS } from './casos.ts';
import { completar, confirmar, enElPedido, expect, ir, quieta, sumar, test } from './tienda.ts';

test.use({ semilla: 'dificil' });
const ANCHOS = [320, 390, 768, 1280];
const LARGOS = ['corto', 'de33', 'de60', 'de90', 'palabra', 'tildes', 'codigo'] as const;
const limpio = (t: string) => t.replace(/\u00A0/g, ' ');

/** Dónde cae cada palabra y si algo de lo escrito queda tapado por el borde de algún bloque. */
const leer = (l: Locator) => l.evaluate((e) => {
  const renglones = new Map<number, string[]>();
  const fuera: string[] = [];
  const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
    for (const m of n.data.matchAll(/[^\s\u00A0]+/g)) {
      const r = document.createRange();
      r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      const cajas = [...r.getClientRects()];
      const y = Math.round(cajas[0]!.top);
      const fila = [...renglones.keys()].find((k) => Math.abs(k - y) < 6) ?? y;
      renglones.set(fila, [...(renglones.get(fila) ?? []), m[0]]);
      for (const c of cajas) for (let p: Element | null = n.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        const b = p.getBoundingClientRect();
        if (c.left < b.left - 1 || c.right > b.right + 1) fuera.push(m[0]);
        if (p.scrollHeight <= p.clientHeight + 1 && (c.top < b.top - 1 || c.bottom > b.bottom + 1)) fuera.push(m[0]);
      }
    }
  }
  const s = getComputedStyle(e);
  return { texto: e.textContent!, renglones: [...renglones.values()], fuera, puntos: s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none', derecha: e.getBoundingClientRect().right <= innerWidth, ancho: e.scrollWidth - e.clientWidth };
});
async function entero(l: Locator, esperado: string, donde: string) {
  const r = await leer(l);
  expect(limpio(r.texto), donde).toBe(esperado);
  expect({ fuera: r.fuera, puntos: r.puntos, derecha: r.derecha, sobra: Math.max(0, r.ancho) }, donde).toEqual({ fuera: [], puntos: false, derecha: true, sobra: 0 });
  // Con tres palabras o más, el último renglón no queda con una sola. El código pegado no cuenta: no es un título.
  if (!esperado.startsWith('<') && esperado.split(' ').length > 2 && r.renglones.length > 1) expect(r.renglones.at(-1)!.length, `${donde}: el último renglón es «${r.renglones.at(-1)!.join(' ')}»`).toBeGreaterThan(1);
  return r;
}
const alAncho = (p: Page, w: number) => p.setViewportSize({ width: w, height: w < 700 ? 664 : 800 });

test('el nombre se lee entero en la selección', async ({ page, tienda }) => {
  await ir(page, '/prendas');
  for (const w of ANCHOS) {
    await alAncho(page, w);
    for (const c of LARGOS) await entero(page.locator(`.tarjeta-nombre a[href="/prendas/${tienda.escenario.casos[c]!.slug}"]`), CASOS[c].nombre, `${c} a ${w}`);
  }
});

test('el nombre se lee entero en su página, en la hoja, en la bolsa y en la compra', async ({ page, tienda }) => {
  test.setTimeout(60_000);
  for (const c of LARGOS) {
    await alAncho(page, 390);
    await ir(page, `/prendas/${tienda.escenario.casos[c]!.slug}`);
    for (const w of ANCHOS) { await alAncho(page, w); await entero(page.locator('.ficha h1'), CASOS[c].nombre, `ficha de ${c} a ${w}`); }
    await alAncho(page, 320);
    await page.getByRole('button', { name: 'Ver la foto 1 entera' }).click();
    await quieta(page);
    await entero(page.locator('dialog[open] .hoja-titulo'), CASOS[c].nombre, `visor de ${c}`);
    await page.getByRole('button', { name: 'Cerrar' }).click();
    await page.getByRole('button', { name: 'Sumar a la bolsa' }).filter({ visible: true }).click();
    await expect(page.locator('dialog[open] .nombre-prenda').first()).toBeVisible();
    await quieta(page);
    await entero(page.locator('dialog[open] .nombre-prenda').first(), CASOS[c].nombre, `hoja de ${c}`);
  }
  for (const ruta of ['/bolsa', '/compra']) {
    await ir(page, ruta);
    for (const w of ANCHOS) {
      await alAncho(page, w);
      const nombres = page.locator(ruta === '/bolsa' ? '.linea .nombre-prenda' : '.resumen-linea .nombre-prenda');
      await expect(nombres).toHaveCount(LARGOS.length);
      for (let i = 0; i < LARGOS.length; i++) await entero(nombres.nth(i), CASOS[LARGOS[i]!].nombre, `${ruta}, ${LARGOS[i]} a ${w}`);
    }
  }
});

test('las tildes, la ñ y las comillas no salen cortadas', async ({ page, tienda }) => {
  const { slug } = tienda.escenario.casos.tildes!;
  await alAncho(page, 390);
  // La misma letra, con y sin los bordes que podrían taparla, tiene que verse igual.
  const igual = async (l: Locator, donde: string) => {
    await l.scrollIntoViewIfNeeded();
    await quieta(page);
    const c = (await l.boundingBox())!;
    const clip = { x: Math.max(0, c.x), y: Math.max(0, c.y - 8), width: Math.min(c.width, 390), height: c.height + 16 };
    const antes = await page.screenshot({ clip });
    await l.evaluate((e) => { for (let p: HTMLElement | null = e as HTMLElement; p && !p.matches('dialog, body'); p = p.parentElement) p.style.setProperty('overflow', 'visible', 'important'); });
    expect(antes.equals(await page.screenshot({ clip })), donde).toBe(true);
  };
  await ir(page, '/prendas');
  await igual(page.locator(`.tarjeta-nombre a[href="/prendas/${slug}"]`), 'selección');
  await ir(page, `/prendas/${slug}`);
  await igual(page.locator('.ficha h1'), 'ficha');
  await page.getByRole('button', { name: 'Ver la foto 1 entera' }).click();
  await igual(page.locator('dialog[open] .hoja-titulo'), 'visor');
});

test('las descripciones respetan los renglones y el código se ve como texto', async ({ page, tienda }) => {
  const { corto, de33, de60, de90, tildes, codigo } = tienda.escenario.casos;
  await alAncho(page, 320);
  await ir(page, `/prendas/${corto!.slug}`);
  await expect(page.locator('.ficha-descripcion')).toHaveCount(0);
  for (const [caso, clave] of [[de33, 'de33'], [de60, 'de60'], [de90, 'de90'], [tildes, 'tildes'], [codigo, 'codigo']] as const) {
    await ir(page, `/prendas/${caso!.slug}`);
    const d = page.locator('.ficha-descripcion');
    expect(await d.evaluate((e) => (e as HTMLElement).innerText), clave).toBe(CASOS[clave].descripcion.trim());
    const r = await leer(d);
    expect({ fuera: r.fuera, derecha: r.derecha, sobra: Math.max(0, r.ancho) }, clave).toEqual({ fuera: [], derecha: true, sobra: 0 });
  }
  await expect(page.locator('.ficha-descripcion b, .ficha-descripcion script, .ficha h1 img')).toHaveCount(0);
  await expect(page).toHaveTitle(`${CASOS.codigo.nombre} · FRODA`);
});

test('los precios y los talles entran en su lugar a 320', async ({ page, tienda }) => {
  await alAncho(page, 320);
  await ir(page, '/prendas');
  const precios = await page.locator('.tarjeta .precio').evaluateAll((l) => l.map((e) => {
    const r = document.createRange(); r.selectNodeContents(e);
    const t = r.getBoundingClientRect(); const c = e.closest('.tarjeta')!.getBoundingClientRect();
    return { texto: e.textContent, renglones: new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size, entra: t.left >= c.left - 1 && t.right <= c.right + 1 };
  }));
  for (const p of precios) expect(p).toEqual({ texto: p.texto, renglones: 1, entra: true });
  expect(precios.map((p) => limpio(p.texto!))).toEqual(expect.arrayContaining(['$ 1.234', '$ 12.345', '$ 123.456', '$ 12.345.678,90', '$ 1.234.567', '[PRECIO]']));
  await ir(page, `/prendas/${tienda.escenario.casos.talles!.slug}`);
  const talles = await page.locator('.pastilla').evaluateAll((l) => l.map((e) => {
    const r = document.createRange(); r.selectNode([...e.childNodes].find((n) => n.nodeType === 3)!);
    const t = r.getBoundingClientRect(); const c = e.getBoundingClientRect();
    return { texto: e.textContent, alto: c.height >= 44 && c.width >= 44, aire: Math.round(t.left - c.left) >= 8 && Math.round(c.right - t.right) >= 8, renglon: e.scrollHeight <= e.clientHeight + 1 };
  }));
  expect(talles.map((t) => t.texto)).toEqual(['S', 'M', '38', 'S/M', 'Único', '[TALLE]']);
  for (const t of talles) expect(t).toEqual({ texto: t.texto, alto: true, aire: true, renglon: true });
  for (const c of ['de90', 'palabra'] as const) {
    await ir(page, `/prendas/${tienda.escenario.casos[c]!.slug}`);
    const barra = await page.locator('.barra-compra').evaluate((b) => { const [p, x] = [b.querySelector('.barra-precio')!.getBoundingClientRect(), b.querySelector('.boton')!]; const y = x.getBoundingClientRect(); return { separados: y.left - p.right >= 8, entra: p.left >= 16 && y.right <= innerWidth - 16, texto: x.scrollWidth <= x.clientWidth, renglon: p.height < 30 }; });
    expect(barra, c).toEqual({ separados: true, entra: true, texto: true, renglon: true });
  }
});

test.describe('con la letra agrandada', () => {
  test.use({ bypassCSP: true });
  test('al doble de tamaño no se pierde nada, tampoco al comprar', async ({ page, tienda }) => {
    test.setTimeout(60_000);
    await alAncho(page, 390);
    const alDoble = async (donde: string) => {
      const quedo = await page.evaluate(() => {
        const con = [...document.querySelectorAll<HTMLElement>('body *')].filter((e) => !e.closest('dialog, svg, .oculto') && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()));
        const medidas = con.map((e) => { const s = getComputedStyle(e); return [parseFloat(s.fontSize), parseFloat(s.lineHeight)] as const; });
        con.forEach((e, i) => { e.style.fontSize = `${medidas[i]![0] * 2}px`; if (medidas[i]![1]) e.style.lineHeight = `${medidas[i]![1] * 2}px`; });
        const renglones = (e: Element) => [...e.childNodes].filter((n) => n.nodeType === 3).flatMap((n) => { const r = document.createRange(); r.selectNodeContents(n); return [...r.getClientRects()].filter((c) => c.width > 0); });
        // Nada sale de la pantalla ni, en la selección, de su columna.
        const cortados = con.filter((e) => { const b = e.closest('.tarjeta, .rubros li')?.getBoundingClientRect(); return renglones(e).some((c) => c.right > (b?.right ?? innerWidth) + 1 || c.left < (b?.left ?? 0) - 1); }).map((e) => `${e.className || e.tagName}: ${e.textContent!.trim().slice(0, 30)}`);
        // Lo que se ve en la primera pantalla tampoco queda tapado por otra cosa.
        const tapados = con.filter((e) => renglones(e).some((c) => { const [x, y] = [c.left + c.width / 2, c.top + c.height / 2]; if (y < 0 || y > innerHeight - 90) return false; const h = document.elementFromPoint(x, y); return !!h && !h.contains(e) && !e.contains(h) && !h.closest('a, button, label')?.contains(e); })).map((e) => `${e.className || e.tagName}: ${e.textContent!.trim().slice(0, 30)}`);
        // En la bolsa, la compra y el pedido, una palabra común entra entera en su renglón.
        const partidas = [...document.querySelectorAll('.linea-datos, .linea-quitar, .resumen-linea, .cuentas, .bolsa-total')].flatMap((e) => {
          const textos = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), mal: string[] = [];
          while (textos.nextNode()) for (const m of textos.currentNode.textContent!.matchAll(/\p{L}{2,10}/gu)) {
            const r = document.createRange(); r.setStart(textos.currentNode, m.index); r.setEnd(textos.currentNode, m.index + m[0].length);
            if (new Set([...r.getClientRects()].filter((c) => c.width > 0).map((c) => Math.round(c.top))).size > 1) mal.push(m[0]);
          }
          return mal;
        });
        return { cortados, tapados, partidas, alCostado: document.documentElement.scrollWidth - innerWidth };
      });
      expect(quedo, donde).toEqual({ cortados: [], tapados: [], partidas: [], alCostado: 0 });
    };
    for (const c of ['de60', 'de90'] as const) await sumar(page, tienda.escenario.casos[c]!.slug);
    for (const ruta of ['/', '/prendas', `/prendas/${tienda.escenario.casos.de60!.slug}`, '/como-comprar', '/cuenta/entrar', '/bolsa', '/compra']) { await ir(page, ruta); await alDoble(ruta); }
    await ir(page, '/compra');
    await completar(page);
    await page.getByText('Retiro en el showroom').click();
    await page.locator('.compra-pasos').getByText('Transferencia').click();
    await confirmar(page);
    await enElPedido(page);
    await alDoble('el pedido');
  });
});

test('el título de la portada: el primer renglón entero y el segundo en dos como mucho, en cualquier ancho', async ({ page }) => {
  await ir(page, '/');
  const mal: string[] = [];
  for (const ancho of [320, 360, 375, 390, 412, 430, 600, 700, 768, 820, 1024, 1180, 1280, 1366, 1440, 1536, 1920, 2560]) {
    await page.setViewportSize({ width: ancho, height: 760 });
    const [uno, dos] = await page.locator('.portada h1').evaluate((h) => [h.firstChild!, h.querySelector('em')!].map((n) => { const r = document.createRange(); r.selectNodeContents(n); return new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size; }));
    if (uno !== 1 || dos! > (ancho < 700 ? 1 : 2)) mal.push(`${ancho} px: ${uno} y ${dos} renglones`);
  }
  expect(mal).toEqual([]);
});
