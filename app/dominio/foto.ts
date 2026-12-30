import type { Foto, Plano } from './prenda.ts';

/** Anchos que se preparan de cada foto. La grilla del celular usa los primeros; la ficha, los del medio. */
export const ANCHOS = [320, 480, 720, 1080, 1440] as const;
export const ANCHO_MINIMO = 600;
export const ANCHO_RECOMENDADO = 1080;
export const MAXIMO_POR_PRENDA = 12;

export const anchosPara = (original: number): number[] => {
  const v = ANCHOS.filter((a) => a <= original) as number[];
  return original < 1440 && original > (v.at(-1) ?? 0) * 1.15 ? [...v, original] : v;
};

/** Tope de peso por ancho, en KB. Si una foto se pasa, se vuelve a comprimir con la calidad que sigue. */
export const CALIDADES = [80, 74, 68, 62, 56, 50] as const;
/** Lo máximo que acepta la tienda por archivo. */
export const PESO_MAXIMO = 900_000;
export const topeDe = (ancho: number): number => (ancho <= 320 ? 18 : ancho <= 480 ? 38 : ancho <= 720 ? 60 : ancho <= 1080 ? 140 : 230) * 1024;

/** Cómo se llama cada archivo guardado. Cualquier otro nombre no es de una foto de la tienda. */
export const NOMBRE_DE_FOTO = /^[a-z0-9]{16,40}-\d{2,4}\.(webp|jpg)$/;
export const archivoDe = (f: Pick<Foto, 'clave' | 'formato'>, ancho: number): string => `${f.clave}-${ancho}.${f.formato}`;
export const urlDe = (f: Foto, ancho?: number): string => `/fotos/${archivoDe(f, ancho ?? f.anchos.at(-1)!)}`;
/** El tamaño que alcanza para ese ancho en pantalla: ni borroso ni de más. */
export const urlPara = (f: Foto, ancho: number): string => urlDe(f, f.anchos.find((a) => a >= ancho) ?? f.anchos.at(-1));
/** Copia en JPG para la vista previa al compartir un enlace: WhatsApp e Instagram no siempre leen WebP. */
export const anchoDePrevia = (anchos: number[]): number => anchos.find((a) => a >= 720) ?? anchos.at(-1)!;
export const urlDePrevia = (f: Foto): string => `/fotos/${archivoDe({ clave: f.clave, formato: 'jpg' }, anchoDePrevia(f.anchos))}`;
export const srcset = (f: Foto): string => f.anchos.map((a) => `${urlDe(f, a)} ${a}w`).join(', ');

export type AvisoFoto = 'chica' | 'borrosa' | 'horizontal' | 'alargada';
export function avisosDeFoto(ancho: number, alto: number): AvisoFoto[] {
  const avisos: AvisoFoto[] = [];
  if (Math.min(ancho, alto) < ANCHO_MINIMO) avisos.push('chica');
  else if (ancho < ANCHO_RECOMENDADO) avisos.push('borrosa');
  if (ancho >= alto) avisos.push('horizontal');
  else if (alto / ancho > 2) avisos.push('alargada');
  return avisos;
}
export const TEXTO_AVISO: Record<AvisoFoto, string> = {
  chica: 'Es demasiado chica: tiene que tener 600 píxeles de ancho o más.',
  borrosa: 'Tiene menos de 1080 píxeles de ancho: se puede ver borrosa.',
  horizontal: 'Es horizontal y el manual pide verticales. Elegí qué parte se ve.',
  alargada: 'Es muy alargada. Elegí qué parte se ve.',
};

export const NOMBRE_PLANO: Record<Plano, string> = { entero: 'Entero', medio: 'Medio', detalle: 'Detalle', sola: 'Prenda sola' };
/** El manual pide al menos tres de los cuatro planos por prenda. */
export const planosQueFaltan = (fotos: Pick<Foto, 'plano'>[]): Plano[] => {
  const faltan = (Object.keys(NOMBRE_PLANO) as Plano[]).filter((p) => !fotos.some((f) => f.plano === p));
  return faltan.length > 1 ? faltan : [];
};
