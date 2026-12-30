import { diasQueSeGuarda, nombreDeCopia, type Copia } from '../dominio/copia.ts';

/** Dónde quedan las copias de seguridad: en otro servicio que el de la base, para que no se pierdan juntas. */
export interface Copias { guardar(nombre: string, copia: Copia, dias: number): Promise<void> }
/** `hecha` anota cuándo se guardó. */
export interface ParaCopiar { sacar(): Promise<Copia>; hecha(): Promise<void> }

/** La copia del día. Si falla, no queda anotada, y el panel avisa cuando pasan días sin una. */
export async function copiar({ origen, copias }: { origen: ParaCopiar; copias: Copias }, ahora: number): Promise<void> {
  const copia = await origen.sacar();
  await copias.guardar(nombreDeCopia(ahora), copia, diasQueSeGuarda(ahora, copia.tablas.ajustes?.[0]?.ultima_copia ?? null));
  await origen.hecha();
}
