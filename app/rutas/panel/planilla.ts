import { planilla, PLANILLAS, type Planilla } from '../../dominio/exportar.ts';
import { hoy } from '../../dominio/plazo.ts';
import { exigirAdministradora } from '../../visita.server.ts';
import type { Route } from './+types/planilla';

export async function loader({ params, context }: Route.LoaderArgs) {
  const que = params.que as Planilla;
  if (!Object.hasOwn(PLANILLAS, que)) throw new Response('No está', { status: 404 });
  const filas = await (await exigirAdministradora(context, '/panel/mas')).exportar(que);
  return new Response(planilla(que, filas), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="froda-${que}-${hoy(Date.now())}.csv"`, 'Cache-Control': 'no-store' } });
}
