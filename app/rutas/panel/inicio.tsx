import { Link } from 'react-router';
import type { Venta } from '../../aplicacion/puertos-panel.ts';
import { copiaAtrasada } from '../../dominio/copia.ts';
import { mostrarPlata, mostrarPrecio } from '../../dominio/dinero.ts';
import { dia, diaDeLaSemana, fecha } from '../../dominio/plazo.ts';
import { useAlDia } from '../../presentacion/al-dia.ts';
import { RenglonDeCita } from '../../presentacion/componentes/renglon-de-cita.tsx';
import { RenglonDeVenta } from '../../presentacion/componentes/renglon-de-venta.tsx';
import { quienEntra, visitaDe } from '../../visita.server.ts';
import type { Route } from './+types/inicio';

export async function loader({ context }: Route.LoaderArgs) {
  const { panel, rol } = await quienEntra(context);
  const [h, caja] = await Promise.all([panel.hoy(), rol === 'administradora' ? panel.caja(1) : null]);
  const junto = (k: 'entro' | 'salio' | 'hay') => caja?.medios.reduce((n, m) => n + m[k], 0) ?? 0;
  const sinCopia = rol === 'administradora' && !!visitaDe(context).servicios.copiaDelDia && copiaAtrasada(h.ultimaCopia, h.desde, Date.now());
  return { h, sinCopia, caja: caja && { entro: junto('entro'), salio: junto('salio'), hay: junto('hay') }, ahora: Date.now(), dePrueba: !!visitaDe(context).servicios.prueba };
}
export const meta: Route.MetaFunction = () => [{ title: 'Hoy · Panel de FRODA' }];

const A_LA_VISTA = 5;
const enTotal = (l: Venta[]) => Math.abs(l.reduce((n, v) => n + (v.saldo ?? 0), 0));

