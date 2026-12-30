import { calendario } from '../dominio/cita.ts';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/calendario';

/** La cita como archivo de calendario: el teléfono ofrece sumarla. */
export async function loader({ params, context }: Route.LoaderArgs) {
  const { servicios: s, sitio, ajustes } = visitaDe(context);
  const [cita, { retiroDireccion }] = await Promise.all([s.citas.ver(params.codigo), ajustes()]);
  if (!cita || cita.cancelo) return new Response('Esa cita ya no está.', { status: 404 });
  return new Response(calendario(cita, retiroDireccion, `${sitio}/cita/${cita.codigo}`, Date.now()), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="cita-con-froda.ics"' } });
}
