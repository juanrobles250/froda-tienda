// Lo que el manual comunicacional pide para los textos. Avisa mientras se escribe; no impide guardar.
const NO_VAN = ['linda', 'hermosa', 'reina', 'bella', 'amor', 'nena', 'divina', 'espectacular', 'increíble', 'perfecta', 'lo más', 'ofertón', 'imperdible', 'corré', 'vuela',
  'últimas horas', 'no te lo pierdas', 'vestidito', 'remerita', 'bolsito', 'blusita', 'pollerita', 'camisita', 'saquito', 'pantaloncito', 'para todos los cuerpos', 'talles reales',
  'disimula', 'tapa', 'afina', 'adelgaza', 'diosa', 'empoderada', 'consultar precio', 'precio por privado', 'mandá md'];
const limpio = (t: string) => t.toLowerCase().normalize('NFC');

export function avisosDeVoz(texto: string): string[] {
  const t = limpio(texto);
  const halladas = NO_VAN.filter((p) => new RegExp(`(?<!\\p{L})${p}(?!\\p{L})`, 'u').test(t));
  const avisos = halladas.map((p) => `El manual no usa «${p}».`);
  if (/\p{Extended_Pictographic}/u.test(texto)) avisos.push('Van sin emojis.');
  if (/#\p{L}/u.test(texto)) avisos.push('Van sin hashtags.');
  if (/…|\.\.\./.test(texto)) avisos.push('Van sin puntos suspensivos.');
  if ((texto.match(/!/g) ?? []).length > 1) avisos.push('Un signo de exclamación como máximo.');
  if (/pieza única/.test(t)) avisos.push('«Pieza única» lo agrega la tienda sola, cuando de verdad hay una.');
  return avisos;
}

export const NOMBRE_LARGO = 60;
export const DESCRIPCION_LARGA = 400;
