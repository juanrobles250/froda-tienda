// Al terminar, muestra los números que fueron midiendo las pruebas. En GitHub los deja en la página de la corrida, con lo que falló.
import { appendFileSync } from 'node:fs';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';

export default class Medidas implements Reporter {
  private lineas: string[] = [];
  private bien = 0;
  private mal: string[] = [];
  onTestEnd(t: TestCase, r: TestResult) {
    for (const a of r.annotations) if (a.type === 'medida') this.lineas.push(`${t.parent.project()?.name}: ${a.description}`);
    if (r.status === t.expectedStatus) this.bien += 1; else this.mal.push(`${t.location.file.split(/[\\/]/).at(-1)}: ${t.title}`);
  }
  onEnd() {
    if (this.lineas.length) console.log(`\nMedidas\n${this.lineas.map((l) => `  ${l}`).join('\n')}`);
    const parte = (titulo: string, l: string[]) => (l.length ? `\n**${titulo}**\n\n${l.map((x) => `- ${x}`).join('\n')}\n` : '');
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Bien: ${this.bien}${this.mal.length ? ` · Mal: ${this.mal.length}` : ''}\n${parte('Fallaron', this.mal)}${parte('Medidas', this.lineas)}`);
  }
}
