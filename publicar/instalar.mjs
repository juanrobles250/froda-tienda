// Uso: npm run publicar:instalar -- base [organización]   el proyecto de Supabase: la base, el usuario del sitio y el depósito de fotos
//      npm run publicar:instalar -- sitio <nombre>        el proyecto de Vercel: la dirección, el depósito de copias y las claves
// Se corre una vez, con las dos cuentas ya abiertas en esta computadora (ver LEEME.md).
// Las claves las inventa este programa: quedan en `.env.publicada`, que no sale de esta computadora, y van de ahí a cada servicio sin mostrarse.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { runnerImport } from 'vite';
import { PROGRAMAS } from './programas.ts';

const DATOS = process.env.PUBLICADA ?? '.env.publicada';
const guardado = existsSync(DATOS) ? parseEnv(readFileSync(DATOS, 'utf8')) : {};
const anotar = (nuevo) => {
  Object.assign(guardado, nuevo);
  writeFileSync(DATOS, `# Con esto se entra a la tienda publicada. No va a GitHub, ni a OneDrive, ni a un chat.\n${Object.entries(guardado).map(([k, v]) => `${k}="${v}"\n`).join('')}`, { mode: 0o600 });
};
const sinClaves = (t) => Object.entries(guardado).filter(([k, v]) => /CLAVE|LLAVE|SECRET|BASE|DUENA/.test(k) && v.length > 7).reduce((x, [, v]) => x.replaceAll(v, '(oculta)'), t)
  .replace(/\b(sb_secret_|eyJ|vercel_blob_)[\w.-]+/g, '(oculta)').replace(/:\/\/([^:@\s/]+):[^@\s]+@/g, '://$1:(oculta)@');

const correr = (programa, args, entrada = '') => new Promise((si, no) => {
  // `npx` guarda en un archivo cada orden que corre, entera: con esto no, porque una lleva la contraseña de la base.
  const p = spawn(process.execPath, [join(process.env.npm_execpath, '../npx-cli.js'), '--yes', PROGRAMAS[programa], ...args], { env: { ...process.env, npm_config_logs_max: '0', VERCEL_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1' } });
  let sale = '', dice = '';
  p.stdout.on('data', (x) => { sale += x; }); p.stderr.on('data', (x) => { dice += x; });
  p.on('error', no);
  p.on('close', (c) => (c === 0 ? si(sale) : no(new Error(`No se pudo: ${programa} ${args.slice(0, 2).join(' ')}.\n${sinClaves(`${sale}\n${dice}`.trim()).slice(-1500)}`))));
  p.stdin.end(entrada);
});

const [que, cual] = process.argv.slice(2);
/** `vercel link` le agrega renglones, aunque ya estén, y publicar pide que no haya nada sin guardar. */
const ignora = readFileSync('.gitignore');
try {
  if (!process.env.npm_execpath) throw new Error('Se corre con npm run publicar:instalar.');
  const m = (await runnerImport('./publicar/instalar.ts', { configFile: false })).module;
  const manos = {
    guardado, anotar, correr, esperar, decir: (t) => console.log(t), carpetaDeCopias: 'datos-copias', fotosDe: (p) => `https://${p}.supabase.co`,
    direcciones: (p) => [0, 1, 2, 3].map((n) => `postgresql://postgres.${p}@aws-${n}-sa-east-1.pooler.supabase.com:5432/postgres`),
  };
  if (que === 'base') await m.instalarBase(manos, cual);
  else if (que === 'sitio') await m.instalarSitio(manos, cual);
  else throw new Error('Falta decir qué: base o sitio.');
} catch (e) { console.error(sinClaves(e.message)); process.exitCode = 1; } finally { if (!ignora.equals(readFileSync('.gitignore'))) writeFileSync('.gitignore', ignora); }
