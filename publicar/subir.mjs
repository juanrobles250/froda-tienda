// Uso: npm run publicar:subir
// Publica lo que está en `main`, si GitHub ya lo probó y dio todo en verde (ver LEEME.md).
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { runnerImport } from 'vite';
import { PROGRAMAS } from './programas.ts';

const DATOS = process.env.PUBLICADA ?? '.env.publicada';
const correrlo = (programa, args, mas = {}) => new Promise((si, no) => {
  const p = spawn(programa, args, { env: { ...process.env, npm_config_logs_max: '0', VERCEL_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1', ...mas } });
  let sale = '', dice = '';
  p.stdout.on('data', (x) => { sale += x; }); p.stderr.on('data', (x) => { dice += x; });
  p.on('error', no); p.stdin.end();
  p.on('close', (c) => (c === 0 ? si(sale) : no(new Error(`${sale}\n${dice}`.trim().slice(-1500)))));
});
try {
  if (!process.env.npm_execpath) throw new Error('Se corre con npm run publicar:subir.');
  const { subir } = (await runnerImport('./publicar/subir.ts', { configFile: false })).module;
  console.log(await subir({
    guardado: existsSync(DATOS) ? parseEnv(readFileSync(DATOS, 'utf8')) : {}, decir: (t) => console.log(t),
    correr: (programa, args) => (programa === 'vercel' ? correrlo(process.execPath, [join(process.env.npm_execpath, '../npx-cli.js'), '--yes', PROGRAMAS.vercel, ...args]) : correrlo(programa, args)),
    // Con `VERCEL`, armar.mjs mira antes que la base tenga todos los cambios.
    armar: async (claves) => { await correrlo(process.execPath, ['publicar/armar.mjs'], { ...claves, VERCEL: '1' }); },
    async aparte(hacer) {
      const carpeta = mkdtempSync(join(tmpdir(), 'froda-subir-'));
      try { cpSync('.vercel/output', join(carpeta, '.vercel/output'), { recursive: true }); return await hacer(carpeta); } finally { rmSync(carpeta, { recursive: true, force: true }); }
    },
  }));
} catch (e) { console.error(e.message); process.exitCode = 1; }
