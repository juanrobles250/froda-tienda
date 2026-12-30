import { Link, useFetcher, type FetcherWithComponents } from 'react-router';
import { mostrarPrecio, sumar } from '../dominio/dinero.ts';
import { disponibilidad, nombreTalle, type Prenda } from '../dominio/prenda.ts';
import { sinViuda } from '../dominio/texto.ts';
import { Vacio } from '../presentacion/componentes/escena.tsx';
import { FotoPrenda } from '../presentacion/componentes/foto.tsx';
import { sinPerderLoEscrito, quedoVieja } from '../presentacion/sin-conexion.ts';
import { siYaEntro, visitaDe } from '../visita.server.ts';
import type { Route } from './+types/bolsa';
import { cambiarBolsa, type Respuesta } from './bolsa.server.ts';

export async function loader({ context }: Route.LoaderArgs) {
  await siYaEntro(context);
  const { servicios: s, bolsa } = visitaDe(context);
  const lineas = new Map((await s.inventario.lineas(bolsa)).map((l) => [l.talleId, l.prenda]));
  // Se respeta el orden en que las sumó. Lo que se borró del catálogo se saca en silencio de la cuenta, no de la vista.
  return { lineas: bolsa.flatMap((id) => (lineas.has(id) ? [{ talleId: id, prenda: lineas.get(id)! }] : [])) };
}

export const action = ({ request, context }: Route.ActionArgs) => cambiarBolsa(request, context);
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction());

export const meta: Route.MetaFunction = () => [{ title: 'Tu bolsa · FRODA' }];

export default function Bolsa({ loaderData, actionData }: Route.ComponentProps) {
  const quitar = useFetcher<typeof action>({ key: 'quitar' });
  const vieja = quedoVieja(loaderData);
  const sacada = quitar.data?.tipo === 'quitada' ? quitar.data : null;
  // Si se cortó justo después de sacarla, la lista todavía la trae.
  const lineas = loaderData.lineas.filter((l) => !vieja || l.talleId !== sacada?.talle);
  const comprables = lineas.filter((l) => estadoDe(l.prenda, l.talleId) === 'disponible');
  const total = sumar(comprables.map((l) => l.prenda.precio));
  const quitada = lineas.some((l) => l.talleId === sacada?.talle) ? null : sacada;
  const novedades = (
    <div role="status" className="deshacer">
      {[actionData, quitar.data].map((r, i) => r?.tipo === 'aviso' && <p key={i} className="error">{r.aviso}</p>)}
      {quitada && (
        <quitar.Form method="post" className="aviso deshacer-fila">
          <input type="hidden" name="accion" value="sumar" /><input type="hidden" name="talle" value={quitada.talle} />
          <p>Sacaste {quitada.nombre}.</p><button type="submit" className="texto-boton">Deshacer</button>
        </quitar.Form>
      )}
    </div>
  );
  if (!lineas.length) return (
    <Vacio titulo="Tu bolsa">
      <p>{quitada ? 'Tu bolsa quedó vacía.' : 'Todavía no sumaste prendas.'}</p>
      {novedades}
      <Link to="/prendas" className="boton principal">Ver la selección</Link>
    </Vacio>
  );
  return (
    <div className="pagina angosta">
      <h1 className="titulo">Tu bolsa</h1>
      {novedades}
      <ul className="bolsa-lista">{lineas.map((l) => <Linea key={l.talleId} {...l} quitar={quitar} />)}</ul>
      <div className="bolsa-pie">
        <p className="bolsa-total"><span>Total, sin envío</span><span className="precio">{mostrarPrecio(total)}</span></p>
        <p className="suave">La prenda se reserva cuando confirmás el pedido.</p>
        {comprables.length === lineas.length ? <Link to="/compra" prefetch="intent" className="boton principal ancho-total">Continuar con la compra</Link>
          : <p className="error">Para seguir, sacá lo que ya no está disponible.</p>}
      </div>
    </div>
  );
}

const estadoDe = (p: Prenda, talle: string) => {
  const t = p.talles.find((x) => x.id === talle);
  return t && t.libres > 0 ? 'disponible' : disponibilidad(p) === 'vendida' ? 'vendida' : 'reservada';
};

function Linea({ talleId, prenda: p, quitar }: { talleId: string; prenda: Prenda; quitar: FetcherWithComponents<Respuesta> }) {
  const saliendo = quitar.formData?.get('accion') === 'quitar' && quitar.formData.get('talle') === talleId;
  const estado = estadoDe(p, talleId);
  return (
    <li className={saliendo ? 'linea saliendo' : 'linea'}>
      <div className="linea-adentro">
        <Link to={`/prendas/${p.slug}`} tabIndex={-1} aria-hidden="true" className="linea-foto"><FotoPrenda foto={p.fotos[0] ?? null} prenda={p} lugar="chica" adorno /></Link>
        <div className="linea-datos">
          <h2 className="nombre-prenda"><Link to={`/prendas/${p.slug}`}>{sinViuda(p.nombre)}</Link></h2>
          <p className="suave">Talle {nombreTalle(p.talles.find((t) => t.id === talleId)?.nombre ?? null)}</p>
          {estado === 'disponible' ? <p className="precio">{mostrarPrecio(p.precio)}</p> : <p className="error">{estado === 'reservada' ? 'Se acaba de reservar.' : 'Ya se vendió.'}</p>}
        </div>
        <quitar.Form method="post" className="linea-quitar">
          <input type="hidden" name="accion" value="quitar" /><input type="hidden" name="talle" value={talleId} />
          <button type="submit" className="texto-boton">Quitar<span className="oculto"> {p.nombre}</span></button>
        </quitar.Form>
      </div>
    </li>
  );
}
