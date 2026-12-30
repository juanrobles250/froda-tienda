import { useState, type PointerEvent } from 'react';
import { Link } from 'react-router';
import { montoCorto, mostrarPlata, mostrarPrecio } from '../../dominio/dinero.ts';
import { escala } from '../../dominio/finanzas.ts';
import { mes, mesCorto } from '../../dominio/plazo.ts';

interface Mes { mes: string; ingresos: number; gastos: number }

/** Lo que entró y los gastos de cada mes. Se lee pasando el dedo, y está entero en la tabla de abajo. */
export function GraficoDelAnio({ meses, actual }: { meses: Mes[]; actual: string }) {
  const [cual, setCual] = useState(actual);
  const [de, setDe] = useState(actual);
  if (de !== actual) { setDe(actual); setCual(actual); }
  const { tope, marcas } = escala(Math.max(...meses.map((m) => Math.max(m.ingresos, m.gastos))));
  const visto = meses.find((m) => m.mes === cual) ?? meses[0]!;
  const alto = (n: number) => ({ height: `${(n / tope) * 100}%` });
  const seguir = (e: PointerEvent<HTMLDivElement>) => {
    const c = e.currentTarget.getBoundingClientRect();
    setCual(meses[Math.min(meses.length - 1, Math.max(0, Math.floor(((e.clientX - c.left) / c.width) * meses.length)))]!.mes);
  };
  return (
    <figure className="anio">
      <figcaption className="anio-leido">
        <span className="fuerte">{mes(visto.mes).replace(/^./, (l) => l.toUpperCase())}</span>
        <span className="anio-clave"><i className="clave-ingresos" />Ingresos <span className="precio">{mostrarPrecio(visto.ingresos)}</span></span>
        <span className="anio-clave"><i className="clave-gastos" />Gastos <span className="precio">{mostrarPrecio(visto.gastos)}</span></span>
      </figcaption>
      <div className="anio-dibujo" aria-hidden="true">
        <div className="anio-escala">{marcas.map((m) => <span key={m} style={{ bottom: `${(m / tope) * 100}%` }}>{m ? montoCorto(m) : '0'}</span>)}</div>
        <div className="anio-barras" onPointerDown={seguir} onPointerMove={seguir} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setCual(actual); }}>
          {marcas.map((m) => <hr key={m} style={{ bottom: `${(m / tope) * 100}%` }} />)}
          {meses.map((m) => <div key={m.mes} className="anio-mes" data-visto={m.mes === cual ? '' : undefined}><i className="barra-ingresos" style={alto(m.ingresos)} /><i className="barra-gastos" style={alto(m.gastos)} /></div>)}
        </div>
        <div className="anio-nombres">{meses.map((m) => <span key={m.mes} data-visto={m.mes === cual ? '' : undefined}><b>{mesCorto(m.mes)[0]!.toUpperCase()}</b><b>{mesCorto(m.mes)}</b></span>)}</div>
      </div>
      <details className="mas-datos">
        <summary>Ver el año en una tabla</summary>
        <table className="tabla">
          <thead><tr><th scope="col">Mes</th><th scope="col">Ingresos</th><th scope="col">Gastos</th><th scope="col">Resultado</th></tr></thead>
          <tbody>{meses.map((m) => <tr key={m.mes} aria-current={m.mes === actual ? 'true' : undefined}><th scope="row"><Link to={`/panel/finanzas?mes=${m.mes}`} preventScrollReset>{mesCorto(m.mes)}</Link></th><td>{mostrarPrecio(m.ingresos)}</td><td>{mostrarPrecio(m.gastos)}</td><td>{mostrarPlata(m.ingresos - m.gastos)}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}
