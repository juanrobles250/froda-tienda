import { useEffect } from 'react';
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteError, useRouteLoaderData, type LinksFunction, type ShouldRevalidateFunction } from 'react-router';
import { conVisita, visitaDe } from './visita.server.ts';
import type { Route } from './+types/root';
import { EnCamino } from './presentacion/componentes/en-camino.tsx';
import { AlgoFallo } from './presentacion/componentes/fallo.tsx';
import { comoEstaba, marcoViejo, RecordarLoQueSeVe, siCambio } from './presentacion/sin-conexion.ts';
import base from './presentacion/estilos/base.css?url';
import tienda from './presentacion/estilos/tienda.css?url';
import cormorant from './presentacion/fuentes/cormorant.woff2?url';
import cursiva from './presentacion/fuentes/cormorant-cursiva.woff2?url';
import instrument from './presentacion/fuentes/instrument.woff2?url';

export const middleware = [conVisita];
export const clientMiddleware = [comoEstaba];

const letra = (href: string) => ({ rel: 'preload', href, as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' }) as const;
export const links: LinksFunction = () => [
  letra(cormorant), letra(cursiva), letra(instrument),
  { rel: 'stylesheet', href: base }, { rel: 'stylesheet', href: tienda },
  { rel: 'icon', href: '/icono.svg', type: 'image/svg+xml' }, { rel: 'apple-touch-icon', href: '/icono-180.png' },
];

export async function loader({ context }: Route.LoaderArgs) {
  const v = visitaDe(context);
  const [{ modoPrueba, abierta, whatsapp, instagram, citas }, persona, rol, cerrada] = await Promise.all([v.ajustes(), v.persona(), v.rol(), v.cerrada()]);
  return {
    modoPrueba, abierta, cerrada, whatsapp, instagram, citas, enBolsa: v.bolsa.length, conCuenta: !!persona, rol, sitio: v.sitio, conMails: v.servicios.conMails,
    // La dirección que da Vercel es provisoria: en los buscadores se entra con la propia, cuando esté.
    buscadores: !modoPrueba && abierta && !v.sitio.endsWith('.vercel.app'),
  };
}

/** La bolsa y la sesión no cambian al actualizar una página ni al tocar las fotos de una prenda: no se vuelven a pedir. */
export const shouldRevalidate: ShouldRevalidateFunction = (a) => siCambio(a) && (marcoViejo() || a.currentUrl.href !== a.nextUrl.href || (!!a.formMethod && !a.nextUrl.pathname.startsWith('/panel/prendas/')));

export function Layout({ children }: { children: React.ReactNode }) {
  const datos = useRouteLoaderData<typeof loader>('root');
  return (
    <html lang="es-AR">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#FBF7EF" />
        <meta name="format-detection" content="telephone=no" />
        {/* Mientras sea de prueba o esté cerrada, que ningún buscador la muestre. */}
        {!datos?.buscadores && <meta name="robots" content="noindex, nofollow" />}
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

/** Al terminar de cargar se traen las letras que esta página todavía no usó: si no, una hoja o la página siguiente se verían un instante con otra. */
const traerLetras = () => document.fonts.forEach((f) => { if (!f.family.includes('respaldo')) f.load().catch(() => { /* sin señal: se piden de nuevo cuando hagan falta */ }); });

export default function App() {
  useEffect(() => {
    if (document.readyState === 'complete') { traerLetras(); return; }
    addEventListener('load', traerLetras, { once: true });
    return () => removeEventListener('load', traerLetras);
  }, []);
  return <><RecordarLoQueSeVe /><EnCamino /><Outlet /></>;
}

export const meta: Route.MetaFunction = () => [{ title: 'FRODA · Indumentaria femenina' }];

export function ErrorBoundary() { return <main id="contenido"><AlgoFallo error={useRouteError()} /></main>; }
