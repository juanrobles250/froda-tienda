// Prepara las letras para la web: solo los signos que usa la tienda, en WOFF2.
// Uso: node semilla/letras.mjs <carpeta 02-fuentes/estaticas>. Son SIL Open Font License 1.1.
import { readFileSync, writeFileSync } from 'node:fs';
import subset from 'subset-font';
const [, , origen] = process.argv;
const signos = `${String.fromCharCode(...Array.from({ length: 95 }, (_, i) => 32 + i))}\u00A0¡¿ÁÉÍÓÚÜÑáéíóúüñÀÈÌÒÙàèìòùÂÊÎÔÛâêîôûÄËÏÖäëïöÃÕãõÇç°ºª·•–—‘’“”«»…€×→←↑↓✓`;
let total = 0;
for (const [archivo, nombre] of [['CormorantGaramond-Medium', 'cormorant'], ['CormorantGaramond-MediumItalic', 'cormorant-cursiva'], ['InstrumentSans-Regular', 'instrument'], ['InstrumentSans-SemiBold', 'instrument-semi']]) {
  const salida = await subset(readFileSync(`${origen}/${archivo}.ttf`), signos, { targetFormat: 'woff2' });
  writeFileSync(`app/presentacion/fuentes/${nombre}.woff2`, salida); total += salida.length;
  console.log(nombre, (salida.length / 1024).toFixed(1), 'KB');
}
console.log('total', (total / 1024).toFixed(1), 'KB');
