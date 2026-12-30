// Cada archivo de pruebas usa su propia tienda: el mismo servidor de verdad, con una copia de los datos.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, request as pedidos, test as base, type APIRequestContext, type BrowserContext, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { archivoDe } from '../../semilla/carpeta-de-fotos.ts';
import type { Escenario } from './casos.ts';

type Semilla = 'normal' | 'dificil' | 'gestion';
export interface Tienda { url: string; carpeta: string; errores: string[]; /** Lo que una prueba provoca a propósito y el servidor tiene que anotar. */ tolera?: RegExp; escenario: Escenario; proceso: ChildProcess; equipo?: Promise<APIRequestContext> }

const puertoLibre = () => new Promise<number>((si) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => si(port)); }); });

async function levantar(semilla: Semilla): Promise<Tienda> {
  const lista = readdirSync('pruebas/.datos').find((c) => c !== 'en-obra')!;
  const carpeta = mkdtempSync(join(tmpdir(), 'froda-prueba-'));
  cpSync(join('pruebas/.datos', lista, semilla), carpeta, { recursive: true });
  const url = `http://localhost:${await puertoLibre()}`;
  const proceso = spawn(process.execPath, ['--import', './pruebas/reloj.mjs', 'servidor/iniciar.mjs'], { env: { ...process.env, PORT: new URL(url).port, TIENDA_DATOS: carpeta } });
  const errores: string[] = [];
  proceso.stderr!.on('data', (x: Buffer) => errores.push(x.toString()));
  for (let i = 0; ; i++) {
    try { await fetch(`${url}/bolsa`); break; } catch { if (i > 150 || proceso.exitCode !== null) throw new Error(`La tienda no arrancó: ${errores.join('')}`); await new Promise((r) => setTimeout(r, 100)); }
  }
  const archivo = join(carpeta, 'escenario.json');
  return { url, carpeta, errores, proceso, escenario: existsSync(archivo) ? JSON.parse(readFileSync(archivo, 'utf8')) as Escenario : { casos: {}, vencidoLibre: '', vencidoOcupado: '', vencidoConPrecio: '', reservada: '' } };
}

/** Una hoja que se cierra sigue diciendo lo mismo mientras se va: si lo guardado le cambia el texto, se vería un salto. */
export function hojasQuietas() {
  document.addEventListener('close', (e) => {
    const h = e.target as HTMLDialogElement, decia = h.textContent;
    const mirar = () => {
      if (h.open || !h.checkVisibility()) return;
      if (h.textContent !== decia) console.error(`La hoja «${h.getAttribute('aria-label') ?? h.id}» cambió mientras se iba: decía «${decia.slice(0, 90)}» y pasó a «${h.textContent.slice(0, 90)}»`);
      else requestAnimationFrame(mirar);
    };
    requestAnimationFrame(mirar);
  }, true);
}

let actual: { archivo: string; semilla: Semilla; tienda: Tienda } | undefined;
async function apagar() {
  if (!actual) return;
  const { proceso, carpeta } = actual.tienda;
  actual = undefined;
  if (proceso.exitCode === null) { proceso.kill(); await new Promise((r) => proceso.once('exit', r)); }
  try { rmSync(carpeta, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* se borra en la próxima corrida */ }
}
process.on('exit', () => actual?.tienda.proceso.kill());

export const test = base.extend<{ semilla: Semilla; tienda: Tienda }, { alTerminar: void }>({
  // Al terminar la tanda se apaga la última tienda y se borran sus datos: cada una ocupa unos 65 MB.
  alTerminar: [async ({}, usar) => { await usar(); await apagar(); }, { scope: 'worker', auto: true }],
  semilla: ['normal', { option: true }],
  tienda: async ({ semilla }, usar, info) => {
    if (actual?.archivo !== info.file || actual.semilla !== semilla) { await apagar(); actual = { archivo: info.file, semilla, tienda: await levantar(semilla) }; }
    const { tienda } = actual;
    await usar(tienda);
    // Lo que falló en el servidor cuenta, aunque la página lo haya disimulado.
    const { tolera } = tienda;
    expect(tienda.errores.splice(0).join('').split('\n').filter((l) => l.trim() && !(tolera && (tolera.test(l) || /^\s+at /.test(l)))), 'errores del servidor').toEqual([]);
  },
  baseURL: async ({ tienda }, usar) => { await usar(tienda.url); },
  // Cualquier error del programa en la página hace fallar la prueba, aunque a la vista no se note.
  // No cuentan los pedidos que se cortan porque la prueba se va a otra página.
  page: async ({ page }, usar) => {
    const fallas: string[] = [];
    page.on('pageerror', (e) => fallas.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|because its hash, its nonce/.test(m.text())) fallas.push(m.text()); });
    await page.addInitScript(hojasQuietas);
    await usar(page);
    expect(fallas).toEqual([]);
  },
});
export { expect };

