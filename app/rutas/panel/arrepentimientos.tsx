import { data, Form, Link, useNavigation } from 'react-router';
import { telefonoWhatsApp } from '../../dominio/contacto.ts';
import { enlaceWhatsApp } from '../../dominio/pedido.ts';
import { fechaYHora } from '../../dominio/plazo.ts';
import { saludo } from '../../dominio/texto.ts';
import type { Arrepentimiento } from '../../aplicacion/puertos-panel.ts';
import { AvisoALaVista } from '../../presentacion/componentes/campos.tsx';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirPanel } from '../../visita.server.ts';
import { idDe, textoDe } from './comun.server.ts';
import type { Route } from './+types/arrepentimientos';

export async function loader({ context }: Route.LoaderArgs) { return { lista: await (await exigirPanel(context, '/panel/arrepentimientos')).arrepentimientos() }; }
export async function action({ context, request }: Route.ActionArgs) {
  const panel = await exigirPanel(context, '/panel/arrepentimientos');
  try { await panel.resolverArrepentimiento(idDe(String((await request.formData()).get('id')))); } catch (e) { return data({ aviso: textoDe(e) }, { status: 409 }); }
  return data({ aviso: '' });
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction());
export const meta: Route.MetaFunction = () => [{ title: 'Devoluciones · Panel de FRODA' }];

/** El formulario lo puede mandar cualquiera, con cualquier número de pedido. */
function queNoCoincide(r: Arrepentimiento): string {
  if (r.pedido && !r.pedidoId) return 'No hay ningún pedido con ese número.';
  const [mail, telefono] = [r.mismoMail === false, r.mismoTelefono === false];
  if (!mail && !telefono) return '';
  return `${mail && telefono ? 'Ni el mail ni el teléfono son los' : mail ? 'El mail no es el' : 'El teléfono no es el'} del pedido. Antes de devolver nada, confirmalo con la clienta desde la venta.`;
}

export default function Arrepentimientos({ loaderData: { lista }, actionData }: Route.ComponentProps) {
  const guardando = useNavigation().formData?.get('id');
  return (
    <div className="pagina panel-angosto">
      <p><Link className="texto-boton" to="/panel/mas">Volver</Link></p>
      <h1 className="titulo">Devoluciones</h1>
      <p className="suave">Las que se pidieron con el botón de arrepentimiento.</p>
      {actionData?.aviso && <AvisoALaVista por={actionData} clase="error">{actionData.aviso}</AvisoALaVista>}
      {lista.length === 0 && <p className="panel-vacio">No hay ninguna.</p>}
      <ul className="panel-lista">
        {lista.map((r) => {
          const wa = r.mismoTelefono === false ? null : telefonoWhatsApp(r.telefono);
          const ojo = !r.resueltoEn && queNoCoincide(r);
          return (
            <li key={r.id} className="devolucion">
              <h2 className="nombre-prenda">{r.nombre}</h2>
              <p className="suave"><Datos de={[r.codigo, fechaYHora(r.creadoEn), r.pedido && (/^\d/.test(r.pedido) ? `Pedido ${r.pedido}` : r.pedido)]} /></p>
              <p className="renglones">{r.telefono}{`\n${r.mail}`}</p>
              {r.detalle && <p className="renglones">{r.detalle}</p>}
              {ojo && <p className="error">{ojo}</p>}
              {r.resueltoEn ? <p className="fuerte">Resuelta el {fechaYHora(r.resueltoEn)}</p> : (
                <div className="devolucion-botones">
                  {r.pedidoId && <Link className="boton secundario chico" to={`/panel/pedidos/${r.pedidoId}`}>Ver la venta</Link>}
                  {wa && <a className="boton secundario chico" href={enlaceWhatsApp(wa, `${saludo(r.nombre)} Te escribimos de FRODA por la devolución ${r.codigo}.`)}>WhatsApp</a>}
                  <Form method="post"><button type="submit" name="id" value={r.id} className="boton principal chico" aria-busy={guardando === r.id}>Marcar como resuelta</button></Form>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
