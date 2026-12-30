// E9 · crear los proyectos en Supabase y en Vercel, con los dos programas oficiales imitados y una base de verdad.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { controlarBase } from '../../publicar/controlar.ts';
import { instalarBase, instalarSitio, type Dato, type Manos } from '../../publicar/instalar.ts';
import { depositoDeFotos, LLAVE_DE_FOTOS, type Deposito } from '../deposito-de-prueba.ts';
import { crearVacia, levantar } from './postgres.ts';

const REF = 'abcdefghijklmnopqrst';
let servidor: Awaited<ReturnType<typeof levantar>>, fotos: Deposito, carpeta: string;
const borrar: (() => Promise<void>)[] = [];
beforeAll(async () => { servidor = await levantar(); fotos = await depositoDeFotos(); carpeta = mkdtempSync(join(tmpdir(), 'froda-servicios-')); }, 60_000);
afterAll(async () => { for (const b of borrar) await b(); await fotos?.cerrar(); rmSync(carpeta, { recursive: true, force: true }); await servidor?.apagar(); });

/** Una cuenta en cada servicio. Anota lo que se le pidió, y falla donde se le diga. */
async function cuentas({ proyectos = [{ id: 'otrosistemaconclienta', name: 'froda-sistema' }], organizaciones = [{ id: 'org-uno', name: 'FRODA' }], sitios = [] as string[], depositos = [] as string[] } = {}) {
  const { duena, borrar: b } = await crearVacia(servidor); borrar.push(b);
  const pedidos: string[] = [], dijo: string[] = [], entradas: string[] = [], esperas: number[] = [];
  /** `corta`: el servicio hizo lo que se le pidió y se cortó antes de contestar. `direccion`: la que le tocó al sitio. */
  const c = { rompe: null as RegExp | null, corta: null as RegExp | null, tarda: 0, direccion: null as ((sitio: string) => string[]) | null };
  const manos: Manos = {
    guardado: {}, anotar: (n) => { Object.assign(manos.guardado, n); }, decir: (t) => { dijo.push(t); }, carpetaDeCopias: carpeta, fotosDe: () => fotos.url,
    // La primera dirección es la de otro servidor, que no la conoce; la segunda tarda en contestar.
    direcciones: () => ['postgresql://postgres.x@127.0.0.1:1/postgres', ...(c.tarda-- > 0 ? [] : [duena])], esperar: async (ms) => { esperas.push(ms); },
    async correr(programa, args, entrada) {
      const que = `${programa} ${args.join(' ')}`; pedidos.push(que); if (entrada) entradas.push(entrada);
      if (c.rompe?.test(que)) throw new Error('No se pudo');
      const contesta = await hacer(que, args);
      if (c.corta?.test(que)) throw new Error('Se cortó');
      return contesta;
    },
  };
  const hacer = async (que: string, args: string[]): Promise<string> => {
    if (/orgs list/.test(que)) return JSON.stringify(organizaciones);
    if (/projects list/.test(que)) return JSON.stringify({ projects: proyectos });
    if (/projects create/.test(que)) { proyectos.push({ id: REF, name: args[2]! }); return JSON.stringify({ id: REF, name: args[2] }); }
    if (/api-keys/.test(que)) return JSON.stringify({ keys: [{ name: 'anon', api_key: 'eyJ' }, { name: 'default', type: 'secret', api_key: LLAVE_DE_FOTOS }] });
    if (/project list/.test(que)) return JSON.stringify({ projects: sitios.filter((s) => s.includes(args[3]!)).map((name) => ({ name })), pagination: null });
    if (/project create/.test(que)) sitios.push(args[2]!);
    if (/create-store/.test(que)) depositos.push(args[2]!);
    if (/list-stores/.test(que)) return JSON.stringify({ stores: depositos.map((name) => ({ name })) });
    const sitio = /^vercel api \/v9\/projects\/([\w-]+)\/domains$/.exec(que)?.[1];
    if (sitio) return JSON.stringify({ domains: (c.direccion?.(sitio) ?? [`${sitio}.vercel.app`]).map((name) => ({ name, verified: true })), pagination: { count: 1 } });
    return '';
  };
  return { manos, pedidos, dijo, entradas, esperas, falla: c, duena, veces: (r: RegExp) => pedidos.filter((x) => r.test(x)).length };
}

