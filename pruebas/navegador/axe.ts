import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { quieta } from './margenes.ts';

/** Lo que encuentra axe en la página, con la pantalla tan alta como lo que muestra: así una barra fija no tapa nada mientras mide. */
export async function sinFaltas(p: Page, donde: string): Promise<string[]> {
  const antes = p.viewportSize()!;
  const alto = await p.evaluate(() => document.querySelector('dialog[open]') ? 0 : document.documentElement.scrollHeight);
  if (alto > antes.height) await p.setViewportSize({ ...antes, height: Math.min(alto, 12_000) });
  await quieta(p); // A mitad de un movimiento, los colores no son los que quedan.
  const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  if (alto > antes.height) await p.setViewportSize(antes);
  return violations.flatMap((v) => v.nodes.map((n) => `${donde}: ${v.id}, ${v.help} → ${n.target.join(' ')}`));
}
