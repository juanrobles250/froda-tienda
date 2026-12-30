// Crea lo que hace falta en Supabase y en Vercel para publicar la tienda. Lo corre instalar.mjs (ver LEEME.md).
// Cada paso queda anotado apenas se hace: si algo se corta, se corre de nuevo y sigue desde ahí, sin crear nada dos veces.
import { randomBytes } from 'node:crypto';
import { abrirBaseEnLinea } from '../app/infraestructura/base-en-linea.server.ts';
import { claveDelSitio, preparar } from './base.ts';

export type Dato = 'CLAVE_DUENA' | 'PROYECTO' | 'DUENA' | 'TIENDA_BASE' | 'TIENDA_FOTOS' | 'TIENDA_FOTOS_LLAVE' | 'NOMBRE' | 'COPIAS' | 'TIENDA_SECRETO' | 'CRON_SECRET' | 'SITIO';
export interface Manos {
  /** Lo que ya se hizo, y cómo se anota lo nuevo. */
  guardado: Partial<Record<Dato, string>>; anotar(nuevo: Partial<Record<Dato, string>>): void;
  /** El programa oficial de cada servicio. Devuelve lo que contestó, o avisa con un error. */
  correr(programa: 'supabase' | 'vercel', args: string[], entrada?: string): Promise<string>;
  decir(que: string): void;
  /** Dónde puede estar atendiendo la base de ese proyecto. */
  direcciones(proyecto: string): string[]; fotosDe(proyecto: string): string;
  esperar(ms: number): Promise<unknown>; carpetaDeCopias: string;
}

const PROYECTO = 'froda-tienda', DEPOSITO = 'fotos', REGION = 'sa-east-1';
const lista = (texto: string): Record<string, unknown>[] => { const x = JSON.parse(texto) as unknown; return (Array.isArray(x) ? x : Object.values(x as object).find(Array.isArray) ?? []) as Record<string, unknown>[]; };
const texto = (x: Record<string, unknown> | undefined, ...claves: string[]) => { for (const k of claves) if (typeof x?.[k] === 'string') return x[k]; return ''; };
const inventar = (bytes: number) => randomBytes(bytes).toString('hex');
const cualEs = (proyecto: Record<string, unknown>): string => {
  const id = texto(proyecto, 'ref', 'reference_id', 'id', 'project_ref') || texto(proyecto.project as Record<string, unknown>, 'ref', 'id');
  if (!/^[a-z]{20}$/.test(id)) throw new Error('Supabase no dijo cuál es el proyecto. Probá de nuevo: si ya se creó, este programa lo reconoce.');
  return id;
};

/** En qué servidor atiende la base: Supabase no lo dice al crear el proyecto. El que no es, contesta que no lo conoce. */
async function dondeAtiende({ direcciones, esperar }: Manos, proyecto: string, clave: string): Promise<string> {
  let ultimo = '';
  for (let vez = 0; vez < 20; vez++) {
    if (vez) await esperar(10_000);
    for (const d of direcciones(proyecto)) {
      const u = new URL(d); u.password ||= clave;
      const b = abrirBaseEnLinea(u.toString());
      try { await b.conexion.consultar('select 1'); return u.toString(); } catch (e) { ultimo = (e as Error).message; } finally { await b.cerrar(); }
    }
  }
  throw new Error(`La base todavía no contesta (${ultimo}). Probá de nuevo en unos minutos.`);
}

/** La base, el usuario del sitio y el depósito de las fotos. */
export async function instalarBase(m: Manos, organizacion?: string): Promise<void> {
  const { guardado: g, anotar, correr, decir } = m;
  const pedir = async (...args: string[]) => correr('supabase', [...args, '--output-format', 'json']);
  if (!g.PROYECTO) {
    // Nunca sobre uno que ya estaba: en la misma cuenta puede haber otro sistema, con datos de verdad.
    const ya = lista(await pedir('projects', 'list')).find((p) => p.name === PROYECTO);
    if (ya && !g.CLAVE_DUENA) throw new Error(`Ya hay un proyecto «${PROYECTO}» en esa cuenta y no lo creó este programa: no se toca.`);
    if (ya) {
      // La contraseña se anota antes de crearlo. Si la vez anterior se cortó justo después, es ese solo si abre con ella.
      decir(`El proyecto «${PROYECTO}» ya se había creado. Me fijo que sea el de este programa.`);
      const id = cualEs(ya); anotar({ DUENA: await dondeAtiende(m, id, g.CLAVE_DUENA!), PROYECTO: id });
    } else {
      const todas = lista(await pedir('orgs', 'list'));
      const org = organizacion ? todas.find((o) => o.id === organizacion) : todas.length === 1 ? todas[0] : undefined;
      if (!org) throw new Error(todas.length ? `Decí en qué organización:\n${todas.map((o) => `  npm run publicar:instalar -- base ${texto(o, 'id')}   (${texto(o, 'name')})`).join('\n')}` : 'Esa cuenta todavía no tiene una organización. Se crea en supabase.com, con el plan gratis.');
      if (!g.CLAVE_DUENA) anotar({ CLAVE_DUENA: inventar(24) });
      decir(`Creo el proyecto «${PROYECTO}» en «${texto(org, 'name')}», en São Paulo.`);
      anotar({ PROYECTO: cualEs(JSON.parse(await pedir('projects', 'create', PROYECTO, '--org-id', texto(org, 'id'), '--region', REGION, '--db-password', g.CLAVE_DUENA!)) as Record<string, unknown>) });
    }
  }
  if (!g.DUENA) { decir('Espero a que la base conteste. Suele tardar un par de minutos.'); anotar({ DUENA: await dondeAtiende(m, g.PROYECTO!, g.CLAVE_DUENA!) }); }

  const b = abrirBaseEnLinea(g.DUENA!);
  try {
    decir(await preparar(b.conexion, m.carpetaDeCopias));
    if (!g.TIENDA_BASE) { anotar({ TIENDA_BASE: await claveDelSitio(b.conexion, g.DUENA!) }); decir('El sitio tiene su propio usuario en la base: puede lo que hace la tienda, y nada más.'); }
  } finally { await b.cerrar(); }

  if (!g.TIENDA_FOTOS_LLAVE) {
    const llave = lista(await pedir('projects', 'api-keys', `--remote=${g.PROYECTO}`, '--reveal')).map((k) => texto(k, 'api_key', 'key')).find((k) => /^sb_secret_[\w-]+$/.test(k));
    if (!llave) throw new Error('Supabase no dio la llave del depósito de fotos.');
    anotar({ TIENDA_FOTOS: m.fotosDe(g.PROYECTO!), TIENDA_FOTOS_LLAVE: llave });
  }
  // Privado: nadie lista, baja ni sube nada sin la llave, que está solo en el servidor.
  const r = await fetch(`${g.TIENDA_FOTOS}/storage/v1/bucket`, { method: 'POST', headers: { apikey: g.TIENDA_FOTOS_LLAVE!, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: DEPOSITO, name: DEPOSITO, public: false, file_size_limit: 5_000_000, allowed_mime_types: ['image/webp', 'image/jpeg'] }) });
  if (!r.ok && !/already exists|duplicate/i.test(await r.text())) throw new Error(`No se pudo crear el depósito de las fotos: contestó ${r.status}.`);
  decir('Listo: la base y el depósito de las fotos.');
}

