// Los tiempos y los pesos que pide la guía, con un teléfono lento y mala señal: procesador 4 veces más lento, 1,6 Mb/s y 150 ms.
// Se corre sola, sin otras pruebas al lado. Cada número es la mediana de tres cargas desde cero.
import type { Browser, Page } from '@playwright/test';
import { expect, ir, lista, prendaNueva, test, type Tienda } from './tienda.ts';

const VECES = 3;
const anotar = (texto: string) => test.info().annotations.push({ type: 'medida', description: texto });
const mediana = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1]!;
// La pantalla de 3 puntos por píxel es la que baja la foto más pesada.
const celular = { viewport: { width: 390, height: 664 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } as const;

async function lenta(p: Page, red = true) {
  const c = await p.context().newCDPSession(p);
  await c.send('Network.enable');
  if (red) await c.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
  await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  return c;
}

interface Carga { fcp: number; lcp: number; cls: number; js: number; letras: number; css: number; fotos: number; total: number; mayorFoto: number }
async function cargar(b: Browser, t: Tienda, ruta: string): Promise<Carga> {
  const contexto = await b.newContext({ ...celular, baseURL: t.url });
  const p = await contexto.newPage();
  await p.addInitScript(() => {
    const w = window as unknown as { lcp: number; cls: number }; w.lcp = 0; w.cls = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => { w.lcp = e.startTime; })).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => l.getEntries().forEach((e) => { const s = e as unknown as { value: number; hadRecentInput: boolean }; if (!s.hadRecentInput) w.cls += s.value; })).observe({ type: 'layout-shift', buffered: true });
  });
  const c = await lenta(p);
  const tipos = new Map<string, string>();
  const pesos: [string, number][] = [];
  c.on('Network.responseReceived', (e) => tipos.set(e.requestId, e.type));
  c.on('Network.loadingFinished', (e) => pesos.push([tipos.get(e.requestId) ?? 'Other', e.encodedDataLength]));
  await p.goto(ruta);
  await lista(p);
  await p.waitForLoadState('networkidle');
  const vista = await p.evaluate(() => { const w = window as unknown as { lcp: number; cls: number }; return { fcp: performance.getEntriesByName('first-contentful-paint')[0]!.startTime, lcp: w.lcp, cls: w.cls }; });
  await contexto.close();
  const de = (tipo: string) => pesos.filter(([t]) => t === tipo).map(([, n]) => n / 1024);
  const suma = (l: number[]) => l.reduce((a, x) => a + x, 0);
  return { ...vista, js: suma(de('Script')), letras: suma(de('Font')), css: suma(de('Stylesheet')), fotos: suma(de('Image')), mayorFoto: Math.max(0, ...de('Image')), total: suma(pesos.map(([, n]) => n / 1024)) };
}

for (const [que, ruta] of [['portada', '/'], ['selección', '/prendas'], ['ficha', '/prendas/chaleco-con-botones-de-estrella'], ['cita', '/cita']] as const) {
  test(`${que}: se ve lo principal en 2,5 s y pesa lo justo`, async ({ browser, tienda }) => {
    test.setTimeout(60_000);
    const cargas: Carga[] = [];
    for (let i = 0; i < VECES; i++) cargas.push(await cargar(browser, tienda, ruta));
    const m = Object.fromEntries((Object.keys(cargas[0]!) as (keyof Carga)[]).map((k) => [k, mediana(cargas.map((c) => c[k]))])) as unknown as Carga;
    anotar(`${que}: empieza a verse a los ${(m.fcp / 1000).toFixed(2)} s, lo principal a los ${(m.lcp / 1000).toFixed(2)} s (${cargas.map((c) => (c.lcp / 1000).toFixed(2)).join(', ')}); saltos ${m.cls.toFixed(3)}; programa ${m.js.toFixed(0)} KB, letras ${m.letras.toFixed(0)} KB, estilos ${m.css.toFixed(0)} KB, fotos ${m.fotos.toFixed(0)} KB (la mayor, ${m.mayorFoto.toFixed(0)}), todo ${m.total.toFixed(0)} KB`);
    expect.soft(m.lcp).toBeLessThanOrEqual(2500);
    expect.soft(m.cls).toBeLessThanOrEqual(0.05);
    expect.soft(m.js).toBeLessThanOrEqual(140);
    expect.soft(m.letras).toBeLessThanOrEqual(110);
    if (ruta === '/') expect.soft(m.total).toBeLessThanOrEqual(700);
  });
}