it('E9 · crea los dos proyectos, con las claves inventadas acá, y no las muestra', async () => {
  const c = await cuentas(); c.falla.tarda = 2;
  await instalarBase(c.manos);
  const g = c.manos.guardado as Record<Dato, string>;
  expect(c.pedidos).toContain(`supabase projects create froda-tienda --org-id org-uno --region sa-east-1 --db-password ${g.CLAVE_DUENA} --output-format json`);
  expect(g.CLAVE_DUENA).toMatch(/^[a-f0-9]{48}$/); expect(g.PROYECTO).toBe(REF); expect(c.esperas).toEqual([10_000, 10_000]);
  expect(new URL(g.TIENDA_BASE).username).toBe('tienda_web');
  expect(await controlarBase(g.TIENDA_BASE)).toEqual([]);
  expect([...fotos.cajas].map((x) => JSON.parse(x) as object)).toEqual([{ id: 'fotos', name: 'fotos', public: false, file_size_limit: 5_000_000, allowed_mime_types: ['image/webp', 'image/jpeg'] }]);

  await instalarSitio(c.manos, 'froda-de-prueba');
  expect(c.pedidos.filter((x) => x.startsWith('vercel'))).toEqual(['vercel project list --query froda-de-prueba --json', 'vercel project create froda-de-prueba', 'vercel link --yes --project froda-de-prueba', 'vercel blob list-stores --json',
    'vercel blob create-store froda-de-prueba-copias --access private --region gru1 --environment production --yes', 'vercel api /v9/projects/froda-de-prueba/domains', 'vercel env set --file - --environment production --type secret --force']);
  // Las claves viajan por adentro, no en la orden: así no quedan en la lista de programas ni en el historial.
  expect(c.entradas[0]!.split('\n').map((l) => l.split('=')[0])).toEqual(['TIENDA_BASE', 'TIENDA_FOTOS', 'TIENDA_FOTOS_LLAVE', 'TIENDA_SECRETO', 'CRON_SECRET', 'TIENDA_DIRECCION', '']);
  expect(g.SITIO).toBe('https://froda-de-prueba.vercel.app');
  for (const k of ['CLAVE_DUENA', 'DUENA', 'TIENDA_BASE', 'TIENDA_FOTOS_LLAVE', 'TIENDA_SECRETO', 'CRON_SECRET'] as const) {
    expect(c.dijo.join('\n'), k).not.toContain(g[k]);
    if (k !== 'CLAVE_DUENA') expect(c.pedidos.join('\n'), k).not.toContain(g[k]);
  }

  // Correrlo de nuevo no crea nada otra vez ni cambia ninguna clave.
  const antes = { ...g };
  await instalarBase(c.manos); await instalarSitio(c.manos);
  expect(c.manos.guardado).toEqual(antes);
  expect([c.veces(/ create /), c.veces(/create-store/), c.veces(/api-keys/)]).toEqual([2, 1, 1]);
});

it('E9 · si se corta en el medio, sigue desde ahí', async () => {
  const c = await cuentas();
  for (const en of [/projects create/, /api-keys/, /project create/, /create-store/, /env set/]) {
    c.falla.rompe = en;
    await expect((async () => { await instalarBase(c.manos); await instalarSitio(c.manos, 'froda-cortada'); })(), String(en)).rejects.toThrow('No se pudo');
  }
  const clave = c.manos.guardado.CLAVE_DUENA; c.falla.rompe = null;
  await instalarBase(c.manos); await instalarSitio(c.manos, 'froda-cortada');
  expect(c.manos.guardado).toMatchObject({ CLAVE_DUENA: clave, NOMBRE: 'froda-cortada', SITIO: 'https://froda-cortada.vercel.app' });
  expect(await controlarBase(c.manos.guardado.TIENDA_BASE!)).toEqual([]);
});

