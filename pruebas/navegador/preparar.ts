// Antes de las pruebas de navegador: compila si hace falta y deja listas tres tiendas de prueba para copiar.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runnerImport } from 'vite';
import { hoy } from '../../app/dominio/plazo.ts';
import { carpetaDeFotos, INVENTADAS } from '../../semilla/carpeta-de-fotos.ts';

const archivos = (c: string): string[] => readdirSync(c, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
const DATOS = 'pruebas/.datos';

export default async function preparar(): Promise<void> {
  const ultimo = (l: string[]) => Math.max(...l.map((f) => statSync(f).mtimeMs));
  const compilado = 'build/server/index.js';
  if (!existsSync(compilado) || ultimo([...archivos('app'), 'vite.config.ts']) > statSync(compilado).mtimeMs) execSync('npm run -s build', { stdio: 'ignore' });

  // Quedan de corridas anteriores que se cortaron. Las de la última hora pueden ser de otra corrida que sigue andando.
  for (const c of readdirSync(tmpdir())) if (c.startsWith('froda-prueba-')) try { if (Date.now() - statSync(join(tmpdir(), c)).mtimeMs > 3_600_000) rmSync(join(tmpdir(), c), { recursive: true, force: true }); } catch { /* en uso */ }

  process.env.FOTOS_FRODA = await carpetaDeFotos();
  const h = createHash('sha256').update(hoy(Date.now())); // Las ventas de hoy, las citas y las reservas son del día en que se armaron.
  if (process.env.FOTOS_FRODA === INVENTADAS) h.update(INVENTADAS);
  for (const f of [...archivos('base'), ...archivos('semilla'), 'app/dominio/foto.ts', 'pruebas/navegador/escenario.ts', 'pruebas/navegador/gestion.ts'].sort()) h.update(readFileSync(f));
  const listo = join(DATOS, h.digest('hex').slice(0, 12));
  const obra = join(DATOS, 'en-obra');
  // Si otra corrida los está armando, se la espera. Si quedaron a medias de una que se cortó, se empieza de nuevo.
  for (let i = 0; i < 120 && !existsSync(listo) && existsSync(obra); i++) await new Promise((r) => setTimeout(r, 500));
  if (existsSync(listo)) return;
  rmSync(DATOS, { recursive: true, force: true });
  mkdirSync(join(obra, 'normal'), { recursive: true });
  const { module: semilla } = await runnerImport<{ sembrar(c: string, f: string): Promise<void> }>('./semilla/sembrar.ts', { configFile: false });
  await semilla.sembrar(join(obra, 'normal'), process.env.FOTOS_FRODA);
  const { module: escenario } = await runnerImport<Record<'aflojarTopes' | 'armar', (c: string) => Promise<void>>>('./pruebas/navegador/escenario.ts', { configFile: false });
  await escenario.aflojarTopes(join(obra, 'normal'));
  cpSync(join(obra, 'normal'), join(obra, 'dificil'), { recursive: true });
  await escenario.armar(join(obra, 'dificil'));
  cpSync(join(obra, 'normal'), join(obra, 'gestion'), { recursive: true });
  const { module: gestion } = await runnerImport<Record<'armarGestion', (c: string) => Promise<void>>>('./pruebas/navegador/gestion.ts', { configFile: false });
  await gestion.armarGestion(join(obra, 'gestion'));
  renameSync(obra, listo);
}
