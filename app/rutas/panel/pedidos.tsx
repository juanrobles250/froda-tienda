import { Form, Link } from 'react-router';
import type { VerVentas } from '../../aplicacion/puertos-panel.ts';
import { useAlDia } from '../../presentacion/al-dia.ts';
import { RenglonDeVenta } from '../../presentacion/componentes/renglon-de-venta.tsx';
import { Solapas } from '../../presentacion/componentes/solapas.tsx';
import { useDeAPocas } from '../../presentacion/de-a-pocas.ts';
import { exigirPanel } from '../../visita.server.ts';
import { idDe } from './comun.server.ts';
import type { Route } from './+types/pedidos';

const VER: Record<VerVentas, string> = { todas: 'Todas', reservas: 'Reservadas', preparar: 'Para preparar', camino: 'En camino', deben: 'Deben', cambio: 'Con cambio', canceladas: 'Canceladas' };

export async function loader({ context, request }: Route.LoaderArgs) {
  const panel = await exigirPanel(context, '/panel/pedidos');
  const q = new URL(request.url).searchParams;
  const buscar = (q.get('buscar') ?? '').trim().slice(0, 60);
  const ver = (Object.keys(VER) as VerVentas[]).find((v) => v === q.get('ver')) ?? 'todas';
  const de = q.get('prenda');
  const prenda = de ? await panel.prenda(idDe(de)) : null;
  const ventas = await panel.ventas(prenda ? { prenda: prenda.id } : buscar ? { buscar } : { ver });
  return { ventas, buscar, ver: buscar || prenda ? '' : ver, prenda: prenda && { id: prenda.id, nombre: prenda.nombre }, ahora: Date.now() };
}
export const meta: Route.MetaFunction = () => [{ title: 'Ventas · Panel de FRODA' }];

export default function Ventas({ loaderData: { ventas, buscar, ver, prenda, ahora } }: Route.ComponentProps) {
  useAlDia();
  const [cuantas, verMas] = useDeAPocas(40);
  return (
    <div className="pagina panel-angosto">
      <h1 className="titulo">Ventas</h1>
      <Form className="panel-buscar" role="search"><label htmlFor="buscar" className="oculto">Buscar una venta</label><input id="buscar" name="buscar" type="search" className="entrada" placeholder="Número o nombre" defaultValue={buscar} key={buscar} maxLength={60} /><button type="submit" className="boton secundario">Buscar</button></Form>
      <Solapas nombre="Qué ventas ver" actual={ver} opciones={Object.entries(VER).map(([valor, nombre]) => ({ valor, nombre, a: valor === 'todas' ? '/panel/pedidos' : `?ver=${valor}` }))} />
      {buscar && <p className="suave panel-hallados">{ventas.length === 1 ? '1 venta' : `${ventas.length} ventas`} para «{buscar}». <Link className="enlace" to="/panel/pedidos">Ver todas</Link></p>}
      {prenda && <p className="suave panel-hallados">{ventas.length === 1 ? '1 venta' : `${ventas.length} ventas`} de <Link className="enlace" to={`/panel/prendas/${prenda.id}`}>{prenda.nombre}</Link>. <Link className="enlace" to="/panel/pedidos">Ver todas</Link></p>}
      {ventas.length === 0 && !buscar && <p className="panel-vacio">No hay ventas acá.</p>}
      <ul className="panel-lista">{ventas.slice(0, cuantas).map((v) => <RenglonDeVenta key={v.id} v={v} ahora={ahora} conCambio={ver === 'cambio'} />)}</ul>
      {ventas.length > cuantas && <p className="elegir-mas"><button type="button" className="texto-boton" onClick={verMas}>Ver más ventas</button></p>}
      {ventas.length === 200 && cuantas >= 200 && <p className="suave panel-hallados">Se ven las últimas 200. Para encontrar una anterior, buscala por número o nombre.</p>}
    </div>
  );
}
