import { data, Outlet, useLocation, useRouteLoaderData, type LinksFunction, type ShouldRevalidateFunction } from 'react-router';
import { ordenar, rubrosDe } from '../dominio/catalogo.ts';
import { Encabezado, Menu, Pie, type DatosMarco } from '../presentacion/componentes/marco.tsx';
import { siCambio } from '../presentacion/sin-conexion.ts';
import { FIRMA_VISTA, visitaDe } from '../visita.server.ts';
import type { loader as raiz } from '../root.tsx';
import type { Route } from './+types/tienda';

export const links: LinksFunction = () => [{ rel: 'manifest', href: '/manifest.webmanifest' }];
/** El logo se dibuja una vez por visita, al entrar por la portada. Los rubros del menú se piden al entrar, no en cada página. Con la tienda cerrada no se nombran. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const v = visitaDe(context);
  const dibujar = !v.firmaVista && new URL(request.url).pathname === '/';
  const rubros = (await v.cerrada()) ? [] : rubrosDe(ordenar(await v.servicios.inventario.catalogo()));
  return data({ dibujar, rubros }, dibujar ? { headers: { 'Set-Cookie': FIRMA_VISTA } } : undefined);
}
/** Al entrar o salir de la cuenta puede cambiar lo que se ve. Si no llegó a entrar o a salir, no: sin señal, pedirlo de nuevo tiraría abajo la página. */
export const shouldRevalidate: ShouldRevalidateFunction = (a) => siCambio(a) && !!a.formAction?.startsWith('/cuenta');

export default function Tienda({ loaderData }: Route.ComponentProps) {
  const datos: DatosMarco = { ...useRouteLoaderData<typeof raiz>('root')!, ...loaderData };
  return (
    <>
      <Encabezado {...datos} />
      <main id="contenido" tabIndex={-1}><Outlet /></main>
      <Pie {...datos} corto={useLocation().pathname === '/compra'} />
      {!datos.cerrada && <Menu {...datos} />}
    </>
  );
}
