// Uso: npm run pasar -- <archivo> [--fotos <carpeta>] [--entregadas-hasta AAAA-MM-DD] [--de-cero]
// Arma en esta computadora una tienda nueva con los datos del panel anterior (el archivo .md que exporta) o de froda-sistema (el .json de sacar.sql), para mirarla antes de publicar.
// Trabaja con el archivo: no se conecta a ningún lado, no lo cambia, y no toca `datos/`.
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runnerImport } from 'vite';
const args = process.argv.slice(2);
const sacar = (cual) => { const i = args.indexOf(cual); return i < 0 ? null : (args.splice(i, 2)[1] ?? ''); };
const [entregadasHasta, fotos] = [sacar('--entregadas-hasta'), sacar('--fotos')];
const [archivo] = args.filter((a) => !a.startsWith('--'));
const carpeta = process.env.TIENDA_DATOS ?? 'datos-pase';
const base = join(carpeta, 'base');
const salir = (por) => { console.error(por); process.exit(1); };
const vaciar = () => { for (const c of [base, join(carpeta, 'fotos')]) rmSync(c, { recursive: true, force: true }); };
if (!archivo || !existsSync(archivo)) salir('Falta el archivo: el que exporta el panel anterior, o el resultado de pase/sacar.sql.');
if (entregadasHasta !== null && !/^\d{4}-\d{2}-\d{2}$/.test(entregadasHasta)) salir('La fecha va así: 2026-12-31.');
if (fotos !== null && !existsSync(fotos)) salir('No encuentro la carpeta de las fotos.');
if (args.includes('--de-cero')) vaciar();
if (existsSync(base)) salir(`Ya hay una tienda en ${carpeta}. Para armarla otra vez: --de-cero`);
const { module } = await runnerImport('./pase/ensayar.ts', { configFile: false });
try { console.log(await module.ensayar(carpeta, archivo, { entregadasHasta, fotos })); } catch (e) { vaciar(); salir(e.message); }