const cuentas = JSON.parse(readFileSync('semilla/cuentas.json', 'utf8')) as Record<'equipo' | 'clienta', { mail: string; clave: string }>;
export const clienta = cuentas.clienta;

/** Entra por el formulario de verdad, sin pasar por la pantalla. */
export async function sesion(t: Tienda, quien: 'equipo' | 'clienta'): Promise<APIRequestContext> {
  const r = await pedidos.newContext({ baseURL: t.url, extraHTTPHeaders: { Origin: t.url } });
  const e = await r.post('/cuenta/entrar', { form: { mail: cuentas[quien].mail, clave: cuentas[quien].clave }, maxRedirects: 0 });
  expect(e.status()).toBe(302);
  return r;
}
export const equipo = (t: Tienda) => (t.equipo ??= sesion(t, 'equipo'));

let muestra: Promise<{ foto: Buffer; previa: Buffer }> | undefined;
const fotoDePrueba = () => (muestra ??= (async () => { const s = sharp({ create: { width: 600, height: 750, channels: 3, background: '#C2B29A' } }); return { foto: await s.clone().webp().toBuffer(), previa: await s.clone().jpeg().toBuffer() }; })());

/** Carga y publica una prenda por el panel, para que cada prueba tenga la suya. */
export async function prendaNueva(t: Tienda, nombre: string, { talles = ['M'], unidades = 1, precio = '1000', color = 'Rosa', sinFoto = false }: { talles?: string[]; unidades?: number; precio?: string; color?: string; sinFoto?: boolean } = {}): Promise<{ id: string; slug: string; nombre: string }> {
  const r = await equipo(t);
  const id = randomUUID();
  const datos = (extra: Record<string, string>, ids: string[]) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ nombre, tipo: 'Pruebas', color, precio, descripcion: 'Solo para probar.', ...extra })) f.set(k, v);
    talles.forEach((n, i) => { f.append('talle-id', ids[i] ?? ''); f.append('talle-nombre', n); f.append('talle-medidas', ''); f.append('talle-libres', String(unidades)); f.append('talle-vistas', ids[i] ? String(unidades) : '0'); });
    return f;
  };
  expect((await r.post('/panel/prendas/nueva', { multipart: datos({ nueva: id, accion: 'guardar' }, []), maxRedirects: 0 })).status()).toBe(302);
  if (sinFoto) return { id, slug: '', nombre };
  const { foto, previa } = await fotoDePrueba();
  const f = new FormData();
  f.set('clave', randomUUID().replaceAll('-', '')); f.set('foto', new Blob([new Uint8Array(foto)]), '0'); f.set('previa', new Blob([new Uint8Array(previa)]), 'previa');
  expect((await r.post(`/panel/prendas/${id}/fotos`, { multipart: f })).status()).toBe(200);
  const html = await (await r.get(`/panel/prendas/${id}`)).text();
  const version = /name="version" value="([^"]+)"/.exec(html)![1]!;
  const ids = [...html.matchAll(/name="talle-id" value="([^"]+)"/g)].map((m) => m[1]!);
  expect((await r.post(`/panel/prendas/${id}`, { multipart: datos({ version, accion: 'publicar' }, ids), maxRedirects: 0 })).headers().location).not.toContain('falta');
  const slug = /href="\/prendas\/([^"]+)"/.exec(await (await r.get(`/panel/prendas/${id}`)).text())![1]!;
  return { id, slug, nombre };
}

