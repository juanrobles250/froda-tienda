// Lo que se sabe de cada visita: quién es, qué tiene en la bolsa y desde qué conexión llega.
import { createContext, createCookie, redirect, type MiddlewareFunction, type RouterContextProvider } from 'react-router';
import { seAbreCerrada } from './dominio/apertura.ts';
import { esId, leerBolsa, quitarDeLaBolsa, type Bolsa } from './dominio/bolsa.ts';
import { redDe } from './dominio/conexion.ts';
import type { Ajustes } from './dominio/entrega.ts';
import type { Persona, Rol } from './aplicacion/puertos.ts';
import type { Panel } from './aplicacion/puertos-panel.ts';
import { servicios, type Servicios } from './infraestructura/servicios.server.ts';

export interface Visita {
  /** `conexion` es una huella de la red desde la que llega. No se guarda la dirección de nadie. */
  servicios: Servicios; bolsa: Bolsa; conexion: string; sitio: string; firmaVista: boolean; sesion: string | null;
  /** El número de la compra que está haciendo. Si se corta internet justo al confirmar, con él se encuentra el pedido. */
  compra: string | null;
  persona(): Promise<Persona | null>;
  /** Qué puede hacer en el panel, si es del equipo. */
  rol(): Promise<Rol | null>;
  /** Los de la tienda. Como lo de arriba, se leen una sola vez por visita. */
  ajustes(): Promise<Ajustes>;
  /** La tienda todavía no abrió al público y esta visita no es del equipo (R42). */
  cerrada(): Promise<boolean>;
}
const contexto = createContext<Visita>();
export const visitaDe = (context: Readonly<RouterContextProvider>): Visita => context.get(contexto);

const segura = process.env.TIENDA_MODO === 'publica';
const comun = { httpOnly: true, sameSite: 'lax', path: '/', secure: segura } as const;
const galletaBolsa = createCookie('bolsa', { ...comun, maxAge: 60 * 60 * 24 * 30 });
const galletaSesion = createCookie('sesion', { ...comun, maxAge: 60 * 60 * 24 * 30 });
const galletaCompra = createCookie('compra', { ...comun, maxAge: 60 * 60 * 24 * 7 });
const escribirBolsa = (b: Bolsa) => galletaBolsa.serialize(b, b.length ? undefined : { maxAge: 0 });
/** Cambia la bolsa también para lo que queda de este pedido: si se mandó sin JavaScript, la página que vuelve ya la muestra como quedó. */
export function guardarBolsa(context: Readonly<RouterContextProvider>, b: Bolsa): Promise<string> {
  visitaDe(context).bolsa = b;
  return escribirBolsa(b);
}
export const guardarCompra = (intento: string) => galletaCompra.serialize(intento);
/** Se cortó internet justo al confirmar y el pedido había entrado: se lo mostramos, en lugar de decirle que la prenda ya no está. */
export async function siYaEntro(context: Readonly<RouterContextProvider>): Promise<void> {
  const { servicios: s, compra } = visitaDe(context);
  const p = compra && (await s.pedidos.delIntento(compra));
  if (p && p.sigue) throw redirect(`/pedido/${p.codigo}?antes`);
  if (p) visitaDe(context).compra = null; // Venció: si la quiere de nuevo, es otra compra.
}
const PEDIDO = /^\/pedido\/([0-9a-f]{32})(?=[/.]|$)/;
/** Al ver el pedido termina esa compra: lo que se llevó sale de la bolsa, y la próxima es otra. Se hace recién acá y no al confirmar, porque esa respuesta puede no llegar. */
async function terminarCompra(v: Visita, codigo: string | undefined): Promise<string[]> {
  const p = codigo && v.compra ? await v.servicios.pedidos.delIntento(v.compra) : null;
  if (!p || p.codigo !== codigo) return [];
  v.bolsa = quitarDeLaBolsa(v.bolsa, p.talles);
  return Promise.all([escribirBolsa(v.bolsa), galletaCompra.serialize('', { maxAge: 0 })]);
}
export const guardarSesion = (s: string | null) => galletaSesion.serialize(s ?? '', s ? undefined : { maxAge: 0 });
export const FIRMA_VISTA = `firma=1; Path=/; SameSite=Lax; HttpOnly${segura ? '; Secure' : ''}`;