test('cada toque responde en menos de 200 ms', async ({ browser, tienda }) => {
  test.setTimeout(60_000);
  const prenda = await prendaNueva(tienda, 'Blusa rápida', { talles: ['S', 'M'] });
  const peores: number[] = [];
  const detalle: string[] = [];
  for (let i = 0; i < VECES; i++) {
    const contexto = await browser.newContext({ ...celular, baseURL: tienda.url });
    const p = await contexto.newPage();
    await p.addInitScript(() => { const w = window as unknown as { toques: number[] }; w.toques = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if ((e as unknown as { interactionId: number }).interactionId) w.toques.push(e.duration); })).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit); });
    await lenta(p, false);
    const toques: [string, number][] = [];
    const medir = async (que: string, hacer: () => Promise<unknown>) => { await p.evaluate(() => { (window as unknown as { toques: number[] }).toques = []; }); await hacer(); await p.waitForTimeout(450); toques.push([que, Math.max(0, ...await p.evaluate(() => (window as unknown as { toques: number[] }).toques))]); };
    await ir(p, '/prendas');
    await medir('abrir los filtros', () => p.getByRole('button', { name: 'Filtrar' }).tap());
    await medir('elegir un filtro', () => p.locator('dialog[open] .pastilla').first().tap());
    await p.goto(`/prendas/${prenda.slug}`);
    await lista(p);
    await medir('elegir el talle', () => p.getByText('M', { exact: true }).tap());
    await medir('sumar a la bolsa', () => p.getByRole('button', { name: 'Sumar a la bolsa' }).filter({ visible: true }).tap());
    await p.locator('dialog[open]').getByRole('link', { name: 'Continuar con la compra' }).tap();
    await p.getByRole('heading', { level: 1, name: 'Tu compra' }).waitFor();
    await medir('abrir el menú', () => p.getByRole('button', { name: 'Menú' }).tap());
    await ir(p, '/cita');
    await medir('elegir el día de la cita', () => p.locator('.dia').nth(1).tap());
    await medir('elegir la hora', () => p.locator('.pastilla').first().tap());
    peores.push(Math.max(...toques.map(([, n]) => n)));
    detalle.push(toques.map(([q, n]) => `${q} ${n}`).join(', '));
    await contexto.close();
  }
  anotar(`el toque más lento: ${mediana(peores)} ms (${detalle[1]})`);
  expect(mediana(peores)).toBeLessThanOrEqual(200);
});

test('las animaciones no se traban: ningún cuadro de más de 50 ms', async ({ browser, tienda }) => {
  test.setTimeout(60_000);
  const nombres = ['la foto que crece', 'la hoja que sube', 'el menú', 'la foto que se descubre', 'la etiqueta que se mece'] as const;
  const peores = nombres.map(() => [] as number[]);
  for (let i = 0; i < VECES; i++) {
    const contexto = await browser.newContext({ ...celular, baseURL: tienda.url });
    const p = await contexto.newPage();
    await lenta(p, false);
    await ir(p, '/prendas');
    await p.waitForLoadState('networkidle');
    /** El hueco más largo entre dos cuadros mientras dura la animación. */
    const mientras = async (ms: number, hacer: () => Promise<unknown>, desde: 'transitionstart' | 'animationstart' | 'pagina' = 'transitionstart') => {
      await p.evaluate(({ ms, desde }) => {
        const w = window as unknown as { hueco: Promise<number> };
        const contar = () => new Promise<number>((si) => { let [antes, peor] = [0, 0]; const inicio = performance.now(); const paso = (t: number) => { if (antes) peor = Math.max(peor, t - antes); antes = t; if (performance.now() - inicio < ms) requestAnimationFrame(paso); else si(peor); }; requestAnimationFrame(paso); });
        if (desde === 'pagina') {
          const o = document.startViewTransition.bind(document);
          w.hueco = new Promise((si) => { document.startViewTransition = ((a: () => void) => { const t = o(a); void t.ready.then(() => contar().then(si)); document.startViewTransition = o; return t; }) as typeof document.startViewTransition; });
        } else w.hueco = new Promise((si) => { document.addEventListener(desde, () => { void contar().then(si); }, { once: true, capture: true }); });
      }, { ms, desde });
      await hacer();
      return p.evaluate(() => Promise.race([(window as unknown as { hueco: Promise<number> }).hueco, new Promise<number>((si) => setTimeout(() => si(-1), 4000))]));
    };
    peores[0]!.push(await mientras(380, () => p.locator('.tarjeta a').first().tap(), 'pagina'));
    await p.waitForTimeout(500);
    peores[1]!.push(await mientras(280, () => p.getByRole('button', { name: 'Ver la foto 1 entera' }).tap()));
    await p.locator('dialog[open]').getByRole('button', { name: 'Cerrar' }).tap();
    await p.waitForTimeout(400);
    peores[2]!.push(await mientras(280, () => p.getByRole('button', { name: 'Menú' }).tap()));
    await ir(p, '/');
    // Recién con el velo puesto hay algo para medir: si baja antes, la foto se ve directo.
    await expect(p.locator('.tarjeta').nth(2).locator('.foto')).toHaveAttribute('data-ver', 'no');
    await p.waitForLoadState('networkidle');
    // Baja de a poco, como con el dedo. De un salto habría que dibujar una pantalla entera en un solo cuadro, y eso no le pasa a nadie.
    peores[3]!.push(await mientras(500, () => p.evaluate(() => { document.querySelectorAll('.tarjeta')[2]!.scrollIntoView({ block: 'center', behavior: 'smooth' }); })));
    await ir(p, '/cita');
    await p.waitForLoadState('networkidle');
    peores[4]!.push(await mientras(700, () => p.locator('.dia').nth(1).tap(), 'animationstart'));
    await contexto.close();
  }
  nombres.forEach((n, i) => { anotar(`${n}: el cuadro más largo, ${mediana(peores[i]!).toFixed(0)} ms (${peores[i]!.map((x) => x.toFixed(0)).join(', ')})`); });
  nombres.forEach((n, i) => { expect.soft(Math.min(...peores[i]!), `${n}: alguna vez no se animó`).toBeGreaterThan(0); expect.soft(Math.round(mediana(peores[i]!)), n).toBeLessThanOrEqual(50); }); // Tres cuadros justos dan 50,1.
});
