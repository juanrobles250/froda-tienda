// Uso: npm run sin-reales -- <archivo .md del panel anterior>
// Antes de subir: busca en todo lo que iría al repositorio los nombres, las notas, los mails y los montos de ese archivo, que son de verdad.
// No los muestra: dice en qué archivo están. Con un nombre, una nota o un mail termina en error; un monto redondo puede coincidir con uno inventado, y se mira a mano.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const archivo = process.argv[2];
if (!archivo || !existsSync(archivo)) { console.error('Falta el archivo que exporta el panel anterior.'); process.exit(1); }
const bloque = /```json\s*([\s\S]*?)\n```/.exec(readFileSync(archivo, 'utf8'));
if (!bloque) { console.error('Ese archivo no trae los datos: no se puede comparar.'); process.exit(1); }
const { products, members } = JSON.parse(bloque[1]).tables;
const limpio = (t) => String(t ?? '').trim().toLowerCase();
const textos = {
  nombres: new Set(products.rows.map((p) => limpio(p.name)).filter((t) => t.length >= 8)),
  notas: new Set(products.rows.map((p) => limpio(p.note)).filter((t) => t.length >= 12)),
  mails: new Set((members?.rows ?? []).map((m) => limpio(m.email)).filter(Boolean)),
};
// Cada monto, escrito como podría aparecer: en centavos, en pesos, y con los puntos y la coma de acá. Los de miles justos no dicen nada: son iguales a los de prueba.
const montos = new Set(products.rows.flatMap((p) => [p.cost, p.real_cost, p.cash]).filter((v) => v >= 10_000 && v % 1000).flatMap((v) => {
  const c = Math.round(v * 100), [pesos, resto] = [Math.floor(c / 100), c % 100], coma = resto ? String(resto).padStart(2, '0') : '';
  return [`${c}`, coma ? `${pesos}.${coma}` : `${pesos}`, `${String(pesos).replace(/\B(?=(\d{3})+$)/g, '.')}${coma && `,${coma}`}`];
}));
let mal = false;
const lista = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0').filter((f) => f && existsSync(f));
for (const f of lista) {
  const t = readFileSync(f, 'utf8').toLowerCase();
  const hay = Object.entries(textos).map(([que, l]) => [que, [...l].filter((x) => t.includes(x)).length]).filter(([, n]) => n);
  const numeros = new Set((t.match(/(?<![\w.,])\d[\d.,]*\d(?!\w)/g) ?? []).filter((n) => montos.has(n)));
  if (hay.length) mal = true;
  if (hay.length || numeros.size) console.log(`${f}: ${[...hay.map(([que, n]) => `${n} ${que}`), ...(numeros.size ? [`${numeros.size} montos iguales`] : [])].join(', ')}`);
}
console.log(`${lista.length} archivos contra ${textos.nombres.size} nombres, ${textos.notas.size} notas, ${textos.mails.size} mails y ${montos.size} formas de escribir los montos: ${mal ? 'HAY DATOS DE VERDAD. No lo subas.' : 'ningún nombre, nota ni mail.'}`);
process.exitCode = mal ? 1 : 0;
