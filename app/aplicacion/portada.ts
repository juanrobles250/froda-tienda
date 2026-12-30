import { ordenar } from '../dominio/catalogo.ts';
import { disponibilidad, resumir, type Foto, type Prenda, type PrendaCorta } from '../dominio/prenda.ts';
import type { Inventario } from './puertos.ts';

export interface FotoDe { foto: Foto; prenda: PrendaCorta }
export interface Portada {
  /** Lo primero que se ve. `otra` acompaña en pantallas anchas, donde una sola foto vertical no llena. */
  heroe: (FotoDe & { otra: FotoDe | null }) | null;
  prendas: PrendaCorta[]; cuantas: number; look: { foto: Foto; prendas: PrendaCorta[] } | null;
  /** La que se muestra impresa, en el bloque de asesoramiento. */
  impresa: FotoDe | null;
}

/** La portada se arma sola con lo último que se cargó: no hay nada para mantener a mano. */
export async function armarPortada(inventario: Inventario): Promise<Portada> {
  const todas = ordenar(await inventario.catalogo());
  const conFotos = todas.filter((p) => p.fotos.length > 0);
  const [primera, segunda] = conFotos;
  // Arriba va la segunda foto de la prenda más nueva: la primera ya se ve en la grilla.
  const foto = primera && (primera.fotos[1] ?? primera.fotos[0]!);
  const otra = primera?.fotos.length! > 1 ? { foto: primera!.fotos[0]!, prenda: resumir(primera!) } : segunda ? { foto: segunda.fotos[0]!, prenda: resumir(segunda) } : null;
  // La que está arriba baja al medio de la grilla: así no se ve dos veces seguidas.
  const resto = todas.filter((p) => p !== primera);
  const grilla = primera ? [...resto.slice(0, 3), primera, ...resto.slice(3)] : resto;
  const look = await armarLook(inventario, resto);
  const usadas = new Set([foto?.clave, look?.foto.clave, ...conFotos.map((p) => p.fotos[0]!.clave)]);
  const impresa = conFotos.filter((p) => p !== primera).flatMap((p) => p.fotos.map((f) => ({ foto: f, prenda: resumir(p) }))).find((x) => x.foto.plano === 'medio' && !usadas.has(x.foto.clave));
  return { heroe: primera ? { foto: foto!, prenda: resumir(primera), otra } : null, prendas: grilla.slice(0, 7).map(resumir), cuantas: todas.length, look, impresa: impresa ?? null };
}

/** Un look completo: una prenda con otras que la acompañan y una foto donde se ve entero. */
async function armarLook(inventario: Inventario, prendas: Prenda[]): Promise<Portada['look']> {
  for (const p of prendas.filter((x) => disponibilidad(x) === 'disponible').slice(0, 6)) {
    const conQue = (await inventario.ficha(p.slug))?.combina.filter((c) => disponibilidad(c) === 'disponible') ?? [];
    const primera = conQue[0];
    if (!primera) continue;
    const foto = [p, primera].flatMap((x) => x.fotos).find((f) => f.plano === 'entero');
    if (foto) return { foto, prendas: [p, ...conQue].slice(0, 3).map(resumir) };
  }
  return null;
}