/** La dirección, el depósito de las copias y las claves del sitio. */
export async function instalarSitio({ guardado: g, anotar, correr, decir }: Manos, pedido?: string): Promise<void> {
  const esta = async (n: string) => lista(await correr('vercel', ['project', 'list', '--query', n, '--json'])).some((p) => p.name === n);
  let nombre = g.NOMBRE ?? '';
  if (!nombre || !(await esta(nombre))) {
    nombre = pedido ?? nombre;
    if (!/^[a-z0-9](?:[a-z0-9]|-(?!-)){1,50}$/.test(nombre)) throw new Error('Falta el nombre del sitio, en minúsculas y sin espacios. Es el principio de la dirección: nombre.vercel.app');
    if (nombre !== g.NOMBRE && (await esta(nombre))) throw new Error(`Ya hay un proyecto «${nombre}» en esa cuenta y no lo creó este programa: no se toca.`);
    // Se anota antes de crearlo, recién cuando se vio que no estaba: si se corta justo después, la próxima vez se sabe que es este.
    anotar({ NOMBRE: nombre });
    decir(`Creo el proyecto «${nombre}» en Vercel.`);
    await correr('vercel', ['project', 'create', nombre]);
  }
  await correr('vercel', ['link', '--yes', '--project', nombre]);
  // Las copias de seguridad van a otro servicio que la base, y con llave.
  if (!g.COPIAS) {
    const deposito = `${nombre}-copias`;
    if (!lista(await correr('vercel', ['blob', 'list-stores', '--json'])).some((d) => d.name === deposito)) await correr('vercel', ['blob', 'create-store', deposito, '--access', 'private', '--region', 'gru1', '--environment', 'production', '--yes']);
    anotar({ COPIAS: deposito });
  }
  // La dirección la dice Vercel. Si ese nombre ya lo usa otra persona le agrega algo atrás, y la otra es la de un sitio ajeno.
  const suya = lista(await correr('vercel', ['api', `/v9/projects/${nombre}/domains`])).map((d) => texto(d, 'name')).find((d) => d.endsWith('.vercel.app'));
  if (suya) anotar({ SITIO: `https://${suya}` });
  if (!g.TIENDA_BASE || !g.TIENDA_FOTOS_LLAVE) throw new Error(`El sitio ya está creado${suya ? `, en https://${suya}` : ''}. Le faltan las claves, que salen de la base: npm run publicar:instalar -- base, y después este paso de nuevo.`);
  for (const k of ['TIENDA_SECRETO', 'CRON_SECRET'] as const) if (!g[k]) anotar({ [k]: inventar(32) });
  const claves = { ...Object.fromEntries((['TIENDA_BASE', 'TIENDA_FOTOS', 'TIENDA_FOTOS_LLAVE', 'TIENDA_SECRETO', 'CRON_SECRET'] as const).map((k) => [k, g[k]])), ...(suya ? { TIENDA_DIRECCION: suya } : {}) };
  await correr('vercel', ['env', 'set', '--file', '-', '--environment', 'production', '--type', 'secret', '--force'], Object.entries(claves).map(([k, v]) => `${k}=${v}\n`).join(''));
  decir('Listo: el proyecto, el depósito de las copias y las claves.');
  decir(!suya ? 'Vercel todavía no dijo cuál es la dirección. Esperá un minuto y corré este paso de nuevo.' : suya === `${nombre}.vercel.app` ? `La dirección va a ser https://${suya}` : `«${nombre}.vercel.app» ya es de otra persona. A esta tienda le tocó https://${suya}: si no sirve, hay que elegir otro nombre antes de seguir.`);
}