const CABECERAS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  ...(segura ? { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains' } : {}),
};

/** Lo de una persona no queda guardado en el aparato: después de salir, "atrás" no lo vuelve a mostrar. La compra, solo si entró: ahí vienen sus datos. */
const PERSONALES = /^\/(cuenta|panel|pedido|cita|prueba)(?=[/.]|$)/;
const COMPRA = /^\/compra(?=[/.]|$)/;
/** La cámara está apagada en todo el sitio menos en el panel, donde lee las etiquetas al vender. */
const CON_CAMARA = /^\/panel(?=[/.]|$)/;

/** Un formulario de otro sitio no puede actuar en nombre de la clienta. */
function vieneDeAfuera(request: Request): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return false;
  const origen = request.headers.get('Origin');
  if (origen) return !URL.canParse(origen) || new URL(origen).host !== new URL(request.url).host;
  return !['same-origin', 'none'].includes(request.headers.get('Sec-Fetch-Site') ?? '');
}

export const conVisita: MiddlewareFunction<Response> = async ({ request, context }, seguir) => {
  if (vieneDeAfuera(request)) return new Response('Pedido no permitido.', { status: 403, headers: CABECERAS });
  const s = await servicios();
  const galletas = request.headers.get('Cookie');
  const sesion = ((await galletaSesion.parse(galletas)) as unknown as string) || null;
  const compra: unknown = await galletaCompra.parse(galletas);
  let persona: Promise<Persona | null> | undefined, rol: Promise<Rol | null> | undefined, ajustes: Promise<Ajustes> | undefined;
  const visita: Visita = {
    servicios: s, bolsa: leerBolsa(await galletaBolsa.parse(galletas)), conexion: s.huella(redDe(request.headers.get('x-conexion'))), sesion: typeof sesion === 'string' ? sesion : null, compra: esId(compra) ? compra : null,
    sitio: new URL(request.url).origin, firmaVista: /(?:^|;\s*)firma=1/.test(galletas ?? ''),
    persona: () => (persona ??= typeof sesion === 'string' ? s.identidad.quien(sesion) : Promise.resolve(null)),
    rol: () => (rol ??= visita.persona().then((p) => p && s.cuenta(p.id).rol())),
    ajustes: () => (ajustes ??= s.tienda.ajustes()),
    cerrada: async () => !(await visita.ajustes()).abierta && !(await visita.rol()),
  };
  context.set(contexto, visita);
  const { pathname } = new URL(request.url);
  const terminada = await terminarCompra(visita, PEDIDO.exec(pathname)?.[1]);
  const respuesta = seAbreCerrada(pathname) || !(await visita.cerrada()) ? await seguir() : redirect('/pronto');
  if (respuesta.status < 400) for (const c of terminada) respuesta.headers.append('Set-Cookie', c);
  for (const [k, v] of Object.entries(CABECERAS)) if (!respuesta.headers.has(k)) respuesta.headers.set(k, v);
  if (CON_CAMARA.test(pathname)) respuesta.headers.set('Permissions-Policy', CABECERAS['Permissions-Policy']!.replace('camera=()', 'camera=(self)'));
  // Con sesión o bolsa la página es de esa persona: que no la guarde nadie en el medio.
  const personal = PERSONALES.test(pathname) || (COMPRA.test(pathname) && !!(await persona));
  if (!respuesta.headers.has('Cache-Control')) respuesta.headers.set('Cache-Control', personal ? 'private, no-store' : 'private, no-cache');
  return respuesta;
};

/** Solo rutas de este sitio: "volver" no puede llevar a otro lado. */
export const rutaPropia = (r: string | null, otra: string): string => (r && /^\/(?![/\\])[^\s\\]*$/.test(r) ? r : otra);

export async function exigirPersona(context: Readonly<RouterContextProvider>, volver: string): Promise<Persona> {
  const p = await visitaDe(context).persona();
  if (!p) throw redirect(`/cuenta/entrar?volver=${encodeURIComponent(volver)}`);
  return p;
}
/** El panel de esta persona y qué puede hacer. Aunque alguien llegue hasta acá, la base vuelve a controlar el permiso en cada operación. */
export async function quienEntra(context: Readonly<RouterContextProvider>, volver = '/panel'): Promise<{ panel: Panel; rol: Rol }> {
  const p = await exigirPersona(context, volver);
  const v = visitaDe(context), rol = await v.rol();
  if (!rol) throw new Response('Esta parte es solo para el equipo.', { status: 403 });
  return { panel: v.servicios.panel(p.id), rol };
}
export const exigirPanel = async (context: Readonly<RouterContextProvider>, volver?: string): Promise<Panel> => (await quienEntra(context, volver)).panel;
export async function exigirAdministradora(context: Readonly<RouterContextProvider>, volver: string): Promise<Panel> {
  const { panel, rol } = await quienEntra(context, volver);
  if (rol !== 'administradora') throw new Response(SOLO_ADMINISTRAN, { status: 403 });
  return panel;
}
export const SOLO_ADMINISTRAN = 'Esta parte es solo para quienes administran.';