export default function Hoy({ loaderData: d }: Route.ComponentProps) {
  const { h, caja, ahora } = d;
  useAlDia();
  const prendas = h.ventas.reduce((n, v) => n + v.prendas.filter((p) => !p.devuelta).length, 0);
  const tareas = [
    { n: h.pagado, uno: 'venta para preparar', varios: 'ventas para preparar', a: '/panel/pedidos?ver=preparar' },
    { n: h.preparado, uno: 'preparada, para entregar', varios: 'preparadas, para entregar', a: '/panel/pedidos?ver=preparar' },
    { n: h.enCamino, uno: 'en camino o lista para retirar', varios: 'en camino o listas para retirar', a: '/panel/pedidos?ver=camino' },
    { n: h.reservado, uno: 'reserva sin terminar de pagar', varios: 'reservas sin terminar de pagar', a: '/panel/pedidos?ver=reservas' },
    { n: h.arrepentimientos, uno: 'devolución por resolver', varios: 'devoluciones por resolver', a: '/panel/arrepentimientos' },
    { n: h.citasPorVenir, uno: 'cita por venir', varios: 'citas por venir', a: '/panel/citas' },
    { n: h.borradores, uno: 'prenda sin publicar', varios: 'prendas sin publicar', a: '/panel/prendas?ver=resumen#por-completar' },
  ].filter((t) => t.n > 0);
  return (
    <div className="pagina panel-angosto panel-ancho panel-hoy">
      <h1 className="titulo">Hoy</h1>
      <p className="suave">{diaDeLaSemana(h.dia)} {dia(h.dia)}</p>
      {d.sinCopia && <p className="aviso">{h.ultimaCopia ? `La última copia de seguridad es del ${fecha(h.ultimaCopia)}.` : 'Todavía no se guardó ninguna copia de seguridad.'} Avisale a quien cuida el sistema.</p>}
      {/* En la computadora, lo que hay que hacer va de un lado y las ventas del otro. En el celular se leen en este orden. */}
      <div className="hoy-dos"><div>
      <dl className="numeros">
        <div className="numero-principal"><dt>Vendido hoy</dt><dd>{mostrarPrecio(h.vendido)}</dd><dd className="suave">{h.ventas.length === 0 ? 'Todavía no hay ventas' : <>{h.ventas.length === 1 ? '1 venta' : `${h.ventas.length} ventas`}&nbsp;· {prendas === 1 ? '1 prenda' : `${prendas} prendas`}</>}</dd></div>
        {caja && <><div><dt>Entró</dt><dd>{mostrarPrecio(caja.entro)}</dd></div><div><dt>Salió</dt><dd>{mostrarPrecio(caja.salio)}</dd></div><div><dt><Link to="/panel/caja">En caja</Link></dt><dd>{mostrarPlata(caja.hay)}</dd></div></>}
      </dl>

      {h.citas.length > 0 && (
        <section aria-labelledby="h-citas">
          <div className="lista-cabeza"><h2 id="h-citas" className="subtitulo">Citas de hoy</h2><Link className="texto-boton" to="/panel/citas">Ver la agenda</Link></div>
          <ul className="panel-lista">{h.citas.map((c) => <RenglonDeCita key={c.id} c={c} ahora={ahora} />)}</ul>
        </section>
      )}

      <section aria-labelledby="h-tareas">
        <h2 id="h-tareas" className="subtitulo">Para hacer</h2>
        {tareas.length ? <ul className="tareas">{tareas.map((t) => <li key={t.uno}><Link to={t.a}><span className="tarea-n">{t.n}</span><span>{t.n === 1 ? t.uno : t.varios}</span></Link></li>)}</ul> : <p className="suave">No hay nada pendiente.</p>}
      </section>
      </div><div>
      <Lista id="h-cobrar" titulo="Por cobrar" total={mostrarPrecio(enTotal(h.porCobrar))} ventas={h.porCobrar} ahora={ahora} todas="/panel/pedidos?ver=deben" cuentas />
      <Lista id="h-favor" titulo="A favor de clientas" total={mostrarPrecio(enTotal(h.aFavor))} ventas={h.aFavor} ahora={ahora} cuentas={h.porCobrar.length === 0} />
      <Lista id="h-ventas" titulo="Ventas de hoy" ventas={h.ventas} ahora={ahora} todas="/panel/pedidos" />
      <Lista id="h-cambios" titulo="Con cambio vigente" ventas={h.cambios} ahora={ahora} todas="/panel/pedidos?ver=cambio" conCambio />
      </div></div>
      {d.dePrueba && <p className="aviso"><span className="fuerte">Tienda de prueba.</span> Los mails a las clientas no salen: <Link className="enlace" to="/prueba/correo">leelos acá</Link>.</p>}
    </div>
  );
}

function Lista({ id, titulo, total, ventas, ahora, todas, conCambio, cuentas }: { id: string; titulo: string; total?: string; ventas: Venta[]; ahora: number; todas?: string; conCambio?: boolean; cuentas?: boolean }) {
  if (!ventas.length) return null;
  return (
    <section aria-labelledby={id}>
      <div className="lista-cabeza"><h2 id={id} className="subtitulo">{titulo}</h2>{total && <span className="precio">{total}</span>}</div>
      <ul className="panel-lista">{ventas.slice(0, A_LA_VISTA).map((v) => <RenglonDeVenta key={v.id} v={v} ahora={ahora} nivel="h3" conCambio={!!conCambio} />)}</ul>
      {ventas.length > A_LA_VISTA && !todas && <p className="suave">Y {ventas.length - A_LA_VISTA} más.</p>}
      <p className="lista-mas">
        {ventas.length > A_LA_VISTA && todas && <Link className="texto-boton" to={todas}>Ver las {ventas.length}</Link>}
        {cuentas && <Link className="texto-boton" to="/panel/clientas?ver=cuentas">Ver por clienta</Link>}
      </p>
    </section>
  );
}