/** Una foto original de la sesión del 17 de diciembre, por número. La carpeta la deja anotada `preparar.ts`. */
export const original = (n: number) => archivoDe(process.env.FOTOS_FRODA!, n);

/** Espera a que la página responda al toque. */
export const lista = (p: Page) => p.waitForFunction(() => { const m = document.querySelector('main'); return !!m && Object.keys(m).some((k) => k.startsWith('__reactProps')); });
export async function ir(p: Page, ruta: string) { await p.goto(ruta); await lista(p); }
/** Espera a que termine lo que se está moviendo: una hoja que todavía sube se mediría en cualquier lado. Cuenta cuadros dibujados y no un tiempo fijo, que no alcanza cuando la computadora está ocupada. */
export const quieta = (p: Page) => p.evaluate(async () => {
  const seMueve = () => document.getAnimations().some((a) => a.playState === 'running' && a.timeline === document.timeline && a.effect?.getComputedTiming().endTime !== Infinity);
  for (let quietos = 0; quietos < 4; quietos = seMueve() ? 0 : quietos + 1) await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50)));
});

export const comoEquipo = async (c: BrowserContext, t: Tienda) => c.addCookies((await (await equipo(t)).storageState()).cookies);

/** Toca un botón de la barra fija con la pantalla corrida hasta el final. Lo que contesta puede estar arriba de todo: tiene que quedar entero a la vista. */
export async function tocarDesdeAbajo(p: Page, nombre: string, contesta: string): Promise<Locator> {
  await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await p.getByRole('button', { name: nombre, exact: true }).click();
  const aviso = p.locator('.aviso').filter({ hasText: contesta });
  await expect(aviso).toBeInViewport({ ratio: 1 });
  await expect.poll(() => aviso.evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 4)); }), 'el encabezado no lo tapa').toBe(true);
  return aviso;
}

/** El equipo anota que la clienta pagó, con el mismo formulario que usa la pantalla. */
export async function cobrar(t: Tienda, id: string) {
  const r = await equipo(t);
  const html = await (await r.get(`/panel/pedidos/${id}`)).text();
  const [intento, medio, monto] = ['intento', 'medio', 'monto'].map((n) => new RegExp(`name="${n}"[^>]* value="([^"]+)"`).exec(html)![1]!);
  expect((await r.post(`/panel/pedidos/${id}`, { form: { accion: 'cobrar', intento: intento!, medio: medio!, monto: monto! } })).ok()).toBe(true);
}
/** La tienda guarda lo que se mandó, pero la respuesta no llega. Pasa una sola vez; devuelve cuántas se perdieron.
    Las cookies que traía tampoco llegan.
    Se corta recién cuando el botón ya dice que está enviando. Si no, la prueba podría tocarlo de nuevo antes de tiempo, y la página no toma ese segundo toque a propósito. */
export async function perderLaRespuesta(p: Page, ruta: string): Promise<() => number> {
  let [van, perdidas] = [0, 0];
  await p.route((u) => u.pathname.replace(/\.data$/, '') === ruta, async (r) => {
    if (r.request().method() !== 'POST' || van) { await r.continue(); return; }
    van += 1;
    const antes = await p.context().cookies();
    await r.fetch({ maxRedirects: 0 });
    await p.context().clearCookies();
    await p.context().addCookies(antes);
    await p.locator('[aria-busy="true"]').first().waitFor({ state: 'attached' });
    perdidas += 1;
    await r.abort('connectionreset');
  });
  return () => perdidas;
}

/** Para cortar solo lo que la página vuelve a pedir: lo que se manda llega, y lo que se lee después no. */
/** Poca señal: ninguna respuesta llega hasta que se llama a lo que devuelve. */
export async function demorar(p: Page): Promise<() => void> {
  let llegan = () => {};
  const espera = new Promise<void>((si) => { llegan = si; });
  await p.route(/\.data(\?|$)/, async (r) => { await espera; await r.continue(); });
  return llegan;
}
/** Cuánto lleva dibujado el filete de espera, de 0 a 1: el de arriba de la página, o el que sale en una hoja o en una barra. */
export const dibujado = (l: Locator) => l.evaluate((e) => { const c = getComputedStyle(e, e.matches('.en-camino') ? null : '::after'); return c.display === 'none' || c.content === 'none' ? 0 : new DOMMatrix(c.transform).a; });

