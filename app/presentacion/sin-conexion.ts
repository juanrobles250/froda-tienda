import { useEffect } from 'react';
import { data, isRouteErrorResponse, useLocation, useMatches, useRevalidator, type DataStrategyResult, type MiddlewareFunction, type ShouldRevalidateFunction } from 'react-router';

/** Si se corta internet al mandar un formulario, se avisa ahí mismo y lo escrito queda como estaba. `sinRespuesta`: no se sabe si llegó a entrar.
    Va con 503 para que la página no se intente recargar sin conexión: eso borraría el formulario. */
export async function sinPerderLoEscrito<T>(mandar: () => Promise<T>, aviso = 'No pudimos guardar el cambio. Revisá tu conexión y probá de nuevo.') {
  try { return await mandar(); } catch (e) {
    if (e instanceof Response || isRouteErrorResponse(e)) throw e;
    return data({ tipo: 'aviso' as const, aviso, sinRespuesta: true as const }, { status: 503 });
  }
}

/** Lo que muestra cada parte de la página abierta. Se cambia al pasar a otra: lo personal no queda guardado. */
let aLaVista: { ruta: string; partes: Record<string, unknown> } = { ruta: '', partes: {} };

/** No se pudo volver a leer: lo que se ve es lo último que llegó. */
export const quedoVieja = (datos: unknown): boolean => typeof datos === 'object' && datos !== null && 'desactualizada' in datos;
/** El marco es lo que comparten todas las páginas: los ajustes, cuántas hay en la bolsa y si entró a su cuenta. */
export const marcoViejo = () => quedoVieja(aLaVista.partes.root);

const seCorto = (x: DataStrategyResult) => x.type === 'error' && !(x.result instanceof Response) && !isRouteErrorResponse(x.result);

/** Si se corta la conexión al volver a leer la página que ya se ve, queda como estaba: un error borraría los datos para pagar o lo que se venía escribiendo.
    El marco queda siempre. Así, si la que no carga es una página nueva, el menú sigue en su lugar. */
export const comoEstaba: MiddlewareFunction<Record<string, DataStrategyResult>> = async ({ request }, seguir) => {
  const partes = await seguir();
  const { pathname, search } = new URL(request.url);
  const misma = request.method === 'GET' && aLaVista.ruta === pathname + search;
  return Object.fromEntries(Object.entries(partes).map(([id, x]) => {
    const antes = misma || id === 'root' ? aLaVista.partes[id] : null;
    return [id, antes && seCorto(x) ? { type: 'data', result: { ...antes, desactualizada: true } } : x];
  }));
};

/** Va una sola vez, en la raíz. Recuerda lo que muestra la página y, si quedó vieja, prueba de nuevo cada cinco segundos. */
export function RecordarLoQueSeVe() {
  const { pathname, search } = useLocation();
  const partes = useMatches();
  const { revalidate } = useRevalidator();
  useEffect(() => {
    aLaVista = { ruta: pathname + search, partes: Object.fromEntries(partes.map((p) => [p.id, p.loaderData])) };
    if (!partes.some((p) => quedoVieja(p.loaderData))) return;
    const reloj = setTimeout(() => void revalidate(), 5000);
    return () => clearTimeout(reloj);
  }, [partes, pathname, search, revalidate]);
  return null;
}

/** Cuando la respuesta es "esto cambió mientras lo mirabas" (409), se vuelve a leer la página para mostrar cómo quedó. */
export const siCambio: ShouldRevalidateFunction = ({ actionStatus, defaultShouldRevalidate }) => actionStatus === 409 || defaultShouldRevalidate;
