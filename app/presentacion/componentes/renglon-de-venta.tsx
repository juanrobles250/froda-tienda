import { Link } from 'react-router';
import type { Venta } from '../../aplicacion/puertos-panel.ts';
import { mostrarPrecio } from '../../dominio/dinero.ts';
import { dia, hasta, hoy } from '../../dominio/plazo.ts';
import { enLista } from '../../dominio/texto.ts';
import { ESTADO_VENTA, NOMBRE_CANAL, plazoDeCambio } from '../../dominio/venta.ts';
import { Datos } from './datos.tsx';
import { FotoPrenda } from './foto.tsx';

/** Una venta en una lista: quién, cuánto, cómo está y qué se llevó. En la ficha de una clienta, en vez de repetir su nombre va el número. */
export function RenglonDeVenta({ v, ahora, nivel: Nivel = 'h2', conCambio = false, enSuFicha = false }: { v: Venta; ahora: number; nivel?: 'h2' | 'h3'; conCambio?: boolean; enSuFicha?: boolean }) {
  const quedan = v.prendas.filter((p) => !p.devuelta);
  const lleva = quedan.length ? quedan : v.prendas;
  const saldo = v.saldo ?? 0;
  const plazo = conCambio ? plazoDeCambio(v.cambioHasta, hoy(ahora)) : null;
  return (
    <li className="renglon">
      <FotoPrenda foto={lleva[0]?.foto ?? null} prenda={{ nombre: lleva[0]?.nombre ?? '', color: '' }} lugar="chica" adorno />
      <div>
        <div className="venta-cabeza"><Nivel><Link to={`/panel/pedidos/${v.id}`}>{enSuFicha ? `Venta ${v.numero}` : v.nombre || 'Sin clienta'}</Link></Nivel><span className="precio">{mostrarPrecio(v.total)}</span></div>
        <p><Datos de={[<><span className="fuerte">{plazo ?? ESTADO_VENTA[v.estado]}</span>{v.estado === 'reservado' && v.venceEn && ` hasta ${hasta(v.venceEn, ahora)}`}</>,
          saldo > 0 && (v.estado !== 'reservado' || !v.venceEn) && `Debe ${mostrarPrecio(saldo)}`, saldo < 0 && `A favor ${mostrarPrecio(-saldo)}`]} /></p>
        <p className="suave">{enLista(lleva.map((p) => p.nombre))}</p>
        <p className="suave"><Datos de={[!enSuFicha && v.numero, NOMBRE_CANAL[v.canal], dia(v.fecha, hoy(ahora))]} /></p>
      </div>
    </li>
  );
}
