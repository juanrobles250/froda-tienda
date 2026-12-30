import { redirect } from 'react-router';
import { leerCodigo } from '../dominio/codigo.ts';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/etiqueta';

/** A dónde lleva el QR de una etiqueta, leído con la cámara de cualquier teléfono: al equipo, a venderla; a las demás, a la página de la prenda. */
export async function loader({ params, context }: Route.LoaderArgs) {
  const { servicios: s, persona } = visitaDe(context);
  const codigo = leerCodigo(params.codigo);
  if (!codigo) throw new Response('No está', { status: 404 });
  const p = await persona();
  if (p && (await s.cuenta(p.id).rol())) throw redirect(`/panel/vender?sumar=${codigo}`);
  const slug = await s.inventario.porCodigo(codigo);
  if (!slug) throw new Response('No está', { status: 404 });
  throw redirect(`/prendas/${slug}`);
}
export default function Etiqueta() { return null; }
