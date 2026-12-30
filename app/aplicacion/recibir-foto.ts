import { Falla } from '../dominio/falla.ts';
import { ANCHO_MINIMO, anchoDePrevia, ANCHOS, archivoDe, PESO_MAXIMO } from '../dominio/foto.ts';
import type { Foto, Plano } from '../dominio/prenda.ts';
import { medir, sinDatosPersonales } from './archivo-de-foto.ts';
import type { DepositoFotos } from './puertos.ts';
import type { PanelDePrendas } from './puertos-panel.ts';

export type Recibida = { foto: Foto } | { problema: string };

/** Recibe una foto ya achicada en varios anchos, la controla, le borra los datos personales y la guarda. */
export async function recibirFoto({ panel, fotos }: { panel: PanelDePrendas; fotos: DepositoFotos }, prenda: string, clave: string, archivos: Uint8Array[], previa: Uint8Array, extra: { alternativo: string; plano: Plano | null }): Promise<Recibida> {
  if (archivos.length === 0 || archivos.length > ANCHOS.length + 1) return { problema: 'No llegó la foto. Probá de nuevo.' };
  const revisados = archivos.map((b) => ({ bytes: b, medidas: medir(b) }));
  if (revisados.some((r) => !r.medidas)) return { problema: 'El archivo no es una foto o está dañado.' };
  const lista = revisados.map((r) => ({ bytes: sinDatosPersonales(r.bytes), ...r.medidas! })).sort((a, b) => a.ancho - b.ancho);
  const mayor = lista.at(-1)!;
  if (mayor.ancho < ANCHO_MINIMO) return { problema: 'La foto es demasiado chica: tiene que tener 600 píxeles de ancho o más.' };
  const coherente = lista.every((f) => f.formato === mayor.formato && Math.abs(f.alto / f.ancho - mayor.alto / mayor.ancho) < 0.02) && new Set(lista.map((f) => f.ancho)).size === lista.length;
  if (!coherente || mayor.ancho > 2000 || mayor.alto > 6000) return { problema: 'La foto llegó incompleta. Probá de nuevo.' };
  if (lista.some((f) => f.bytes.length > PESO_MAXIMO)) return { problema: 'La foto pesa demasiado.' };
  const anchos = lista.map((f) => f.ancho);
  const p = medir(previa);
  if (p?.formato !== 'jpg' || p.ancho !== anchoDePrevia(anchos) || previa.length > PESO_MAXIMO) return { problema: 'La foto llegó incompleta. Probá de nuevo.' };
  const guardar = new Map(lista.map((f) => [archivoDe({ clave, formato: f.formato }, f.ancho), f.bytes]));
  guardar.set(archivoDe({ clave, formato: 'jpg' }, p.ancho), sinDatosPersonales(previa));
  await Promise.all([...guardar].map(([nombre, bytes]) => fotos.guardar(nombre, bytes)));
  try {
    return { foto: await panel.sumarFoto(prenda, { clave, formato: mayor.formato, ancho: mayor.ancho, alto: mayor.alto, anchos, ...extra }) };
  } catch (e) {
    // Solo si la base la rechazó. Si se cortó la conexión pudo haber entrado igual, y sin el archivo la prenda se quedaría sin foto: el reintento la encuentra o la guarda de nuevo.
    if (e instanceof Falla) await fotos.borrar([...guardar.keys()]);
    throw e;
  }
}

export const archivosDe = (f: Foto): string[] => [...new Set([...f.anchos.map((a) => archivoDe(f, a)), archivoDe({ clave: f.clave, formato: 'jpg' }, anchoDePrevia(f.anchos))])];
