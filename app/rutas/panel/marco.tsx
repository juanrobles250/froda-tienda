import { Link, Outlet, useLocation, useMatches, useRouteError, useRouteLoaderData, type LinksFunction } from 'react-router';
import type { loader as raiz } from '../../root.tsx';
import { AlgoFallo } from '../../presentacion/componentes/fallo.tsx';
import { CambioDePagina } from '../../presentacion/componentes/hoja.tsx';
import { IconoHoy, IconoMas, IconoStock, IconoVender, IconoVentas } from '../../presentacion/componentes/iconos.tsx';
import { Monograma } from '../../presentacion/componentes/logo.tsx';
import estilos from '../../presentacion/estilos/panel.css?url';
import { quedoVieja } from '../../presentacion/sin-conexion.ts';
import { exigirPanel } from '../../visita.server.ts';
import type { Route } from './+types/marco';

/** Si lo suman a la pantalla de inicio desde acá, el ícono abre el panel. */
export const links: LinksFunction = () => [{ rel: 'stylesheet', href: estilos }, { rel: 'manifest', href: '/panel.webmanifest' }];
export async function loader({ context, request }: Route.LoaderArgs) { await exigirPanel(context, new URL(request.url).pathname); return null; }
/** Cada pantalla del panel vuelve a controlar el permiso. */
export const shouldRevalidate = () => false;
export const meta: Route.MetaFunction = () => [{ title: 'Panel · FRODA' }, { name: 'robots', content: 'noindex, nofollow' }];

/** Todas las partes. En el celular, abajo van las de todos los días y el resto queda en "Más". */
const PARTES = [
  { a: '/panel', nombre: 'Hoy' }, { a: '/panel/pedidos', nombre: 'Ventas' }, { a: '/panel/citas', nombre: 'Citas' }, { a: '/panel/prendas', nombre: 'Stock' }, { a: '/panel/clientas', nombre: 'Clientas' },
  { a: '/panel/finanzas', nombre: 'Finanzas', administra: true }, { a: '/panel/caja', nombre: 'Caja', administra: true }, { a: '/panel/mas', nombre: 'Más' },
] as const;
const BARRA = [['/panel', 'Hoy', IconoHoy], ['/panel/pedidos', 'Ventas', IconoVentas], ['/panel/vender', 'Vender', IconoVender], ['/panel/prendas', 'Stock', IconoStock], ['/panel/mas', 'Más', IconoMas]] as const;

/** En qué parte del menú se está. Las etiquetas, los viajes y los precios son del stock; lo que no tiene lugar propio está en "Más". */
function parteDe(pathname: string, partes: readonly string[]): string | undefined {
  const ruta = pathname.replace(/\/$/, '').replace(/^\/panel\/(etiquetas|viajes|precios)$/, '/panel/prendas');
  return partes.find((a) => (a === '/panel' ? ruta === a : `${ruta}/`.startsWith(`${a}/`))) ?? (ruta === '/panel/vender' ? undefined : '/panel/mas');
}

function Marco({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const administra = useRouteLoaderData<typeof raiz>('root')?.rol === 'administradora';
  const [arriba, abajo] = [parteDe(pathname, PARTES.map((p) => p.a)), parteDe(pathname, BARRA.map(([a]) => a))];
  return (
    <div className="panel">
      <CambioDePagina ruta={pathname} />
      <a href="#contenido" className="saltar">Ir al contenido</a>
      <header className="panel-cabeza ancho">
        <Link to="/panel" className="panel-logo" aria-label="Panel de FRODA, inicio"><Monograma /></Link>
        <nav className="panel-partes" aria-label="Panel">{PARTES.filter((p) => !('administra' in p) || administra).map((p) => <Link key={p.a} to={p.a} aria-current={arriba === p.a ? 'page' : undefined} className="panel-parte">{p.nombre}</Link>)}</nav>
        <Link to="/panel/vender" className="boton principal panel-vender-ya">Vender</Link>
        <Link to="/" className="panel-tienda enlace">Ver la tienda</Link>
      </header>
      <main id="contenido" tabIndex={-1}>{children}</main>
      <nav className="panel-barra" aria-label="Partes del panel">
        {BARRA.map(([a, nombre, Icono]) => <Link key={a} to={a} aria-current={abajo === a ? 'page' : undefined} className={a === '/panel/vender' ? 'barra-vender' : undefined}><Icono />{nombre}</Link>)}
      </nav>
    </div>
  );
}
export default function Panel() {
  const vieja = useMatches().some((p) => quedoVieja(p.loaderData));
  return <Marco><div role="status" className="panel-corte">{vieja && <p className="aviso">Sin conexión: esto es lo último que vimos.</p>}</div><Outlet /></Marco>;
}
export function ErrorBoundary() { return <Marco><AlgoFallo error={useRouteError()} /></Marco>; }
