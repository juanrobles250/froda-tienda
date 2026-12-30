// Uso: npm run publicar:armar
// Arma en `.vercel/output` lo que se publica: los archivos fijos y una función con todo lo demás. Es lo mismo que correría Vercel si estuviera unido a GitHub.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, runnerImport } from 'vite';

const cortar = (por) => { console.error(por); process.exit(1); };
const SALIDA = '.vercel/output', FUNCION = `${SALIDA}/functions/tienda.func`;
const escribir = (ruta, que) => writeFileSync(join(SALIDA, ruta), JSON.stringify(que, null, 2));

// Para publicar (subir.mjs), primero la base: publicar un programa que le pide algo que todavía no tiene dejaría la tienda caída.
if (process.env.VERCEL) {
  if (!process.env.TIENDA_BASE) cortar('Falta TIENDA_BASE.');
  // Sin saber su dirección la función no arranca: mejor enterarse acá, con la versión anterior todavía andando.
  if (!process.env.VERCEL_PROJECT_PRODUCTION_URL && !process.env.TIENDA_DIRECCION) cortar('Falta la dirección de la tienda. Corré de nuevo: npm run publicar:instalar -- sitio');
  const { controlarBase } = (await runnerImport('./publicar/controlar.ts', { configFile: false })).module;
  const faltan = await controlarBase(process.env.TIENDA_BASE).catch((e) => cortar(`No se pudo leer la base: ${e.message}`));
  if (faltan.length) cortar(`A la base le falta aplicar: ${faltan.join(', ')}. Primero: npm run publicar:base -- preparar`);
}

for (const c of ['build-publica', SALIDA]) rmSync(c, { recursive: true, force: true });
process.env.TIENDA_MODO = 'publica';
process.env.NODE_ENV = 'production';
const r = spawnSync(process.execPath, ['node_modules/@react-router/dev/bin.cjs', 'build'], { stdio: 'inherit', env: process.env });
if (r.status !== 0) cortar('No se pudo construir la tienda.');

// Todo en un solo archivo, sin `node_modules`: arranca más rápido y no lleva nada de más.
await build({
  configFile: false, logLevel: 'warn', define: { 'process.env.NODE_ENV': '"production"' }, ssr: { noExternal: true },
  build: { ssr: 'publicar/funcion.mjs', outDir: FUNCION, emptyOutDir: true, target: 'node22', minify: true, copyPublicDir: false,
    rolldownOptions: { external: ['pg-native', 'cloudflare:sockets'], output: { format: 'esm', entryFileNames: 'index.mjs', codeSplitting: false } } },
});
writeFileSync(`${FUNCION}/package.json`, '{ "type": "module" }');
escribir('functions/tienda.func/.vc-config.json', {
  // La misma versión de Node con la que se prueba.
  runtime: `nodejs${readFileSync('.node-version', 'utf8').split('.')[0]}.x`, handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true,
  // La función corre en São Paulo, al lado de la base: cada página le hace varias preguntas.
  regions: ['gru1'], maxDuration: 60,
});

cpSync('build-publica/client', `${SALIDA}/static`, { recursive: true });
const fijos = readdirSync(`${SALIDA}/static`, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name.replaceAll('.', '\\.'));
const seguro = { 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains' };
escribir('config.json', {
  version: 3,
  routes: [
    { handle: 'filesystem' },
    { src: '/(.*)', dest: '/tienda' },
    // Solo si el archivo está: que falte uno no puede quedar guardado un año en el teléfono de nadie.
    { handle: 'hit' },
    { src: '/assets/(.*)', headers: { ...seguro, 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: `/(${fijos.join('|')})`, headers: { ...seguro, 'Cache-Control': 'public, max-age=3600' }, continue: true },
  ],
  // Una vez por día, entre las 4 y las 5 de la mañana de acá: vence lo que haya quedado, guarda la copia de seguridad y mantiene despierta la base gratuita.
  crons: [{ path: '/tareas/del-dia', schedule: '0 7 * * *' }],
});

// Nada de la tienda de prueba puede salir publicado.
const programa = readFileSync(`${FUNCION}/index.mjs`, 'utf8');
const cuentas = JSON.parse(readFileSync('semilla/cuentas.json', 'utf8'));
const prohibido = [...Object.values(cuentas).flatMap((c) => [c.mail, c.clave]), 'pglite', 'datos-reales'].filter((x) => typeof x === 'string' && programa.includes(x));
if (prohibido.length) cortar(`Lo que se iba a publicar lleva ${prohibido.length} datos de la tienda de prueba.`);
if (readdirSync(`${SALIDA}/static`, { recursive: true }).some((f) => /\.(map|br|gz)$/.test(f))) cortar('Hay archivos de más entre los fijos.');
const kb = (f) => Math.round(statSync(f).size / 1024);
console.log(`Listo para publicar: la función pesa ${kb(`${FUNCION}/index.mjs`)} KB${existsSync(`${FUNCION}/index.mjs.map`) ? ' (con mapa)' : ''}.`);