it('E9 · si se corta justo después de crear algo, lo reconoce y no lo crea dos veces', async () => {
  const c = await cuentas();
  for (const en of [/projects create/, /project create/, /create-store/]) {
    c.falla.corta = en;
    await expect((async () => { await instalarBase(c.manos); await instalarSitio(c.manos, 'froda-a-medias'); })(), String(en)).rejects.toThrow('Se cortó');
  }
  c.falla.corta = null;
  await instalarBase(c.manos); await instalarSitio(c.manos);
  expect([c.veces(/projects create/), c.veces(/project create/), c.veces(/create-store/)]).toEqual([1, 1, 1]);
  expect(c.manos.guardado).toMatchObject({ PROYECTO: REF, NOMBRE: 'froda-a-medias', COPIAS: 'froda-a-medias-copias', SITIO: 'https://froda-a-medias.vercel.app' });
  expect(await controlarBase(c.manos.guardado.TIENDA_BASE!)).toEqual([]);

  // Con ese nombre hay uno que no abre con la contraseña que se anotó: no es de este programa.
  const ajeno = await cuentas({ proyectos: [{ id: REF, name: 'froda-tienda' }] });
  ajeno.manos.guardado = { CLAVE_DUENA: 'la-de-este-programa' }; ajeno.falla.tarda = 99;
  await expect(instalarBase(ajeno.manos)).rejects.toThrow('La base todavía no contesta');
  expect([ajeno.manos.guardado, ajeno.veces(/ create /)]).toEqual([{ CLAVE_DUENA: 'la-de-este-programa' }, 0]);
});

it('E9 · la contraseña de la base no queda anotada en la computadora ni a la vista, aunque falle', async () => {
  // En lugar de `npx`, uno que anota cómo lo llamaron. `npx` de verdad guarda cada orden en un archivo, si no se le dice que no.
  const [npm, anotado, datos] = [join(carpeta, 'npm'), join(carpeta, 'llamadas.txt'), join(carpeta, 'instalador.env')]; mkdirSync(npm);
  writeFileSync(join(npm, 'npx-cli.js'), `const a = process.argv.slice(2);
    require('node:fs').appendFileSync(${JSON.stringify(anotado)}, JSON.stringify({ a, registros: process.env.npm_config_logs_max }) + '\\n');
    if (a.includes('create')) { console.error('No anda: ' + a.join(' ')); process.exit(1); }
    console.log(a.includes('orgs') ? '[{ "id": "org-uno", "name": "FRODA" }]' : '[]');`);
  // Nunca el de verdad, que puede tener abierta la cuenta de FRODA: se saca todo rastro de él y, por las dudas, va con una llave que no abre nada.
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_/i.test(k))), PUBLICADA: datos, npm_execpath: join(npm, 'npm-cli.js'), SUPABASE_ACCESS_TOKEN: `sbp_${'0'.repeat(40)}` };
  const { codigo, dice } = await new Promise<{ codigo: unknown; dice: string }>((si) => { execFile(process.execPath, ['publicar/instalar.mjs', 'base'], { env }, (e, sale, error) => si({ codigo: e?.code, dice: sale + error })); });
  const clave = /^CLAVE_DUENA="([a-f0-9]{48})"$/m.exec(readFileSync(datos, 'utf8'))![1]!;
  const llamadas = readFileSync(anotado, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { a: string[]; registros: string });
  expect(llamadas.map((l) => [...l.a.slice(0, 4), l.registros])).toEqual([['projects', 'list'], ['orgs', 'list'], ['projects', 'create']].map((x) => ['--yes', 'supabase@3.8.0', ...x, '0']));
  expect(llamadas.at(-1)!.a).toContain(clave);
  expect([codigo, dice.includes('--db-password (oculta)'), dice.includes(clave)]).toEqual([1, true, false]);
}, 30_000);

