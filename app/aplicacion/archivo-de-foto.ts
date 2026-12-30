// Lo que llega como foto se revisa por adentro: el nombre y el tipo declarado no alcanzan.
export interface Medidas { formato: 'jpg' | 'webp'; ancho: number; alto: number }

const texto = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
const vista = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** Recorre las partes de un JPG hasta que termina la imagen: algunos teléfonos pegan otra foto o un video a continuación, con sus propios datos. `null` si está mal armado. */
function partesJpg(b: Uint8Array): { marca: number; desde: number; hasta: number }[] | null {
  const partes: { marca: number; desde: number; hasta: number }[] = [];
  let i = 2;
  while (i + 2 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marca = b[i + 1]!;
    if (marca === 0xff) { i++; continue; }
    if (marca === 0xd9) { partes.push({ marca, desde: i, hasta: i + 2 }); return partes; }
    if (i + 4 > b.length) return null;
    const largo = vista(b).getUint16(i + 2);
    let hasta = i + 2 + largo;
    if (largo < 2 || hasta > b.length) return null;
    // Después de esta marca viene la imagen comprimida, hasta la próxima. Adentro, un 255 siempre va seguido de un 0 o de una marca de reinicio.
    if (marca === 0xda) while (hasta < b.length && !(b[hasta] === 0xff && b[hasta + 1] !== 0 && b[hasta + 1] !== 0xff && !(b[hasta + 1]! >= 0xd0 && b[hasta + 1]! <= 0xd7))) hasta++;
    partes.push({ marca, desde: i, hasta });
    i = hasta;
  }
  return partes.some((p) => p.marca === 0xda) ? partes : null; // Cortado al final: se ve igual.
}
function partesWebp(b: Uint8Array): { tipo: string; desde: number; hasta: number }[] | null {
  const partes: { tipo: string; desde: number; hasta: number }[] = [];
  for (let i = 12; i + 8 <= b.length;) {
    const largo = vista(b).getUint32(i + 4, true);
    const hasta = i + 8 + largo + (largo % 2);
    if (hasta > b.length + 1) return null;
    partes.push({ tipo: texto(b, i, 4), desde: i, hasta: Math.min(hasta, b.length) });
    i = hasta;
  }
  return partes.length ? partes : null;
}
const esJpg = (b: Uint8Array) => b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const esWebp = (b: Uint8Array) => b.length > 40 && texto(b, 0, 4) === 'RIFF' && texto(b, 8, 4) === 'WEBP';

export function medir(b: Uint8Array): Medidas | null {
  const v = vista(b);
  if (esJpg(b)) {
    const sof = partesJpg(b)?.find((p) => p.marca >= 0xc0 && p.marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(p.marca));
    return sof ? { formato: 'jpg', alto: v.getUint16(sof.desde + 5), ancho: v.getUint16(sof.desde + 7) } : null;
  }
  if (esWebp(b)) {
    const partes = partesWebp(b);
    const x = partes?.find((p) => p.tipo === 'VP8X');
    if (x) {
      const d = x.desde + 8;
      if (b[d]! & 0x02) return null; // animada
      const tres = (i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
      return { formato: 'webp', ancho: tres(d + 4) + 1, alto: tres(d + 7) + 1 };
    }
    const con = partes?.find((p) => p.tipo === 'VP8 ');
    if (con) return { formato: 'webp', ancho: v.getUint16(con.desde + 14, true) & 0x3fff, alto: v.getUint16(con.desde + 16, true) & 0x3fff };
    const sin = partes?.find((p) => p.tipo === 'VP8L');
    if (sin) { const n = v.getUint32(sin.desde + 9, true); return { formato: 'webp', ancho: (n & 0x3fff) + 1, alto: ((n >> 14) & 0x3fff) + 1 }; }
  }
  return null;
}

/** Deja la imagen y su perfil de color, sin volver a comprimir. Lo que no se conoce no pasa: ubicación, fecha, equipo, comentarios o lo que invente cada teléfono. */
export function sinDatosPersonales(b: Uint8Array): Uint8Array {
  const juntar = (trozos: Uint8Array[]) => {
    const r = new Uint8Array(trozos.reduce((n, t) => n + t.length, 0));
    trozos.reduce((i, t) => { r.set(t, i); return i + t.length; }, 0);
    return r;
  };
  if (esJpg(b)) {
    const dice = (p: { desde: number }, que: string) => texto(b, p.desde + 4, que.length) === que;
    const quedan = (partesJpg(b) ?? []).filter((p) => (p.marca >= 0xc0 && p.marca <= 0xcf) || (p.marca >= 0xd9 && p.marca <= 0xdd)
      || (p.marca === 0xe0 && dice(p, 'JFIF\0')) || (p.marca === 0xe2 && dice(p, 'ICC_PROFILE\0')) || (p.marca === 0xee && dice(p, 'Adobe')));
    return juntar([b.slice(0, 2), ...quedan.map((p) => b.slice(p.desde, p.hasta))]);
  }
  const quedan = (partesWebp(b) ?? []).filter((p) => ['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ICCP'].includes(p.tipo)).map((p) => {
    const t = b.slice(p.desde, p.hasta);
    if (p.tipo === 'VP8X') t[8]! &= ~0x0c;
    return t;
  });
  const r = juntar([b.slice(0, 12), ...quedan]);
  vista(r).setUint32(4, r.length - 8, true);
  return r;
}
