// Lo que dicen el README, la guía de publicación y la guía de la tienda se puede correr como está escrito.
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { PROGRAMAS } from '../../publicar/programas.ts';

const textos = ['README.md', 'publicar/LEEME.md', ...globSync('guia/*.md')].map((f) => [f, readFileSync(f, 'utf8')] as const);
const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
const base = readFileSync('publicar/base.mjs', 'utf8');

it.each(textos)('%s nombra comandos y archivos que existen', (f, t) => {
  expect([...t.matchAll(/npm run (?:-s )?([\w:-]+)/g)].map((m) => m[1]!).filter((x) => !(x in scripts))).toEqual([]);
  expect([...t.matchAll(/publicar:base -- (\w+)/g)].map((m) => m[1]!).filter((x) => !base.includes(`\n//   ${x} `))).toEqual([]);
  expect([...t.matchAll(/npx (?:--yes )?((supabase|vercel)@[\d.]+)/g)].filter((m) => m[1] !== PROGRAMAS[m[2] as keyof typeof PROGRAMAS]).map((m) => m[0])).toEqual([]);
  expect([...t.matchAll(/\]\((?!https?:|#)([^)#]+)/g)].map((m) => m[1]!).filter((x) => !existsSync(join(dirname(f), x)))).toEqual([]);
});
