// Uso: npm run prueba:postgres [-- <archivos>]
// Las mismas pruebas de módulo, pero sobre un PostgreSQL como el de internet: otra versión, con una dueña que no es superusuaria y el sitio conectado con un usuario que solo puede tomar los permisos de la tienda.
import { spawn } from 'node:child_process';
import { runnerImport } from 'vite';
const { levantar } = (await runnerImport('./pruebas/modulo/postgres.ts', { configFile: false })).module;
const servidor = await levantar();
let salida = 1;
try {
  salida = await new Promise((listo) => spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--project', 'modulo', ...process.argv.slice(2)],
    { stdio: 'inherit', env: { ...process.env, BASE_DE_PRUEBA: `postgres://${servidor.host}:${servidor.port}` } }).on('exit', listo));
} finally { await servidor.apagar(); }
process.exitCode = salida ?? 1;
