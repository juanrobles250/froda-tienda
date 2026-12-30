// Arma lo que se publica, si cambió algo desde la última vez.
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const LISTA = '.vercel/output/config.json';
const DE_QUE_SALE = ['app', 'base', 'public', 'publicar', 'servidor', 'package-lock.json', 'react-router.config.ts', 'vite.config.ts'];

export default function alDia(): void {
  const ultimo = Math.max(...DE_QUE_SALE.flatMap((c) => (statSync(c).isFile() ? [c] : (readdirSync(c, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)))).map((f) => statSync(f).mtimeMs));
  if (!existsSync(LISTA) || statSync(LISTA).mtimeMs < ultimo) execSync('npm run -s publicar:armar', { stdio: ['ignore', 'ignore', 'inherit'] });
}
