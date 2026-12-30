import { Link } from 'react-router';
import type { Movimiento } from '../../aplicacion/puertos-panel.ts';
import { mostrarPrecio } from '../../dominio/dinero.ts';
import { NOMBRE_MOVIMIENTO } from '../../dominio/finanzas.ts';
import { cualDia } from '../../dominio/plazo.ts';
import { Datos } from './datos.tsx';

/** Lo que entró y salió, día por día y con el signo a la vista. Con `alTocar`, los gastos y los ingresos sueltos se abren. */
export function Movimientos({ lista, hoy, alTocar }: { lista: Movimiento[]; hoy: string; alTocar?: (m: Movimiento) => void }) {
  const que = (m: Movimiento) => {
    if (m.venta) return <>{NOMBRE_MOVIMIENTO[m.tipo]} de la <Link className="enlace" to={`/panel/pedidos/${m.venta.id}`}>venta {m.venta.numero}</Link>{m.venta.nombre && `, ${m.venta.nombre}`}</>;
    const nombre = m.detalle || NOMBRE_MOVIMIENTO[m.tipo];
    return alTocar && (m.tipo === 'gasto' || m.tipo === 'otro') ? <button type="button" className="enlace" aria-haspopup="dialog" onClick={() => alTocar(m)}>{nombre}</button> : nombre;
  };
  return [...new Set(lista.map((m) => m.fecha))].map((f) => (
    <section key={f} className="movimientos-dia" aria-label={cualDia(f, hoy)}>
      <h3 className="fuerte">{cualDia(f, hoy)}</h3>
      <ul className="movimientos">
        {lista.filter((m) => m.fecha === f).map((m) => (
          <li key={m.id}>
            <p><span>{que(m)}</span><span className="suave"><Datos de={[!m.venta && m.detalle && (m.categoria || NOMBRE_MOVIMIENTO[m.tipo]), m.medio, m.quien]} /></span></p>
            <p className="precio">{m.monto < 0 ? '−' : '+'}{'\u00A0'}{mostrarPrecio(Math.abs(m.monto))}</p>
          </li>
        ))}
      </ul>
    </section>
  ));
}