export async function lecturas(p: Page) {
  let van = true;
  await p.route(/\.data(\?|$)/, (r) => (van || r.request().method() !== 'GET' ? r.continue() : r.abort('connectionreset')));
  return { cortar: () => { van = false; }, volver: () => { van = true; } };
}

/** La dirección cambia un instante antes que la pantalla: sin esperar el título, se mediría todavía la compra. */
export async function enElPedido(p: Page) {
  await expect(p).toHaveURL(/\/pedido\//);
  await expect(p.getByRole('heading', { level: 1, name: /^Gracias/ })).toBeVisible();
}

export async function sumar(p: Page, slug: string) {
  await ir(p, `/prendas/${slug}`);
  await p.getByRole('button', { name: 'Sumar a la bolsa' }).filter({ visible: true }).first().click();
  await expect(p.getByRole('dialog', { name: 'Sumada a la bolsa' })).toBeVisible();
}
export const DATOS = { nombre: 'Carla Prueba', mail: 'carla@prueba.test', telefono: '381 555 0000' };
export async function completar(p: Page, d: Partial<typeof DATOS> = {}) {
  const x = { ...DATOS, ...d };
  await p.getByLabel('Nombre y apellido').fill(x.nombre);
  await p.getByRole('textbox', { name: 'Mail' }).fill(x.mail);
  await p.getByLabel('Teléfono').fill(x.telefono);
}
export const confirmar = (p: Page) => p.getByRole('button', { name: 'Confirmar el pedido' }).click();
/** Cada compra con su mail y su teléfono: la tienda pone un tope por persona. */
let quien = 0;
export const otra = () => { quien += 1; return { mail: `clienta${process.pid}-${quien}@prueba.test`, telefono: `38155${String(process.pid % 100).padStart(2, '0')}${String(1000 + quien)}` }; };

export const CLAVE = 'una frase larga de prueba';
/** Abre el último mail que la tienda de prueba le mandó a esa persona y toca su botón. */
export const abrirMail = async (p: Page, mail: string, titulo: string) => {
  await ir(p, '/prueba/correo'); await p.locator('.carta').filter({ hasText: `Para ${mail}` }).filter({ hasText: titulo }).first().getByRole('link').click();
  await expect(p.getByRole('heading', { name: 'Elegí tu contraseña' })).toBeVisible();
};
export const guardarClave = async (p: Page, clave: string) => { await p.getByRole('textbox', { name: 'Contraseña' }).fill(clave); await p.getByRole('button', { name: 'Guardarla y entrar' }).click(); };
/** Como la crea una clienta: deja su mail, abre el enlace que le llega y elige la contraseña. Termina adentro. */
export async function crearCuenta(p: Page, mail: string) {
  await ir(p, '/cuenta/crear');
  await p.getByRole('textbox', { name: 'Mail' }).fill(mail);
  await p.getByRole('button', { name: 'Crear la cuenta' }).click();
  await expect(p.getByRole('heading', { name: 'Revisá tu mail' })).toBeVisible();
  await abrirMail(p, mail, 'Terminá de crear tu cuenta en FRODA');
  await guardarClave(p, CLAVE);
  await expect(p.getByRole('heading', { name: 'Tu cuenta' })).toBeVisible();
}

/** El código impreso en la etiqueta de cada talle. */
export async function codigosDe(t: Tienda, id: string): Promise<string[]> {
  const html = await (await (await equipo(t)).get(`/panel/etiquetas?prenda=${id}`)).text();
  const modelo = /e50-codigo.*?<p>([A-Z]+-\d+)-\d+<\/p>/s.exec(html)![1]!;
  return [...html.matchAll(/role="group" aria-label="Talle /g)].map((_, i) => `${modelo}-${String(i + 1).padStart(2, '0')}`);
}
