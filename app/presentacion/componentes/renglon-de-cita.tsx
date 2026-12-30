import { Link } from 'react-router';
import type { Cita } from '../../aplicacion/puertos-panel.ts';
import { diaDe, termina } from '../../dominio/cita.ts';
import { cualDia, hora, hoy } from '../../dominio/plazo.ts';
import { NOMBRE_CANAL } from '../../dominio/venta.ts';
import { Datos } from './datos.tsx';

/** Cómo quedó: si se canceló o si vino. De una que falta, nada. */
export const comoQuedo = (c: Cita, ahora: number): string | null =>
  c.cancelo ? (c.cancelo === 'clienta' ? 'La canceló la clienta' : 'La cancelaron ustedes') : c.vino === true ? 'Vino' : c.vino === false ? 'No vino' : termina(c.inicio, c.minutos) <= ahora ? 'Falta anotar si vino' : null;

/** Una cita en una lista: a qué hora, quién y qué quiere probarse. Fuera de su día, dice también cuándo es. */
export function RenglonDeCita({ c, ahora, nivel: Nivel = 'h3', conDia = false }: { c: Cita; ahora: number; nivel?: 'h2' | 'h3'; conDia?: boolean }) {
  const quedo = comoQuedo(c, ahora);
  return (
    <li className="renglon de-cita">
      <span className="cita-h">{hora(c.inicio)}</span>
      <div>
        <Nivel><Link to={`/panel/citas/${c.id}`}>{conDia ? cualDia(diaDe(c.inicio), hoy(ahora)) : c.nombre}</Link></Nivel>
        {quedo && <p className="fuerte">{quedo}</p>}
        {(c.prenda || c.mensaje) && <p className="suave">{c.prenda ? `Para probarse: ${c.prenda.nombre}` : c.mensaje}</p>}
        <p className="suave"><Datos de={[!conDia && c.telefono, NOMBRE_CANAL[c.canal]]} /></p>
      </div>
    </li>
  );
}
