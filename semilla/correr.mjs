// Uso: npm run sembrar [-- --de-cero] [-- --con-datos] [-- --fotos <carpeta>]
// Con `--con-datos` se llena de prendas con precio, clientas, ventas, cuentas y citas inventadas.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { runnerImport } from 'vite';
const args = process.argv.slice(2);
const carpeta = process.env.TIENDA_DATOS ?? 'datos';
const conDatos = args.includes('--con-datos');
const traer = async (m) => (await runnerImport(`./semilla/${m}.ts`, { configFile: false })).module;
const t = performance.now();
try {
  // Primero las fotos: si la carpeta que se pidió no está, se corta sin haber borrado nada.
  const fotos = await (await traer('carpeta-de-fotos')).carpetaDeFotos(args.includes('--fotos') ? args[args.indexOf('--fotos') + 1] : undefined, conDatos);
  if (args.includes('--de-cero')) for (const c of ['base', 'fotos']) rmSync(join(carpeta, c), { recursive: true, force: true });
  await (await traer('sembrar')).sembrar(carpeta, fotos, conDatos);
  console.log(`Tienda de prueba lista en ${((performance.now() - t) / 1000).toFixed(0)} s.`);
} catch (e) { console.error(e.message); process.exit(1); }
