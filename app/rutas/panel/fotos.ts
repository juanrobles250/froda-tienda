import { recibirFoto } from '../../aplicacion/recibir-foto.ts';
import { Falla } from '../../dominio/falla.ts';
import { exigirPanel, visitaDe } from '../../visita.server.ts';
import { idDe, textoDe } from './comun.server.ts';
import type { Route } from './+types/fotos';

const PROBLEMA = 'La foto llegó incompleta. Probá de nuevo.';
const leer = async (x: FormDataEntryValue | null) => (x instanceof File ? new Uint8Array(await x.arrayBuffer()) : new Uint8Array());

export async function action({ request, params, context }: Route.ActionArgs) {
  const id = idDe(params.id);
  const panel = await exigirPanel(context, `/panel/prendas/${id}`);
  const f = await request.formData();
  const clave = String(f.get('clave') ?? '');
  if (!/^[a-z0-9]{32}$/.test(clave)) return Response.json({ problema: PROBLEMA }, { status: 400 });
  const prenda = await panel.prenda(id);
  if (!prenda) return Response.json({ problema: 'La prenda ya no está.' }, { status: 404 });
  // Si se cortó la conexión justo después de guardarla, el reintento no la duplica.
  const ya = prenda.fotos.find((x) => x.clave === clave);
  if (ya) return Response.json({ foto: ya });
  try {
    const r = await recibirFoto({ panel, fotos: visitaDe(context).servicios.fotos }, id, clave, await Promise.all(f.getAll('foto').map(leer)), await leer(f.get('previa')), { alternativo: '', plano: null });
    return Response.json(r, { status: 'problema' in r ? 422 : 200 });
  } catch (e) {
    if (e instanceof Falla) return Response.json({ problema: textoDe(e) }, { status: 409 });
    throw e;
  }
}
