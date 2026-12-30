import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const permitido: Record<string, RegExp> = {
  dominio: /^\.\/[\w-]+\.ts$/,
  aplicacion: /^(\.\/[\w-]+\.ts|\.\.\/dominio\/[\w-]+\.ts)$/,
};
it.each(Object.keys(permitido))('RNF12 · la capa "%s" no depende de nada de afuera', (capa) => {
  for (const f of readdirSync(`app/${capa}`)) {
    const codigo = readFileSync(`app/${capa}/${f}`, 'utf8');
    for (const [, de] of codigo.matchAll(/\bfrom\s+'([^']+)'|\bimport\('([^']+)'\)/g)) expect(de, `${capa}/${f}`).toMatch(permitido[capa]!);
    expect(codigo, `${capa}/${f}`).not.toMatch(/\b(process\.|document\.|window\.|fetch\()/);
  }
});

it('RNF11 · toda pantalla que manda algo avisa si no hay señal, en lugar de perderse', () => {
  const rutas = (readdirSync('app/rutas', { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx'));
  const mandan = rutas.filter((f) => /export (async function|const) action\b/.test(readFileSync(`app/rutas/${f}`, 'utf8')));
  expect(mandan.length).toBeGreaterThan(20);
  expect(mandan.filter((f) => !/export (async function|const) clientAction\b[\s\S]*sinPerderLoEscrito\(/.test(readFileSync(`app/rutas/${f}`, 'utf8')))).toEqual([]);
});
