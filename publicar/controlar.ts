// Antes de publicar un programa nuevo se mira que la base ya tenga sus cambios: si falta alguno, no se publica y sigue andando lo que estaba.
import { abrirBaseEnLinea } from '../app/infraestructura/base-en-linea.server.ts';
import { crearBase, faltaAplicar, type Paso } from '../app/infraestructura/base.server.ts';

export async function controlarBase(direccion: string): Promise<string[]> {
  const { conexion, cerrar } = abrirBaseEnLinea(direccion);
  try { return faltaAplicar(await crearBase(conexion).llamar<Paso[]>('version', {}, 'servidor')); } finally { await cerrar(); }
}
