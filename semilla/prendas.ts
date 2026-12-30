// Cómo entra una prenda en la tienda de prueba: por las mismas operaciones que usa el panel.
import type { Panel, TalleEditado, ViajeNuevo } from '../app/aplicacion/puertos-panel.ts';
import type { Plano } from '../app/dominio/prenda.ts';
import { slugDe } from '../app/dominio/texto.ts';
import type { Conexion } from '../app/infraestructura/base.server.ts';

/** `recorte`, si lleva: desde la izquierda, desde arriba y qué parte de la foto queda, en porcentajes. */
export type FotoSembrada = [cual: number | string, plano: Plano, focoX: number, focoY: number, recorte?: [izquierda: number, arriba: number, tamano: number]];
export interface PrendaSembrada {
  clave: string; nombre: string; tipo: string; color: string; combina: string[]; descripcion: string; fotos: FotoSembrada[]; unidades?: number;
  /** Lo que sigue es inventado, y solo está en la tienda que se llena con datos. Los importes, en pesos. */
  precio?: number; costo?: number; talles?: [nombre: string, unidades: number, medidas?: string][]; sinPublicar?: boolean;
  /** La `clave` de otra que es el mismo modelo. */
  colorDe?: string;
}
export interface CompraSembrada { viaje: ViajeNuevo; proveedor: string }
export type PonerFotos = (id: string, p: PrendaSembrada) => Promise<void>;

export async function cargarPrenda(panel: Panel, p: PrendaSembrada, compra: CompraSembrada | null, colorDe?: string): Promise<string> {
  const talles: TalleEditado[] = (p.talles ?? [[null, p.unidades ?? 1] as const]).map(([nombre, libres, medidas = '']) => ({ id: null, nombre, medidas, libres, libresVistas: 0 }));
  return (await panel.guardarPrenda({
    id: null, ...(colorDe ? { colorDe } : {}), slug: slugDe(p.nombre), nombre: p.nombre, descripcion: p.descripcion, tipo: p.tipo, color: p.color, precio: p.precio ? p.precio * 100 : null, combina: [], talles,
    ...(compra ? { viajeNuevo: compra.viaje, proveedor: compra.proveedor, costo: p.costo ? p.costo * 100 : null, notas: '' } : {}),
  })).id;
}

/** Carga y publica las de una tanda, con lo que combina cada una. `horas` dice hace cuánto se publicó cada una. Devuelve el número de cada prenda. */
export async function cargarPrendas(panel: Panel, conexion: Conexion, prendas: PrendaSembrada[], ponerFotos: PonerFotos, { compra = null, horas = (i) => i }: { compra?: CompraSembrada | null; horas?: (i: number) => number } = {}): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  // De la última a la primera, para que la primera de la lista sea la más nueva de la tienda.
  for (const p of [...prendas].reverse()) {
    const id = await cargarPrenda(panel, p, compra, p.colorDe && ids.get(p.colorDe));
    ids.set(p.clave, id);
    await ponerFotos(id, p);
    if (p.sinPublicar) continue;
    await panel.publicar(id);
    await conexion.consultar(`update tienda.prendas set publicada_en = now() - make_interval(hours => $2) where id = $1`, [id, horas(prendas.indexOf(p))]);
  }
  for (const p of prendas.filter((x) => x.combina.length)) {
    const actual = (await panel.prenda(ids.get(p.clave)!))!;
    await panel.guardarPrenda({
      id: actual.id, version: actual.version, slug: actual.slug, nombre: p.nombre, descripcion: p.descripcion, tipo: p.tipo, color: p.color, precio: actual.precio, combina: p.combina.map((c) => ids.get(c)!),
      talles: actual.talles.map((t) => ({ id: t.id, nombre: t.nombre, medidas: t.medidas, libres: t.unidades, libresVistas: t.unidades })),
    });
  }
  return ids;
}
