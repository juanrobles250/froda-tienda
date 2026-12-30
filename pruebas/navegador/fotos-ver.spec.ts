// Cómo se ven las fotos: sin saltos, del tamaño justo, sin deformarse, con su color y con una salida si alguna no llega.
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { CONTROL, diferencia } from './color.ts';
import { expect, ir, lista, original, quieta, test } from './tienda.ts';

const anotar = (texto: string) => test.info().annotations.push({ type: 'medida', description: texto });
/** Suma los saltos de la página, como los mide el navegador. */
const mirarSaltos = (p: Page) => p.addInitScript(() => {
  const w = window as unknown as { saltos: number };
  w.saltos = 0;
  new PerformanceObserver((l) => l.getEntries().forEach((e) => { const s = e as unknown as { value: number; hadRecentInput: boolean }; if (!s.hadRecentInput) w.saltos += s.value; })).observe({ type: 'layout-shift', buffered: true });
});
const saltos = (p: Page) => p.evaluate(() => (window as unknown as { saltos: number }).saltos);

/** Un círculo tiene que seguir siendo un círculo: compara el ancho y el alto de la mancha bordó en la pantalla. */
async function redondez(p: Page, selector: string): Promise<number> {
  const foto = p.locator(selector).first();
  await foto.scrollIntoViewIfNeeded();
  await expect.poll(() => foto.evaluate((i) => { const x = i as HTMLImageElement; return x.complete && x.naturalWidth > 0; })).toBe(true);
  await quieta(p); // Hasta que termina de descubrirse.
  // El centro de la foto, en el centro de la pantalla.
  const c = await foto.evaluate((i) => { i.scrollIntoView({ block: 'center' }); const r = i.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  const { data, info } = await sharp(await p.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const escala = info.width / p.viewportSize()!.width;
  const [cx, cy] = [Math.round(c[0]! * escala), Math.round(c[1]! * escala)];
  const bordo = (x: number, y: number) => { const i = (y * info.width + x) * 3; return Math.abs(data[i]! - 110) < 30 && Math.abs(data[i + 1]! - 31) < 30 && Math.abs(data[i + 2]! - 54) < 30; };
  expect(bordo(cx, cy), `en el centro de ${selector} tendría que estar el círculo`).toBe(true);
  const largo = (dx: number, dy: number) => { let n = 0; for (const s of [1, -1]) for (let k = 1; ; k++) { const [x, y] = [cx + dx * k * s, cy + dy * k * s]; if (x < 0 || y < 0 || x >= info.width || y >= info.height || !bordo(x, y)) break; n++; } return n; };
  return largo(1, 0) / largo(0, 1);
}

test.describe('con la tienda difícil', () => {
  test.use({ semilla: 'dificil' });

  test('nada salta mientras las fotos bajan despacio', async ({ page, tienda }) => {
    await mirarSaltos(page);
    await page.route('**/fotos/**', async (r) => { await new Promise((s) => setTimeout(s, 900)); await r.continue(); });
    for (const ruta of ['/', '/prendas', `/prendas/${tienda.escenario.casos.dos!.slug}`]) {
      await page.goto(ruta, { waitUntil: 'commit' });
      await lista(page);
      const donde = () => page.locator('h1, h2, h3, .precio').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y)]; }));
      const antes = await donde();
      await page.waitForLoadState('networkidle');
      expect(await donde(), ruta).toEqual(antes);
      const total = await saltos(page);
      anotar(`saltos en ${ruta.split('/').slice(0, 2).join('/') || '/'}: ${total.toFixed(3)}`);
      expect(total, ruta).toBeLessThanOrEqual(0.05);
    }
  });

  test('si una foto no llega, queda el nombre y se puede comprar igual', async ({ page, tienda }) => {
    const { slug, nombre } = tienda.escenario.casos.de33!;
    await page.route('**/fotos/**', (r) => r.abort());
    await ir(page, '/prendas');
    const tarjetas = page.locator('.tarjeta');
    await expect(tarjetas.first().locator('.sin-foto')).toBeVisible();
    await expect(tarjetas.first().locator('img')).toHaveCount(0);
    expect((await tarjetas.first().locator('.foto').boundingBox())!.height).toBeGreaterThan(300);
    await ir(page, `/prendas/${slug}`);
    await expect(page.locator('.ficha-foto .sin-foto')).toHaveText(nombre);
    await page.getByRole('button', { name: 'Sumar a la bolsa' }).filter({ visible: true }).click();
    await expect(page.getByRole('dialog', { name: 'Sumada a la bolsa' })).toContainText(nombre);
  });

  test('prendas de una, dos y doce fotos', async ({ page, tienda }) => {
    const { corto, dos, doce } = tienda.escenario.casos;
    await ir(page, `/prendas/${corto!.slug}`);
    await expect(page.locator('.ficha-foto img')).toHaveCount(1);
    await expect(page.locator('.ficha-fotos')).toHaveCount(0);
    for (const [caso, n] of [[dos, 2], [doce, 12]] as const) {
      await ir(page, `/prendas/${caso!.slug}`);
      const otras = page.locator('.ficha-fotos li');
      await expect(otras).toHaveCount(n - 1);
      // Una a todo el ancho y dos de a par: ninguna queda sola en media pantalla.
      const anchos = await otras.evaluateAll((l) => l.map((e) => Math.round((e.getBoundingClientRect().width / innerWidth) * 10) / 10));
      expect(anchos.reduce((a, x) => a + x, 0) % 1, anchos.join(' ')).toBeCloseTo(0, 5);
      await page.getByRole('button', { name: `Ver la foto ${n} entera` }).click();
      const visor = page.locator('dialog[open]');
      await expect(visor.locator('img')).toHaveCount(n);
      // Se abre en la foto que se tocó.
      await expect.poll(() => visor.locator('li').last().evaluate((e) => { const r = e.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 60; })).toBe(true);
      // En el visor cada foto conserva su proporción.
      const medidas = await visor.locator('img').evaluateAll((l) => l.map((i) => { const x = i as HTMLImageElement; const r = x.getBoundingClientRect(); return [r.width / r.height, Number(x.getAttribute('width')) / Number(x.getAttribute('height'))]; }));
      for (const [vista, real] of medidas) expect(Math.abs(vista! / real! - 1)).toBeLessThan(0.01);
      await visor.getByRole('button', { name: 'Cerrar' }).click();
    }
  });

  test('las fotos de más abajo esperan a que se baje', async ({ page }) => {
    const pedidas = new Set<string>();
    page.on('request', (r) => { if (/\/fotos\/\w+-(480|720)\./.test(r.url())) pedidas.add(r.url()); });
    await ir(page, '/prendas');
    await page.waitForLoadState('networkidle');
    const total = await page.locator('.tarjeta img').count();
    anotar(`grilla de ${total} prendas: ${pedidas.size} fotos al entrar`);
    expect(pedidas.size).toBeLessThan(total * 0.75);
    const ultima = page.locator('.tarjeta').last();
    await ultima.scrollIntoViewIfNeeded();
    await expect.poll(() => ultima.locator('img').evaluate((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)).toBe(true);
  });

  test('ninguna proporción se deforma', async ({ page, tienda }) => {
    const { dos, doce } = tienda.escenario.casos;
    await ir(page, '/prendas');
    const cajas = await page.locator('.tarjeta .foto').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return r.width / r.height; }));
    for (const c of cajas) expect(c).toBeCloseTo(0.8, 2);
    for (const caso of [dos, doce]) expect(await redondez(page, `.tarjeta:has(a[href="/prendas/${caso!.slug}"]) img`)).toBeCloseTo(1, 1);
    await ir(page, `/prendas/${doce!.slug}`);
    for (const cual of ['.ficha-foto img', '.ficha-fotos li:nth-child(1) img', '.ficha-fotos li:nth-child(3) img']) expect(await redondez(page, cual), cual).toBeCloseTo(1, 1);
    await page.getByRole('button', { name: 'Ver la foto 1 entera' }).click();
    for (const n of [1, 2, 3]) expect(await redondez(page, `dialog[open] li:nth-child(${n}) img`), `foto ${n} del visor`).toBeCloseTo(1, 1);
  });
});

