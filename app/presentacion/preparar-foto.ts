import { ANCHO_MINIMO, anchoDePrevia, anchosPara, CALIDADES, PESO_MAXIMO, topeDe } from '../dominio/foto.ts';
import type { Foto } from '../dominio/prenda.ts';

export interface FotoLista { archivos: Blob[]; previa: Blob; ancho: number; alto: number }
/** `esLaFoto`: el problema es el archivo, y mandarlo de nuevo no sirve. */
export class FotoConProblema extends Error {
  esLaFoto: boolean;
  constructor(mensaje: string, esLaFoto = true) { super(mensaje); this.esLaFoto = esLaFoto; }
}
type Lienzo = HTMLCanvasElement;

/** Achica la foto en el mismo teléfono, antes de mandarla: sube rápido y sin los datos de lugar y hora que guarda la cámara. */
export async function prepararFoto(archivo: File): Promise<FotoLista> {
  const { imagen, ancho, alto, soltar } = await abrir(archivo);
  try {
    if (Math.min(ancho, alto) < ANCHO_MINIMO) throw new FotoConProblema('Es demasiado chica: tiene que tener 600 píxeles de ancho o más.');
    const anchos = anchosPara(ancho);
    const mayor = anchos.at(-1)!;
    const base = achicar(imagen, ancho, alto, mayor);
    const tipo = await tipoPosible();
    const archivos: Blob[] = [];
    for (const a of anchos) archivos.push(await comprimir(a === mayor ? base : achicar(base, base.width, base.height, a), tipo, topeDe(a)));
    const p = anchoDePrevia(anchos);
    return { archivos, previa: await comprimir(p === mayor ? base : achicar(base, base.width, base.height, p), 'image/jpeg', topeDe(p) * 2), ancho: base.width, alto: base.height };
  } finally { soltar(); }
}

async function abrir(archivo: File): Promise<{ imagen: CanvasImageSource; ancho: number; alto: number; soltar(): void }> {
  try {
    const m = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
    return { imagen: m, ancho: m.width, alto: m.height, soltar: () => m.close() };
  } catch {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { URL.revokeObjectURL(url); throw new FotoConProblema('No se puede leer. Probá con la foto en JPG.'); }
    return { imagen: img, ancho: img.naturalWidth, alto: img.naturalHeight, soltar: () => URL.revokeObjectURL(url) };
  }
}

/** De a mitades: achicar de golpe deja los bordes dentados y los estampados con rayas que no existen. */
function achicar(origen: CanvasImageSource, w: number, h: number, ancho: number): Lienzo {
  let [fuente, fw, fh] = [origen, w, h];
  for (;;) {
    const paso = Math.max(ancho, Math.ceil(fw / 2));
    const lienzo = document.createElement('canvas');
    lienzo.width = paso;
    lienzo.height = paso === ancho ? Math.round((h * ancho) / w) : Math.round((fh * paso) / fw);
    const c = lienzo.getContext('2d')!;
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    // Una foto recortada, sin fondo, quedaría negra al pasarla a JPG: va sobre marfil.
    c.fillStyle = '#FBF7EF';
    c.fillRect(0, 0, lienzo.width, lienzo.height);
    c.drawImage(fuente, 0, 0, fw, fh, 0, 0, lienzo.width, lienzo.height);
    if (paso === ancho) return lienzo;
    [fuente, fw, fh] = [lienzo, lienzo.width, lienzo.height];
  }
}

const aBlob = (l: Lienzo, tipo: string, calidad: number) => new Promise<Blob>((si, no) => l.toBlob((b) => (b ? si(b) : no(new FotoConProblema('Este teléfono no pudo preparar la foto.', false))), tipo, calidad));

/** Safari todavía no sabe guardar en WebP: ahí van en JPG. */
let webp: boolean | undefined;
async function tipoPosible(): Promise<'image/webp' | 'image/jpeg'> {
  if (webp === undefined) { const l = document.createElement('canvas'); l.width = l.height = 2; webp = (await aBlob(l, 'image/webp', 0.8)).type === 'image/webp'; }
  return webp ? 'image/webp' : 'image/jpeg';
}

async function comprimir(l: Lienzo, tipo: string, tope: number): Promise<Blob> {
  let b!: Blob;
  for (const c of CALIDADES) { b = await aBlob(l, tipo, c / 100); if (b.size <= tope) return b; }
  // Un estampado muy cargado puede seguir pasándose: antes que rechazarla, se comprime un poco más.
  for (const c of [44, 32, 20]) { if (b.size <= PESO_MAXIMO) break; b = await aBlob(l, tipo, c / 100); }
  return b;
}

/** Un nombre al azar para la foto. No usa `randomUUID`, que falta cuando se entra por la red de la casa. */
export const nuevaClave = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, '0')).join('');

/** Sube la foto y va contando cuánto falta: `fetch` todavía no lo informa. */
export function subirFoto(url: string, clave: string, f: FotoLista, avance: (parte: number) => void): Promise<Foto> {
  const datos = new FormData();
  datos.set('clave', clave);
  f.archivos.forEach((b, i) => datos.append('foto', b, `${i}`));
  datos.set('previa', f.previa, 'previa');
  return new Promise((si, no) => {
    const x = new XMLHttpRequest();
    x.open('POST', url);
    x.timeout = 90_000;
    x.responseType = 'json';
    x.upload.onprogress = (e) => { if (e.lengthComputable) avance(e.loaded / e.total); };
    x.onload = () => { const r = x.response as { foto?: Foto; problema?: string } | null; if (r?.foto) si(r.foto); else no(new FotoConProblema(r?.problema ?? 'No se pudo subir. Recargá la página y probá de nuevo.', x.status === 422)); };
    x.onerror = x.ontimeout = () => no(new FotoConProblema('Se cortó la conexión.', false));
    x.send(datos);
  });
}