it('E9 · la dirección es la que dice Vercel: si ese nombre ya es de otra persona, lo avisa', async () => {
  const c = await cuentas(); c.manos.guardado = { TIENDA_BASE: 'x', TIENDA_FOTOS: 'x', TIENDA_FOTOS_LLAVE: 'x' };
  // Recién creado, puede que todavía no tenga ninguna.
  c.falla.direccion = () => [];
  await instalarSitio(c.manos, 'froda-con-dueno');
  expect(c.manos.guardado.SITIO).toBeUndefined();
  expect(c.dijo.at(-1)).toBe('Vercel todavía no dijo cuál es la dirección. Esperá un minuto y corré este paso de nuevo.');
  expect(c.entradas.at(-1)).not.toContain('TIENDA_DIRECCION');
  c.falla.direccion = (n) => ['mi-dominio.test', `${n}-juan.vercel.app`];
  await instalarSitio(c.manos);
  expect(c.manos.guardado.SITIO).toBe('https://froda-con-dueno-juan.vercel.app');
  expect(c.entradas.at(-1)).toContain('TIENDA_DIRECCION=froda-con-dueno-juan.vercel.app\n');
  expect(c.dijo.at(-1)).toContain('«froda-con-dueno.vercel.app» ya es de otra persona. A esta tienda le tocó https://froda-con-dueno-juan.vercel.app');
});

it('E9 · no toca un proyecto que ya estaba, y si no sabe algo lo pregunta', async () => {
  const ya = await cuentas({ proyectos: [{ id: REF, name: 'froda-tienda' }] });
  await expect(instalarBase(ya.manos)).rejects.toThrow('no lo creó este programa: no se toca');
  expect([ya.manos.guardado, ya.veces(/ create /)]).toEqual([{}, 0]);
  const dos = await cuentas({ organizaciones: [{ id: 'org-uno', name: 'FRODA' }, { id: 'org-dos', name: 'Otra' }] });
  await expect(instalarBase(dos.manos)).rejects.toThrow('npm run publicar:instalar -- base org-dos   (Otra)');
  await expect(instalarBase(dos.manos, 'org-tres')).rejects.toThrow('Decí en qué organización');
  expect(dos.veces(/ create /)).toBe(0);
  await instalarBase(dos.manos, 'org-dos');
  expect(dos.pedidos.some((x) => x.includes('create froda-tienda --org-id org-dos'))).toBe(true);
  await expect(instalarBase((await cuentas({ organizaciones: [] })).manos)).rejects.toThrow('todavía no tiene una organización');

  // Con la cuenta de la base todavía sin abrir, el sitio se puede ir creando. Las claves quedan para después, y no se crea dos veces.
  const sinBase = await cuentas();
  await expect(instalarSitio(sinBase.manos, 'froda')).rejects.toThrow('El sitio ya está creado, en https://froda.vercel.app. Le faltan las claves');
  expect([sinBase.veces(/env set/), sinBase.manos.guardado.SITIO]).toEqual([0, 'https://froda.vercel.app']);
  await instalarBase(sinBase.manos); await instalarSitio(sinBase.manos);
  expect([sinBase.veces(/project create/), sinBase.veces(/create-store/), sinBase.veces(/env set/)]).toEqual([1, 1, 1]);
  for (const mal of [undefined, 'Froda Oficial', '-froda', 'fro--da', 'f']) await expect(instalarSitio(dos.manos, mal)).rejects.toThrow('Falta el nombre del sitio');
  const sitio = await cuentas({ sitios: ['froda-ajena-2', 'froda-ajena'] }); sitio.manos.guardado = { TIENDA_BASE: 'x', TIENDA_FOTOS_LLAVE: 'x' };
  await expect(instalarSitio(sitio.manos, 'froda-ajena')).rejects.toThrow('no lo creó este programa: no se toca');
  expect(sitio.veces(/ create /)).toBe(0);
});