test('al abrir una foto entera se sigue viendo la que ya estaba, hasta que baja la grande', async ({ page }) => {
  let soltar = () => {};
  const seSuelta = new Promise<void>((r) => { soltar = r; });
  await page.route(/\/fotos\/\w+-(1080|1440)\./, async (r) => { await seSuelta; await r.continue(); });
  await ir(page, '/prendas/chaleco-con-botones-de-estrella');
  /** Cuánto varía el color en el medio de la foto: un recuadro vacío es liso. */
  const variedad = async (n: number) => {
    const c = (await page.locator('dialog[open] li').nth(n - 1).locator('.foto').boundingBox())!;
    const { channels } = await sharp(await page.screenshot({ clip: { x: c.x + c.width / 2 - 80, y: c.y + c.height / 2 - 80, width: 160, height: 160 } })).stats();
    return Math.max(...channels.slice(0, 3).map((x) => x.stdev));
  };
  const grande = (n: number) => page.locator('dialog[open] li').nth(n - 1).locator('img').evaluate((i) => { const x = i as HTMLImageElement; return x.complete && x.naturalWidth > 0 && /-(1080|1440)\./.test(x.currentSrc); });
  for (const n of [1, 3]) {
    const chica = page.locator('.ficha-foto .foto, .ficha-fotos .foto').nth(n - 1);
    await chica.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await expect.poll(() => chica.locator('img').evaluate((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)).toBe(true);
    await page.getByRole('button', { name: `Ver la foto ${n} entera` }).click();
    await quieta(page);
    expect(await grande(n), 'la grande tiene que estar frenada').toBe(false);
    expect(await variedad(n), `la foto ${n}, mientras baja la grande`).toBeGreaterThan(3);
    if (n === 3) { soltar(); await expect.poll(() => grande(n)).toBe(true); expect(await variedad(n)).toBeGreaterThan(3); }
    await page.locator('dialog[open]').getByRole('button', { name: 'Cerrar' }).click();
  }
});

test('baja solo el tamaño que hace falta y la principal primero', async ({ page }) => {
  const pedidas: { ancho: number; peso: number; url: string }[] = [];
  page.on('response', async (r) => { const m = /\/fotos\/\w+-(\d+)\.webp/.exec(r.url()); if (m) pedidas.push({ ancho: Number(m[1]), peso: (await r.body().catch(() => Buffer.alloc(0))).length, url: r.url() }); });
  await ir(page, '/prendas');
  await page.waitForLoadState('networkidle');
  const fotos = page.locator('.tarjeta img');
  const datos = await fotos.evaluateAll((l) => l.map((i) => { const x = i as HTMLImageElement; return { prioridad: x.fetchPriority, espera: x.loading, ancho: x.getBoundingClientRect().width * devicePixelRatio }; }));
  expect(datos[0]).toMatchObject({ prioridad: 'high', espera: 'eager' });
  expect(datos.slice(1).every((d) => d.espera === 'lazy' && d.prioridad !== 'high')).toBe(true);
  const alEntrar = pedidas.filter((p) => p.ancho > 320).length;
  expect(pedidas.find((p) => p.ancho > 320)!.url).toBe(await fotos.first().evaluate((i) => (i as HTMLImageElement).currentSrc));
  for (let y = 0; y < 12; y++) { await page.evaluate(() => scrollBy(0, 400)); await page.waitForTimeout(80); }
  await page.waitForLoadState('networkidle');
  const [grandes, medias, chicas] = [720, 480, 320].map((a) => pedidas.filter((p) => p.ancho === a)) as [typeof pedidas, typeof pedidas, typeof pedidas];
  expect(grandes.length + medias.length).toBe(datos.length);
  // Las chicas son las de los tipos de prenda, arriba. Las que quedan al costado esperan a que se deslice; cuántas, depende de cada navegador.
  expect(chicas.length).toBeLessThanOrEqual(await page.locator('.rubros img').count());
  expect(grandes.length + medias.length + chicas.length).toBe(pedidas.length);
  for (const p of pedidas) expect(p.peso, p.url).toBeLessThanOrEqual(60 * 1024);
  anotar(`grilla a 390: ${alEntrar} de ${datos.length} fotos al entrar; la más pesada, ${Math.round(Math.max(...pedidas.map((p) => p.peso)) / 1024)} KB`);

  pedidas.length = 0;
  await page.locator('.tarjeta a').first().click();
  await expect(page.locator('.ficha-foto')).toBeVisible();
  await page.waitForLoadState('networkidle');
  // Se mira la que quedó en pantalla: si es la misma de la grilla, el navegador no la vuelve a pedir.
  const principal = await page.locator('.ficha-foto img').evaluate((i) => (i as HTMLImageElement).currentSrc);
  const vistas = [{ url: principal, ancho: Number(/-(\d+)\.webp$/.exec(principal)![1]), peso: (await (await page.request.get(principal)).body()).length }, ...pedidas.filter((p) => p.url !== principal)];
  for (const p of vistas) { expect(p.ancho, p.url).toBeLessThanOrEqual(720); expect(p.peso, p.url).toBeLessThanOrEqual(150 * 1024); }
  expect(vistas[0]!.peso).toBeGreaterThan(0);
  anotar(`ficha a 390: ${vistas.map((p) => `${p.ancho} px, ${Math.round(p.peso / 1024)} KB`).join(' · ')}`);
});

test('cada teléfono baja la foto principal una sola vez y en el tamaño justo', async ({ browser, tienda }) => {
  // Ancho en puntos y píxeles por punto de los teléfonos más comunes, del más chico al más grande.
  const telefonos = [[360, 2], [360, 3], [375, 2], [375, 3], [384, 2.8125], [390, 3], [393, 2.75], [402, 3], [412, 2.625], [412, 3.5], [414, 2], [440, 3]] as const;
  const mal: string[] = [];
  for (const [ancho, puntos] of telefonos) {
    const contexto = await browser.newContext({ viewport: { width: ancho, height: 700 }, screen: { width: ancho, height: 850 }, deviceScaleFactor: puntos, baseURL: tienda.url });
    const p = await contexto.newPage();
    const bajadas = new Map<string, string[]>();
    p.on('request', (r) => { const m = /\/fotos\/(\w+)-(\d+)\.webp/.exec(r.url()); if (m && !bajadas.get(m[1]!)?.includes(m[2]!)) bajadas.set(m[1]!, [...(bajadas.get(m[1]!) ?? []), m[2]!]); });
    for (const ruta of ['/', '/prendas']) {
      await p.goto('about:blank'); // Lo que quedó pidiendo la página anterior no cuenta.
      bajadas.clear();
      await p.goto(ruta);
      const principal = p.locator('.portada img, .tarjeta img').first();
      await expect.poll(() => principal.evaluate((i) => (i as HTMLImageElement).complete)).toBe(true);
      const { caja, clave, archivo } = await principal.evaluate((i) => { const m = /(\w+)-(\d+)\.webp/.exec((i as HTMLImageElement).currentSrc)!; return { caja: i.getBoundingClientRect().width, clave: m[1]!, archivo: Number(m[2]) }; });
      const tamanos = (bajadas.get(clave) ?? []).filter((t) => t !== '320'); // La de 320 es la misma foto en chico, entre los tipos de prenda.
      if (tamanos.length !== 1) mal.push(`${ruta} en ${ancho} × ${puntos}: la principal baja en ${tamanos.join(' y ')}`);
      if (archivo > 720 || archivo / caja < 1.6) mal.push(`${ruta} en ${ancho} × ${puntos}: la principal ocupa ${Math.round(caja)} y baja en ${archivo}`);
    }
    await contexto.close();
  }
  expect(mal).toEqual([]);
});

test('al compartir una prenda, WhatsApp encuentra su foto y su nombre', async ({ tienda, request }) => {
  const ruta = '/prendas/chaleco-con-botones-de-estrella';
  const pagina = await (await request.get(ruta)).text();
  const dato = (que: string) => new RegExp(`<meta property="og:${que}" content="([^"]*)"`).exec(pagina)?.[1] ?? '';
  expect(dato('title')).toBe('Chaleco con botones de estrella');
  expect(dato('url')).toBe(tienda.url + ruta);
  const foto = await request.get(dato('image')); // La dirección va completa: WhatsApp la pide desde afuera.
  expect(foto.headers()['content-type']).toBe('image/jpeg');
  const { width, height } = await sharp(await foto.body()).metadata();
  expect(width).toBeGreaterThanOrEqual(600);
  expect(height! / width!).toBeGreaterThan(1.2);
  expect((await foto.body()).length).toBeLessThan(200 * 1024);
});

test('los colores de las prendas no cambian', async ({ page, request }) => {
  // En qué prenda y en qué lugar quedó cada foto de control de la sesión.
  const lugar: Record<number, [string, number]> = { 25: ['Camisa blanca de manga corta', 1], 38: ['Chaleco con botones de estrella', 0], 4: ['Vestido de satén con encaje', 0] };
  await ir(page, '/prendas');
  for (const [n, control, que] of CONTROL) {
    const [prenda, i] = lugar[n]!;
    const slug = await page.locator('.tarjeta').getByRole('link', { name: prenda }).getAttribute('href');
    // En la hoja de las fotos están todas y en orden.
    const claves = [...(await (await request.get(slug!)).text()).split('id="fotos"')[1]!.matchAll(/<img src="\/fotos\/(\w+)-/g)].map((m) => m[1]!);
    for (const ancho of [480, 720, 1080]) {
      const r = await request.get(`/fotos/${claves[i]}-${ancho}.webp`);
      expect(r.status(), `Froda-${n} a ${ancho}`).toBe(200);
      const d = await diferencia(original(n), await r.body(), control);
      if (ancho === 720) anotar(`Froda-${n}, ${que}: ${d.zona.toFixed(1)} puntos en la zona de control, ${d.peor.toFixed(1)} en el peor sector (0 a 255)`);
      expect(d.zona, `Froda-${n} a ${ancho}`).toBeLessThanOrEqual(3);
      expect(d.peor, `Froda-${n} a ${ancho}`).toBeLessThanOrEqual(6);
    }
  }
});
