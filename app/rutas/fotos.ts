import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/fotos';

/** Cada foto tiene un nombre que no se repite: una vez que bajó, el teléfono no la vuelve a pedir. En internet queda además en la red de Vercel, que la entrega sin ir a buscarla al depósito cada vez. */
export async function loader({ params, context, request }: Route.LoaderArgs) {
  // Con algo agregado atrás sería otra dirección, y habría que ir a buscar la misma foto al depósito todas las veces.
  const bytes = new URL(request.url).search ? null : await visitaDe(context).servicios.fotos.leer(params.nombre);
  if (!bytes) return new Response('No está', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: {
    'Content-Type': params.nombre.endsWith('.webp') ? 'image/webp' : 'image/jpeg', 'Content-Length': String(bytes.length),
    'Cache-Control': 'public, max-age=31536000, immutable', 'Vercel-CDN-Cache-Control': 'max-age=31536000', 'Cross-Origin-Resource-Policy': 'same-site',
  } });
}
