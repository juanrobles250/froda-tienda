// Lo que un curioso o alguien con mala intención podría probar. La lista sale de controles.md.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { connect } from 'node:net';
import { join } from 'node:path';
import { request as pedidos } from '@playwright/test';
import { completar, confirmar, enElPedido, equipo, expect, ir, otra, prendaNueva, sesion, sumar, test, type Tienda } from './tienda.ts';

const cuentas = JSON.parse(readFileSync('semilla/cuentas.json', 'utf8')) as Record<'equipo' | 'clienta', { mail: string; clave: string }>;
const suelto = (t: Tienda, extra: Record<string, string> = {}) => pedidos.newContext({ baseURL: t.url, extraHTTPHeaders: extra });
/** Un pedido armado a mano, con la dirección que se le quiera poner y desde la conexión que se quiera. */
const aMano = (t: Tienda, host: string, ruta: string, cuerpo: string, localAddress = '127.0.0.1') => new Promise<number>((si, no) => {
  const headers = { Host: host, Origin: `http://${host}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(cuerpo) };
  http.request({ host: '127.0.0.1', port: new URL(t.url).port, path: ruta, method: 'POST', headers, localAddress }, (r) => { r.resume(); si(r.statusCode!); }).on('error', no).end(cuerpo);
});
const PANEL = ['/panel', '/panel/vender', '/panel/pedidos', '/panel/prendas', '/panel/prendas?ver=resumen', '/panel/prendas/nueva', '/panel/etiquetas', '/panel/viajes', '/panel/precios', '/panel/clientas', '/panel/clientas?ver=cuentas', '/panel/clientas?ver=web', '/panel/clientas/nueva', '/panel/clientas/00000000-0000-4000-8000-000000000000/cuenta', '/panel/finanzas', '/panel/caja', '/panel/mas', '/panel/medios', '/panel/equipo', '/panel/ajustes', '/panel/arrepentimientos', '/panel/citas', '/panel/citas/nueva', '/panel/citas/horarios'];

test('cada página sale con sus cabeceras y una clave nueva para sus programas', async ({ tienda, browser }) => {
  const r = await suelto(tienda);
  const claves = new Set<string>();
  for (const ruta of ['/', '/prendas', '/bolsa', '/compra', '/cuenta/entrar', '/no-existe']) {
    const h = (await r.get(ruta)).headers();
    const csp = h['content-security-policy']!;
    expect(csp, ruta).toContain("default-src 'none'");
    expect(csp, ruta).toContain("frame-ancestors 'none'");
    expect(/script-src [^;]*/.exec(csp)![0], ruta).not.toMatch(/unsafe|http|\*/);
    claves.add(/'nonce-([^']+)'/.exec(csp)![1]!);
    expect(h).toMatchObject({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY', 'cross-origin-opener-policy': 'same-origin' });
    expect(h['permissions-policy']).toContain('camera=()');
    expect(h['cache-control'], ruta).toBe(ruta.startsWith('/cuenta') ? 'private, no-store' : 'private, no-cache');
    expect(Object.keys(h).filter((k) => /^(server|x-powered-by)$/.test(k))).toEqual([]);
  }
  expect(claves.size).toBe(6);
  // La cámara, para leer las etiquetas, la puede pedir solo el panel; el micrófono y la ubicación, nadie.
  for (const [quien, ruta, camara] of [[await equipo(tienda), '/panel/vender', 'camera=(self)'], [await equipo(tienda), '/prendas', 'camera=()'], [r, '/prendas', 'camera=()']] as const) {
    const permisos = (await quien.get(ruta)).headers()['permissions-policy'];
    expect(permisos, ruta).toContain(camara); expect(permisos).toContain('microphone=()'); expect(permisos).toContain('geolocation=()');
  }
  // Un programa metido a la fuerza en la página no corre.
  const page = await browser.newPage();
  await page.goto(tienda.url);
  const corrio = await page.evaluate(() => new Promise<string>((si) => {
    addEventListener('securitypolicyviolation', (e) => si(`frenado por ${e.effectiveDirective}`), { once: true });
    const s = document.createElement('script'); s.textContent = 'document.title = "entró"'; document.head.append(s);
    setTimeout(() => si('corrió'), 1000);
  }).catch(String));
  await page.close();
  expect(corrio).toMatch(/^frenado por script-src/);
});

test('un formulario de otro sitio no puede actuar por la clienta', async ({ tienda }) => {
  tienda.tolera = /origin does not match/; // El intento queda anotado.
  const prenda = await prendaNueva(tienda, 'Blusa ajena');
  for (const extra of [{ Origin: 'https://malo.test' }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }] as Record<string, string>[]) {
    const r = await suelto(tienda, extra);
    for (const ruta of ['/bolsa', `/prendas/${prenda.slug}`, '/compra', '/cita', '/panel/citas/nueva', '/cuenta/entrar', '/cuenta', '/arrepentimiento', `/panel/prendas/${prenda.id}`, `/panel/prendas/${prenda.id}/fotos`]) {
      const e = await r.post(ruta, { form: { accion: 'sumar', prenda: prenda.id, talle: 'M' }, maxRedirects: 0 });
      expect([400, 403], `${ruta} con ${JSON.stringify(extra)}`).toContain(e.status()); // 400 lo frena React Router antes de llegar a nuestro control.
      expect(e.headers()['set-cookie'], ruta).toBeUndefined();
    }
  }
});

test('los enlaces de los mails llevan siempre a la tienda, aunque el pedido diga otra dirección', async ({ tienda }) => {
  const [propia, cuerpo] = [new URL(tienda.url).host, new URLSearchParams({ mail: cuentas.clienta.mail }).toString()];
  for (const ajena of ['malo.test', `malo.test:${new URL(tienda.url).port}`, `${propia}.malo.test`, 'localhost.malo.test', 'localhost:1']) expect(await aMano(tienda, ajena, '/cuenta/olvide', cuerpo), ajena).toBe(421);
  expect(await aMano(tienda, propia, '//malo.test/cuenta/olvide', cuerpo)).toBeGreaterThanOrEqual(400);
  expect(await aMano(tienda, propia, '/cuenta/olvide', cuerpo)).toBe(200);
  const r = await suelto(tienda);
  await expect.poll(async () => [...(await (await r.get('/prueba/correo.data')).text()).matchAll(/https?:[^"\\]+\/cuenta\/[a-z]+/g)].map((x) => x[0])).toEqual([`${tienda.url}/cuenta/clave`]);
});

test('al panel entra solo el equipo, tampoco por el costado', async ({ tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa intocable');
  const nadie = await suelto(tienda, { Origin: tienda.url });
  const clienta = await sesion(tienda, 'clienta');
  for (const ruta of [...PANEL, `/panel/prendas/${prenda.id}`]) {
    const a = await nadie.get(ruta, { maxRedirects: 0 });
    expect(a.status(), ruta).toBe(302);
    expect(a.headers().location).toContain('/cuenta/entrar?volver=');
    expect((await clienta.get(ruta, { maxRedirects: 0 })).status(), ruta).toBe(403);
    // Los datos sueltos, que la página pide sola, tienen el mismo control.
    for (const r of [nadie, clienta]) { const datos = ruta.replace(/(?=\?|$)/, '.data'); expect(await (await r.get(datos, { maxRedirects: 0 })).text(), datos).not.toMatch(/intocable|@froda\.test/); }
  }
  for (const accion of ['guardar', 'publicar', 'retirar', 'borrar']) for (const r of [nadie, clienta]) expect([302, 403]).toContain((await r.post(`/panel/prendas/${prenda.id}`, { form: { accion, nombre: 'Robada' }, maxRedirects: 0 })).status());
  const talle = prenda.id;
  for (const [ruta, cuerpo] of [['/panel/vender', { intento: talle, lineas: [{ talle, precio: '1' }], pagos: [] }], [`/panel/pedidos/${prenda.id}/cambio`, { intento: talle, devueltas: [], nuevas: [] }], ['/panel/medios', []]] as const)
    for (const r of [nadie, clienta]) expect([302, 403], ruta).toContain((await r.post(ruta, { data: cuerpo, maxRedirects: 0 })).status());
  for (const [ruta, form] of [['/panel/finanzas', { accion: 'gasto', detalle: 'Robado', monto: '1' }], ['/panel/caja', { tipo: 'retiro', monto: '1' }], ['/panel/caja', { accion: 'cerrar', hay: '0' }], ['/panel/viajes', { accion: 'guardar', nombre: 'Robado' }], ['/panel/precios', { id: prenda.id, precio: '1' }], [`/panel/prendas/${prenda.id}`, { accion: 'unir', con: prenda.id }], ['/panel/equipo', { mail: cuentas.clienta.mail, nombre: 'Robada', rol: 'administradora' }], ['/panel/clientas/nueva', { nombre: 'Robada' }], ['/panel/clientas/00000000-0000-4000-8000-000000000000/cuenta', { accion: 'cobrar', monto: '1' }], [`/panel/pedidos/${prenda.id}`, { accion: 'cancelar' }]] as [string, Record<string, string>][])
    for (const r of [nadie, clienta]) expect([302, 403], ruta).toContain((await r.post(ruta, { form, maxRedirects: 0 })).status());
  for (const que of ['stock', 'ventas', 'prendas', 'clientas', 'cobros', 'gastos', 'caja']) for (const r of [nadie, clienta]) expect([302, 403], que).toContain((await r.get(`/panel/planillas/${que}`, { maxRedirects: 0 })).status());
  for (const r of [nadie, clienta]) expect([302, 403]).toContain((await r.post(`/panel/prendas/${prenda.id}/fotos`, { multipart: { clave: 'x' }, maxRedirects: 0 })).status());
  expect(await (await nadie.get(`/prendas/${prenda.slug}`)).text()).toContain('Blusa intocable');
});

test('lo que escribe una clienta se ve como texto, también en el panel', async ({ page, tienda, context }) => {
  const malo = '<img src=x onerror="document.title=1">';
  const prenda = await prendaNueva(tienda, 'Blusa con código');
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  await completar(page, { ...otra(), nombre: malo });
  await page.getByText('Retiro en el showroom').click();
  await page.locator('.compra-pasos').getByText('Transferencia').click();
  await confirmar(page);
  await enElPedido(page);
  await context.addCookies((await (await equipo(tienda)).storageState()).cookies);
  await ir(page, '/panel/pedidos');
  await expect(page.getByText('onerror=').first()).toBeVisible();
  await expect(page.locator('main img[src="x"]')).toHaveCount(0);
  await page.locator('.panel-lista a').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Venta');
  await expect(page.locator('main img[src="x"]')).toHaveCount(0);
  await expect(page).toHaveTitle(/Venta/);
  for (const ruta of [`/panel/pedidos?buscar=${encodeURIComponent('"><script>document.title=1</script>')}`, `/prendas?tipo=${encodeURIComponent('"><img src=x onerror=document.title=1>')}`]) {
    await ir(page, ruta);
    await expect(page).toHaveTitle(/FRODA/);
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
  }
});

test('las citas: nadie toma la agenda entera, y el enlace de una no se adivina ni cuenta de más', async ({ page, tienda, context }) => {
  const r = await suelto(tienda, { Origin: tienda.url });
  const libres = [...new Set([...(await (await r.get('/cita.data')).text()).matchAll(/"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00)"/g)].map((m) => m[1]!))];
  expect(libres.length).toBeGreaterThan(40);
  const datos = (n: number, extra: Record<string, string> = {}) => ({ intento: randomUUID(), inicio: libres[n]!, nombre: 'Carla Prueba', telefono: `38155600${String(10 + n)}`, mensaje: 'Un mensaje privado.', ...extra });
  const pedir = async (n: number, extra: Record<string, string> = {}) => r.post('/cita', { form: datos(n, extra), maxRedirects: 0 });
  // Desde una conexión entran diez por día, aunque cambie de teléfono cada vez.
  const estados: number[] = [];
  let primera = '';
  for (let n = 0; n < 11; n++) { const e = await pedir(n); estados.push(e.status()); primera ||= e.headers().location!; }
  expect(estados).toEqual([...Array.from({ length: 10 }, () => 302), 409]);
  const deOtra = (n: number) => aMano(tienda, new URL(tienda.url).host, '/cita', new URLSearchParams(datos(n)).toString(), '127.0.0.2');
  expect(await deOtra(12)).toBe(302);
  // Y si insiste, se frena antes de llegar a la agenda.
  let ultima = 0;
  for (let i = 0; i < 25 && ultima !== 429; i++) ultima = (await pedir(13)).status();
  expect(ultima).toBe(429);

  // Quien tiene el enlace ve cuándo es, y nada más: ni el teléfono ni lo que escribió.
  expect(primera.split('/').at(-1)!.length, 'largo del código').toBeGreaterThanOrEqual(20);
  for (const ruta of [primera, `${primera}.data`]) {
    const e = await r.get(ruta);
    expect(e.headers()['cache-control'], ruta).toBe('private, no-store');
    expect(await e.text(), ruta).not.toMatch(/3815560|mensaje privado/);
  }
  for (const ruta of ['/cita/AAAAAAAAAAAAAAAAAAAAAA', '/cita/1', '/cita/%27%20or%201=1', '/cita/AAAAAAAAAAAAAAAAAAAAAA/calendario.ics']) expect((await r.get(ruta)).status(), ruta).toBe(404);

  // Lo que escriba se ve como texto, en su página y en el panel.
  const malo = '<img src=x onerror="document.title=1">';
  await aMano(tienda, new URL(tienda.url).host, '/cita', new URLSearchParams(datos(20, { nombre: malo, mensaje: malo })).toString(), '127.0.0.3');
  await context.addCookies((await (await equipo(tienda)).storageState()).cookies);
  await ir(page, '/panel/citas');
  await page.getByRole('link', { name: 'onerror' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('onerror=');
  await expect(page.locator('main img[src="x"]')).toHaveCount(0);
  await expect(page).toHaveTitle(/^Cita de/);
});

test('después de entrar no se puede terminar en otro sitio', async ({ tienda }) => {
  for (const volver of ['https://malo.test', '//malo.test', '/\\malo.test', 'javascript:alert(1)', '/%0d%0aSet-Cookie:x=1']) {
    const r = await suelto(tienda, { Origin: tienda.url });
    const e = await r.post(`/cuenta/entrar?volver=${encodeURIComponent(volver)}`, { form: { ...cuentas.clienta, volver }, maxRedirects: 0 });
    expect(e.status()).toBe(302);
    expect(new URL(e.headers().location!, tienda.url).origin, volver).toBe(tienda.url);
    expect(e.headers()['set-cookie']).not.toContain('x=1');
  }
});

test('la carga de fotos revisa el contenido, no el nombre', async ({ tienda }) => {
  const prenda = await prendaNueva(tienda, 'Blusa sin trampas');
  const r = await equipo(tienda);
  const subir = (cuerpo: Buffer | string, tipo: string) => r.post(`/panel/prendas/${prenda.id}/fotos`, { multipart: { clave: 'a'.repeat(32), foto: { name: '0.webp', mimeType: tipo, buffer: Buffer.from(cuerpo) }, previa: { name: 'previa.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(cuerpo) } } });
  const antes = readdirSync(join(tienda.carpeta, 'fotos')).length;
  for (const [cuerpo, tipo] of [['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'image/svg+xml'], ['<html><script>alert(1)</script>', 'image/webp'], ['RIFF\0\0\0\0WEBPbasura', 'image/webp'], [Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(500)]), 'image/jpeg']] as [Buffer | string, string][]) {
    const e = await subir(cuerpo, tipo);
    expect(e.status(), String(cuerpo).slice(0, 12)).toBeGreaterThanOrEqual(400);
    expect(e.status()).toBeLessThan(500);
  }
  const enorme = await subir(Buffer.alloc(7 * 1024 * 1024), 'image/webp').then((e) => e.status(), () => 413); // Cortar la conexión también vale.
  expect(enorme).toBe(413);
  expect(readdirSync(join(tienda.carpeta, 'fotos')).length).toBe(antes);
});

test('por la carpeta de fotos no se sale a otras carpetas, y los errores no cuentan nada', async ({ tienda }) => {
  tienda.tolera = /origin does not match|could not be decoded/;
  const r = await suelto(tienda);
  for (const ruta of ['/fotos/../package.json', '/fotos/..%2f..%2fpackage.json', '/fotos/%2e%2e%2f%2e%2e%2f.env', '/fotos/..%5c..%5cpackage.json', '/fotos/base', '/fotos/x.txt', '/fotos/%00', '/assets/../../package.json', '/.env', '/semilla/cuentas.json', '/datos/base', '/pedido/AAAAAAAAAAAAAAAAAAAAAA', '/pedido/1', '/pedido/%27%20or%201=1', '/prendas/%27%3B--', '/panel/pedidos/no-es-un-numero', '/prendas/%E0%A4%A']) {
    const e = await r.get(ruta, { maxRedirects: 0 });
    const texto = await e.text();
    expect(e.status(), ruta).toBeLessThan(500);
    if (!ruta.startsWith('/panel')) expect(e.status(), ruta).toBeGreaterThanOrEqual(400);
    expect(texto, ruta).not.toMatch(/node_modules|\bat .+\.(ts|js|mjs):\d+|select .+ from|"dependencies"|C:\\\\/i);
  }
});

test('las galletas son solo del servidor y el código del pedido no se adivina', async ({ page, tienda, context }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de galletas');
  await sumar(page, prenda.slug);
  await context.addCookies((await (await sesion(tienda, 'clienta')).storageState()).cookies);
  for (const c of await context.cookies()) expect(c, c.name).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
  expect(await page.evaluate(() => [document.cookie, localStorage.length])).toEqual(['', 0]);
  expect((await page.request.get('/compra')).headers()['cache-control'], 'con sesión, la compra trae sus datos').toBe('private, no-store');
  await ir(page, '/compra');
  await completar(page, otra());
  await page.getByText('Retiro en el showroom').click();
  await page.locator('.compra-pasos').getByText('Transferencia').click();
  await confirmar(page);
  await enElPedido(page);
  const codigo = new URL(page.url()).pathname.split('/').at(-1)!;
  expect(codigo.length, 'largo del código').toBeGreaterThanOrEqual(20);
  const e = await (await suelto(tienda)).get(`/pedido/${codigo}`);
  expect(e.headers()['cache-control']).toBe('private, no-store');
  const texto = await e.text();
  expect(texto).toMatch(/<meta name="robots" content="noindex/);
});

test('después de muchos intentos seguidos, la entrada se frena', async ({ tienda }) => {
  const r = await suelto(tienda, { Origin: tienda.url });
  const probar = async (mail: string, clave: string) => { const e = await r.post('/cuenta/entrar', { form: { mail, clave }, maxRedirects: 0 }); return { estado: e.status(), texto: await e.text() }; };
  const nadie = 'no-existe@prueba.test';
  const primera = await probar(nadie, 'otra-clave-larga');
  let ultima = primera;
  for (let i = 0; i < 25 && ultima.estado !== 429; i++) ultima = await probar(nadie, `clave-inventada-${i}`);
  expect(ultima.estado).toBe(429);
  expect(primera.estado).not.toBe(429);
  // Desde otra conexión, esa misma cuenta puede entrar: saber un mail no alcanza para cerrarle la puerta a su dueña.
  const entrar = (desde: string) => aMano(tienda, new URL(tienda.url).host, '/cuenta/entrar', new URLSearchParams({ mail: nadie, clave: 'otra-clave-larga' }).toString(), desde);
  expect([await entrar('127.0.0.1'), await entrar('127.0.0.2')]).toEqual([429, 401]);

  const arrepentirse = async () => (await r.post('/arrepentimiento', { form: { nombre: 'Carla Prueba', mail: 'carla@prueba.test', telefono: '3815550000' } })).status();
  const estados: number[] = [];
  for (let i = 0; i < 11; i++) estados.push(await arrepentirse());
  expect(estados).toEqual([...Array.from({ length: 10 }, () => 200), 429]);
});

test('no arranca como tienda pública con los datos de prueba, ni dos veces sobre los mismos datos', async ({ tienda, page }) => {
  const arrancar = async (extra: Record<string, string>) => {
    const p = spawn(process.execPath, ['servidor/iniciar.mjs'], { env: { ...process.env, ...extra } });
    let dijo = '';
    p.stderr.on('data', (x: Buffer) => { dijo += x.toString(); });
    return { salida: await new Promise((si) => p.on('exit', si)), dijo };
  };
  const publica = await arrancar({ TIENDA_MODO: 'publica', PORT: '0', TIENDA_DATOS: join(tienda.carpeta, 'publica') });
  expect(publica.salida).toBe(1);
  expect(publica.dijo).toContain('La publicada se arma con npm run publicar:armar');
  const repetida = await arrancar({ PORT: new URL(tienda.url).port, TIENDA_DATOS: tienda.carpeta });
  expect(repetida.salida).toBe(1);
  expect(repetida.dijo).toContain('La tienda ya está abierta');
  await ir(page, '/prendas');
  await expect(page.locator('.tarjeta').first()).toBeVisible();
});

test('irse antes de que llegue la respuesta no se anota como una falla del servidor', async ({ tienda }) => {
  const r = await suelto(tienda);
  const { host, port } = new URL(tienda.url);
  const foto = /\/fotos\/[\w-]+-720\.webp/.exec(await (await r.get('/')).text())![0];
  // Cada conexión se corta un poco más tarde que la anterior: antes, durante y después de armar la respuesta.
  await Promise.all(Array.from({ length: 80 }, (_, i) => new Promise<void>((listo) => {
    const s = connect(Number(port), '127.0.0.1', () => { s.write(`GET ${i % 4 ? foto : '/prendas'} HTTP/1.1\r\nHost: ${host}\r\n\r\n`); setTimeout(() => s.destroy(), i / 4); });
    s.on('error', () => {}).on('close', () => listo());
  })));
  await new Promise((s) => setTimeout(s, 400));
  // Lo que anotó el servidor lo revisa `tienda` al terminar cada prueba.
  expect((await r.get('/prendas')).status()).toBe(200);
});

test('en lo que baja el teléfono no hay claves, mails ni consultas a la base', async () => {
  const todo = readdirSync('build/client', { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(js|css|html|json|webmanifest|map)$/.test(f.name)).map((f) => ({ f: f.name, t: readFileSync(join(f.parentPath, f.name), 'utf8') }));
  expect(todo.length).toBeGreaterThan(10);
  expect(todo.filter((x) => x.f.endsWith('.map'))).toEqual([]);
  for (const { f, t } of todo) for (const x of [cuentas.equipo.mail, cuentas.equipo.clave, cuentas.clienta.mail, cuentas.clienta.clave, 'TIENDA_DATOS', 'crear_pedido', 'pglite', 'tienda_servidor']) expect(t.includes(x), `${x} en ${f}`).toBe(false);
});
