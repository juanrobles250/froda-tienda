// Arma la tienda con el programa de Vercel, como la arma en internet con cada cambio en `main`: sus instrucciones salen de vercel.json. No usa ninguna cuenta.
// Corre en GitHub: en Windows ese programa necesita un permiso especial para crear enlaces entre archivos.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { runnerImport } from 'vite';
import { PROGRAMAS } from '../../publicar/programas.ts';

const cortar = (por) => { console.error(por); process.exit(1); };
if (process.platform === 'win32') { console.log('Esto se prueba en GitHub: en Windows, el programa de Vercel no puede armar.'); process.exit(0); }
if (!process.env.npm_execpath) cortar('Se corre con npm run prueba:vercel.');
const ENLACE = '.vercel/project.json', CLAVES = '.vercel/.env.production.local', SALIDA = '.vercel/output';
if (existsSync(ENLACE)) cortar('Esta carpeta ya está unida a un proyecto de Vercel: no se toca.');

const { levantar, crearEn } = (await runnerImport('./pruebas/modulo/postgres.ts', { configFile: false })).module;
const servidor = await levantar(), base = await crearEn(servidor, 2);
let bien = false;
try {
  mkdirSync('.vercel', { recursive: true });
  writeFileSync(ENLACE, JSON.stringify({ projectId: 'prj_ensayo', orgId: 'team_ensayo', projectName: 'ensayo', settings: { framework: null, nodeVersion: `${readFileSync('.node-version', 'utf8').split('.')[0]}.x` } }));
  writeFileSync(CLAVES, `TIENDA_BASE="${base.direccion}"\nTIENDA_DIRECCION="tienda.test"\n`);
  const env = { ...process.env, VERCEL_TELEMETRY_DISABLED: '1' }; delete env.TIENDA_BASE; delete env.TIENDA_DIRECCION;
  bien = spawnSync(process.execPath, [join(process.env.npm_execpath, '../npx-cli.js'), '--yes', PROGRAMAS.vercel, 'build', '--prod', '--yes'], { stdio: 'inherit', env }).status === 0;
} finally { rmSync(ENLACE, { force: true }); rmSync(CLAVES, { force: true }); await base.cerrar(); await servidor.apagar(); }
if (!bien) cortar('El programa de Vercel no pudo armarla.');

// Lo que armó el proyecto tiene que quedar como estaba: por dónde se entra, la función, dónde corre y la tarea de cada noche.
const leer = (f) => JSON.parse(readFileSync(join(SALIDA, f), 'utf8'));
const c = leer('config.json'), f = leer('functions/tienda.func/.vc-config.json');
const mal = [
  !c.routes?.some((r) => r.dest === '/tienda') && 'nada lleva a la función',
  !isDeepStrictEqual(c.crons, [{ path: '/tareas/del-dia', schedule: '0 7 * * *' }]) && 'falta la tarea de cada noche',
  !isDeepStrictEqual(f.regions, ['gru1']) && 'la función no corre en São Paulo',
  !existsSync(join(SALIDA, 'functions/tienda.func/index.mjs')) && 'falta la función',
  !existsSync(join(SALIDA, 'static/assets')) && 'faltan los archivos fijos',
].filter(Boolean);
if (mal.length) { console.error(JSON.stringify(c, null, 2)); cortar(`Vercel no publicaría lo mismo que se armó: ${mal.join('; ')}.`); }
console.log('Vercel la arma igual que acá.');
