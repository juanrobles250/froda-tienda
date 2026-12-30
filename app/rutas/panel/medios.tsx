import { useRef, useState } from 'react';
import { data, Link, replace, useNavigation, useSubmit } from 'react-router';
import { AlGuardar, Campo, useErrores } from '../../presentacion/componentes/campos.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import type { Medio } from '../../aplicacion/puertos-panel.ts';
import { exigirAdministradora } from '../../visita.server.ts';
import { avisoDe } from './comun.server.ts';
import type { Route } from './+types/medios';

export async function loader({ context, request }: Route.LoaderArgs) {
  return { medios: await (await exigirAdministradora(context, '/panel/medios')).medios(), vez: new URL(request.url).searchParams.get('guardada') ?? '' };
}
type Respuesta = { tipo: 'errores'; errores: Record<string, string> } | ReturnType<typeof avisoDe>;
export async function action({ context, request }: Route.ActionArgs) {
  const panel = await exigirAdministradora(context, '/panel/medios');
  const x = ((await request.json()) ?? {}) as { medios?: unknown; vistos?: unknown };
  const lista = (l: unknown): object[] => (Array.isArray(l) ? l.slice(0, 60) : []);
  const medios = lista(x.medios).map((m: { id?: unknown; nombre?: unknown; activo?: unknown }) => ({ id: typeof m.id === 'string' && m.id ? m.id : null, nombre: String(m.nombre ?? '').trim().slice(0, 40), activo: m.activo !== false }));
  const errores = Object.fromEntries(medios.flatMap((m, i) => (m.nombre ? [] : [[`medio-${i}`, 'Escribí el nombre.']])));
  if (Object.keys(errores).length) return data<Respuesta>({ tipo: 'errores', errores }, { status: 422 });
  try { await panel.guardarMedios(medios, lista(x.vistos) as Medio[]); } catch (e) { return data<Respuesta>(avisoDe(e), { status: 409 }); }
  return replace(`/panel/medios?guardada=${Date.now().toString(36)}`);
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos guardar. Revisá tu conexión y probá de nuevo.');
export const meta: Route.MetaFunction = () => [{ title: 'Medios de pago · Panel de FRODA' }];

export default function Medios({ loaderData: { medios, vez }, actionData }: Route.ComponentProps) { return <Lista key={vez} medios={medios} vez={vez} r={actionData} />; }

function Lista({ medios, vez, r }: { medios: Route.ComponentProps['loaderData']['medios']; vez: string; r: Route.ComponentProps['actionData'] }) {
  const mandar = useSubmit();
  const guardando = useNavigation().state !== 'idle';
  const form = useRef<HTMLFormElement>(null);
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  const [vistos] = useState(medios); // Los que había al abrir la página: si la otra los cambió en el medio, no se pisan.
  const [lista, setLista] = useState(() => medios.map((m) => ({ ...m, llave: m.id })));
  const [sucia, setSucia] = useState(false);
  const proxima = useRef(0);
  const cambiar = (llave: string, c: { nombre?: string; activo?: boolean }) => { setSucia(true); setLista((l) => l.map((m) => (m.llave === llave ? { ...m, ...c } : m))); };
  return (
    <div className="pagina panel-angosto">
      <p><Link className="texto-boton" to="/panel/mas">Volver</Link></p>
      <h1 className="titulo">Medios de pago</h1>
      <p className="suave">Los dos primeros aparecen como botones al vender: conviene que sean los que más usan. El que no se ofrece más queda en las ventas que ya lo tienen.</p>
      <form id="f-medios" ref={form} noValidate onChange={alCorregir} onSubmit={(x) => { x.preventDefault(); void mandar({ vistos: vistos.map((m) => ({ ...m })), medios: lista.map(({ id, nombre, activo }) => ({ id, nombre, activo })) }, { method: 'post', encType: 'application/json' }); }}>
        <ul className="medios">
          {lista.map((m, i) => (
            <li key={m.llave}>
              <Campo nombre={`medio-${i}`} rotulo={m.web ? `Medio ${i + 1}, también en la web` : `Medio ${i + 1}`} value={m.nombre} onChange={(x) => cambiar(m.llave, { nombre: x.currentTarget.value })} maxLength={40} autoComplete="off" error={e[`medio-${i}`]} />
              <div className="medio-acciones">
                <label className="medio-activo"><input type="checkbox" checked={m.activo} disabled={!!m.web} onChange={(x) => cambiar(m.llave, { activo: x.currentTarget.checked })} /><span>Se ofrece</span></label>
                {i > 0 && <button type="button" className="texto-boton" onClick={() => { setSucia(true); setLista((l) => l.map((x, k) => (k === i - 1 ? l[i]! : k === i ? l[i - 1]! : x))); }}>Subir<span className="oculto"> {m.nombre}</span></button>}
                {!m.id && <button type="button" className="texto-boton" onClick={() => setLista((l) => l.filter((x) => x.llave !== m.llave))}>Quitar</button>}
              </div>
            </li>
          ))}
        </ul>
        <p><button type="button" className="boton secundario chico" onClick={() => { setSucia(true); setLista((l) => [...l, { llave: `n${proxima.current++}`, id: '', nombre: '', web: null, activo: true }]); }}>Sumar un medio</button></p>
      </form>
      <div className="panel-guardar">
        <AlGuardar r={r} errores={e}>{sucia ? 'Hay cambios sin guardar.' : vez && 'Guardamos los cambios.'}</AlGuardar>
        <div className="panel-guardar-botones"><button type="submit" form="f-medios" className="boton principal" aria-busy={guardando}>Guardar los medios</button></div>
      </div>
    </div>
  );
}
