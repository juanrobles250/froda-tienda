import { Form } from 'react-router';
import { mostrarPrecio } from '../../dominio/dinero.ts';
import { cierra, Hoja } from './hoja.tsx';

/** Pagar lo que debe con lo que tiene a favor. Dice cómo queda antes de anotarlo. Está en la cuenta de la clienta y en cada venta. */
export function UsarAFavor({ debe, aFavor, intento, guardando }: { debe: number; aFavor: number; intento: string; guardando: boolean }) {
  const va = Math.min(debe, aFavor);
  if (va <= 0) return null;
  return (
    <Hoja id="usar" borde="inferior" nombre="Usar lo que tiene a favor" clase="sumada">
      <div className="hoja-cabeza"><p className="hoja-titulo">Usar lo que tiene a favor</p></div>
      <Form method="post" className="grupo">
        <input type="hidden" name="intento" value={intento} /><input type="hidden" name="debe" value={debe} /><input type="hidden" name="aFavor" value={aFavor} />
        <dl className="cuentas">
          <div><dt>Debe</dt><dd className="precio">{mostrarPrecio(debe)}</dd></div>
          <div><dt>Usa</dt><dd className="precio">− {mostrarPrecio(va)}</dd></div>
          <div className="cuentas-total"><dt>{debe > va ? 'Sigue debiendo' : aFavor > va ? 'Le quedan a favor' : 'Queda'}</dt><dd className="precio">{debe > va || aFavor > va ? mostrarPrecio(Math.abs(debe - aFavor)) : 'Al día'}</dd></div>
        </dl>
        <p className="suave">No suma en la caja: esa plata ya había entrado.</p>
        <div className="sumada-botones"><button type="submit" name="accion" value="usar" className="boton principal" aria-busy={guardando}>Usarlo</button><button className="boton secundario" {...cierra('usar')}>Todavía no</button></div>
      </Form>
    </Hoja>
  );
}
