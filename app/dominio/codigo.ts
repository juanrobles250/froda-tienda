// El código de una prenda es FR-012, el mismo en todos los colores que se cargaron juntos. El de su etiqueta lleva a un color y un talle: FR-012-03.
// Las que vinieron del panel anterior conservan el suyo, que puede empezar con otras letras: REM-014.

const conCeros = (n: string, largo: number): string => n.replace(/^0+(?=\d)/, '').padStart(largo, '0');
const armar = (letras: string, numero: string, parte: string | undefined): string | null =>
  (Number(numero) ? `${letras.toUpperCase()}-${conCeros(numero, 3)}${Number(parte ?? 0) ? `-${conCeros(parte!, 2)}` : ''}` : null);

// Un lector es un teclado: escribe solo y termina con Enter. Si está en inglés y la computadora en español, el guion sale como apóstrofo
// y las barras como guiones ("httpsÑ--…-E-FR'012'03"): por eso vale cualquier signo entre las partes.
const FR = /(?:^|[^a-z0-9])(fr)[^a-z0-9]?(\d{1,6})(?:[^a-z0-9](\d{1,3}))?$/i;
/** Con otras letras tiene que haber un signo en el medio: "jean 42" es una búsqueda. */
const OTRO = /(?:^|[^a-z0-9])([a-z]{2,4})[^a-z0-9\s](\d{1,6})(?:[^a-z0-9\s](\d{1,3}))?$/i;
const CORTO = /^(\d{1,6})[-'/](\d{1,3})$/;

/** Lee lo que dice una etiqueta: el código solo o la dirección entera. También "12-3", escrito a mano. Devuelve siempre el código escrito como va: FR-012-03. Un número suelto no alcanza: puede ser un talle. */
export function leerCodigo(texto: string): string | null {
  const t = texto.trim();
  const m = FR.exec(t) ?? OTRO.exec(t);
  if (m) return armar(m[1]!, m[2]!, m[3]);
  const corto = CORTO.exec(t);
  return corto ? armar('FR', corto[1]!, corto[2]) : null;
}

/** El número del medio: 12 en FR-012-03. */
export const numeroDe = (codigo: string): number => Number(codigo.split('-')[1]);

/** Lo que lleva el QR. Con la tienda publicada, la dirección de la prenda, que lee cualquier teléfono. En mayúsculas ocupa menos y los cuadraditos salen más grandes: la dirección es la misma. */
export const contenidoDelQr = (codigo: string, sitio: string): string => (sitio.startsWith('https://') ? `${sitio}/e/${codigo}`.toUpperCase() : codigo);
