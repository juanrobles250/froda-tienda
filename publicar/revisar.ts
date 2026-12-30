// Mira la tienda publicada desde afuera, como la ve cualquiera, y su base. No cambia nada: se corre después de cada publicación (ver LEEME.md).
import { copiaAtrasada } from '../app/dominio/copia.ts';
import { faltaAplicar, type Conexion, type Paso } from '../app/infraestructura/base.server.ts';
import { APARTADO } from './restaurar.ts';

export interface Lugar { sitio: string; /** El proyecto de Supabase y su llave: para ver que las tablas no se lean por ahí. */ fotos: string; llave: string }

/** Cada página trae una clave nueva para sus programas: con eso y el nombre alcanza para no confundirla con el sitio de otra persona. */
export async function esLaTienda(sitio: string): Promise<boolean> {
  const r = await fetch(`${sitio}/cuenta/entrar`, { redirect: 'manual', signal: AbortSignal.timeout(30_000) }).catch(() => null);
  return r?.status === 200 && /default-src 'none'.*'nonce-/.test(r.headers.get('content-security-policy') ?? '') && (await r.text()).includes('FRODA');
}

export async function revisar(conexion: Conexion, { sitio, fotos, llave }: Lugar): Promise<{ bien: string[]; mal: string[] }> {
  const bien: string[] = [], mal: string[] = [];
  const ver = (cierto: boolean, si: string, no: string) => { if (cierto) bien.push(si); else mal.push(no); };
  const pedir = (ruta: string, mas: RequestInit = {}) => fetch(`${sitio}${ruta}`, { redirect: 'manual', signal: AbortSignal.timeout(30_000), ...mas });
  const [a] = await conexion.consultar<{ abierta: boolean; ultima_copia: string | null; fallas: number }>(`select abierta, ultima_copia::text, (select coalesce(sum(veces), 0)::integer from tienda.fallas where dia >= tienda.hoy() - 1) as fallas from tienda.ajustes`) as [{ abierta: boolean; ultima_copia: string | null; fallas: number }];
  const [p] = await conexion.consultar<{ slug: string; nombre: string; foto: string | null }>(`select g.slug, g.nombre, (select f.clave || '-' || f.anchos[1] || '.' || f.formato from tienda.fotos f where f.prenda_id = g.id order by f.orden limit 1) as foto
    from tienda.prendas g where g.estado = 'publicada' order by 3 nulls last limit 1`);

  const hechos = await conexion.consultar<Paso>('select nombre, huella from interno.migraciones');
  const leFalta = () => { try { const l = faltaAplicar(hechos); return l.length ? `A la base le falta: ${l.join(', ')}.` : ''; } catch (e) { return (e as Error).message; } };
  ver(!leFalta(), 'La base tiene todos los cambios.', leFalta());

  // Quién la ve.
  const rutas = ['/', '/prendas', '/compra', ...(p ? [`/prendas/${p.slug}`] : [])];
  const vistas = await Promise.all(rutas.map(async (r) => { const e = await pedir(r); return { r, estado: e.status, a: e.headers.get('location'), muestra: !!p && (await e.text()).includes(p.nombre) }; }));
  if (a.abierta) ver(vistas.every((v) => v.estado === 200 || (v.r === '/compra' && v.estado === 302)), 'Abierta al público: las páginas contestan.', `Está abierta, pero no contesta bien: ${vistas.filter((v) => v.estado !== 200).map((v) => `${v.r} (${v.estado})`).join(', ')}.`);
  else ver(vistas.every((v) => v.estado === 302 && v.a === '/pronto' && !v.muestra), 'Cerrada al público: de afuera se ve solo la tapa.', `Está cerrada, pero se ve algo más que la tapa: ${vistas.filter((v) => v.a !== '/pronto' || v.muestra).map((v) => v.r).join(', ')}.`);
  const panel = await pedir('/panel');
  ver(panel.status === 302 && /^\/cuenta\/entrar/.test(panel.headers.get('location') ?? ''), 'Al panel se entra con contraseña.', `El panel contestó ${panel.status} a quien no entró.`);
  const tarea = await pedir('/tareas/del-dia', { headers: { Authorization: 'Bearer cualquiera' } });
  ver(tarea.status === 404, 'La tarea de todas las noches la corre solo Vercel.', `La tarea de todas las noches le contestó ${tarea.status} a cualquiera.`);
  const tabla = await fetch(`${fotos}/rest/v1/prendas?limit=1`, { headers: { apikey: llave, 'Accept-Profile': 'tienda' }, signal: AbortSignal.timeout(30_000) });
  ver(!tabla.ok, 'Las tablas no se leen desde afuera.', 'Las tablas de la tienda se pueden leer por la dirección de Supabase: hay que apagar su Data API.');

  // Cómo llega.
  const pagina = await pedir('/cuenta/entrar'), html = await pagina.text(), c = pagina.headers;
  const cabeceras = { 'strict-transport-security': /max-age=\d{8}/, 'content-security-policy': /default-src 'none'.*nonce-/, 'x-content-type-options': /nosniff/, 'x-frame-options': /DENY/, 'referrer-policy': /same-origin/, 'cache-control': /^(private|no-store)/ };
  const sinEso = Object.entries(cabeceras).filter(([k, r]) => !r.test(c.get(k) ?? '')).map(([k]) => k);
  ver(pagina.status === 200 && !sinEso.length, 'Las páginas llevan sus cabeceras de seguridad.', `La página de entrada contestó ${pagina.status}${sinEso.length ? `, sin ${sinEso.join(', ')}` : ''}.`);
  const programa = /\/assets\/[\w./-]+\.js/.exec(html)?.[0], hoy = programa ? await pedir(programa) : null, viejo = await pedir('/assets/de-otra-version.js');
  ver(!!hoy?.ok && /immutable/.test(hoy.headers.get('cache-control') ?? '') && viejo.status === 404 && !/max-age=[1-9]/.test(viejo.headers.get('cache-control') ?? ''), 'Los programas de la página bajan y quedan guardados.', 'Los programas de la página no bajan como tienen que bajar.');
  if (p?.foto) { const f = await pedir(`/fotos/${p.foto}`); ver(f.ok && /^image\//.test(f.headers.get('content-type') ?? ''), 'Las fotos se ven.', `Una foto contestó ${f.status}.`); } else bien.push('Todavía no hay ninguna prenda publicada con foto.');
  const lugar = c.get('x-vercel-id');
  if (lugar) ver(lugar.split('::').at(-2) === 'gru1', 'Corre en São Paulo.', `No corre en São Paulo: contestó ${lugar.split('::').at(-2)}.`);
  const tardo: number[] = [];
  for (let i = 0; i < 5; i++) { const t = performance.now(); await (await pedir('/cuenta/entrar')).text(); tardo.push(performance.now() - t); }
  const ms = Math.round(tardo.sort((x, y) => x - y)[2]!);
  ver(ms <= 800, `Una página llega en ${ms} ms.`, `Una página tarda ${ms} ms en llegar: tendría que ser menos de 800.`);

  // Cómo viene andando.
  if (!a.ultima_copia) mal.push('Todavía no hay ninguna copia de seguridad.');
  else ver(!copiaAtrasada(a.ultima_copia, a.ultima_copia, Date.now()), 'La copia de seguridad está al día.', 'Hace más de tres días que no se guarda una copia de seguridad.');
  ver(!(await conexion.consultar(APARTADO)).length, 'No quedó nada apartado de una recuperación.', 'Quedó apartado lo que había antes de recuperar una copia, con datos de clientas. Si ya no hace falta: npm run publicar:base -- apartado --borrar');
  ver(!a.fallas, 'No falló nada desde ayer.', `Desde ayer quedaron anotadas ${a.fallas} fallas. Se leen con: npm run publicar:base -- fallas`);
  return { bien, mal };
}
