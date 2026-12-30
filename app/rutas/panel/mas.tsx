import { Link, useRouteLoaderData } from 'react-router';
import { PLANILLAS } from '../../dominio/exportar.ts';
import type { loader as raiz } from '../../root.tsx';
import { quienEntra } from '../../visita.server.ts';
import type { Route } from './+types/mas';

export async function loader({ context }: Route.LoaderArgs) { return { administra: (await quienEntra(context, '/panel/mas')).rol === 'administradora' }; }
export const meta: Route.MetaFunction = () => [{ title: 'Más · Panel de FRODA' }];

const TODAS = [['/panel/citas', 'Citas', 'Quién viene al showroom, y los días y horarios'], ['/panel/clientas', 'Clientas', 'Sus cuentas, sus compras y cómo contactarlas'],
  ['/panel/etiquetas', 'Etiquetas', 'Para imprimir y leer al vender'], ['/panel/viajes', 'Viajes de compra', 'Qué se trajo de cada uno y cuánto queda'], ['/panel/arrepentimientos', 'Devoluciones', 'Las que se pidieron con el botón de arrepentimiento']] as const;
const ADMINISTRAN = [
  ['/panel/finanzas', 'Finanzas', 'Lo que entró, los gastos y lo invertido en prendas'], ['/panel/caja', 'Caja', 'Cuánto hay en cada medio, el cierre del día, retiros y aportes'], ['/panel/precios', 'Precios desde el costo', 'Para las que todavía no tienen'],
  ['/panel/medios', 'Medios de pago', 'Con qué cobran'], ['/panel/equipo', 'Equipo', 'Quién entra y qué puede hacer'], ['/panel/ajustes', 'Ajustes', 'Abrir la tienda, reservas, entregas, contacto y cambios'],
] as const;

export default function Mas({ loaderData: { administra } }: Route.ComponentProps) {
  const { abierta } = useRouteLoaderData<typeof raiz>('root')!;
  return (
    <div className="pagina panel-angosto">
      <h1 className="titulo">Más</h1>
      <ul className="partes-lista">
        {[...TODAS, ...(administra ? ADMINISTRAN : [])].map(([a, nombre, que]) => <li key={a}><Link to={a}><span className="fuerte">{nombre}</span><span className="suave">{que}</span></Link></li>)}
        <li><Link to="/"><span className="fuerte">Ver la tienda</span><span className="suave">{abierta ? 'Como la ven las clientas' : 'Cerrada al público: por ahora la ve solo el equipo'}</span></Link></li>
        <li><Link to="/cuenta"><span className="fuerte">Mi cuenta</span><span className="suave">Tu contraseña y salir</span></Link></li>
      </ul>
      {administra && (
        <section className="panel-seccion" aria-labelledby="m-planillas">
          <h2 id="m-planillas" className="subtitulo">Bajar una planilla</h2>
          <p className="suave">Se abren con Excel. Tienen datos de las clientas: guardalas en un lugar seguro.</p>
          <ul className="planillas">{Object.entries(PLANILLAS).map(([que, { nombre }]) => <li key={que}><a className="enlace" href={`/panel/planillas/${que}`} download>{nombre}</a></li>)}</ul>
        </section>
      )}
    </div>
  );
}
