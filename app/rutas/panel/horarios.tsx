import { useId, useRef, useState, type ReactNode } from 'react';
import { data, Link, replace, useNavigation, useSubmit } from 'react-router';
import { leerAgenda, type AgendaEscrita } from '../../aplicacion/leer-cita.ts';
import { juntar, SEMANA, turnos } from '../../dominio/cita.ts';
import { duracion, hoy } from '../../dominio/plazo.ts';
import { enLista } from '../../dominio/texto.ts';
import { AlGuardar, Campo, useErrores } from '../../presentacion/componentes/campos.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirPanel } from '../../visita.server.ts';
import { avisoDe } from './comun.server.ts';
import type { Route } from './+types/horarios';

export async function loader({ context, request }: Route.LoaderArgs) {
  const agenda = await (await exigirPanel(context, '/panel/citas/horarios')).agenda();
  return { agenda, vez: new URL(request.url).searchParams.get('guardada') ?? '', dia: hoy(Date.now()) };
}
const texto = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 40) : '');
const lista = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 60).map((x) => (x ?? {}) as Record<string, unknown>);
const leido = (x: Record<string, unknown>): AgendaEscrita => ({
  version: texto(x.version), minutos: texto(x.minutos), lugares: texto(x.lugares), antesHoras: texto(x.antesHoras), dias: texto(x.dias),
  horarios: lista(x.horarios).map((h) => ({ llave: texto(h.llave), dias: (Array.isArray(h.dias) ? h.dias : []).slice(0, 7).map(texto), desde: texto(h.desde), hasta: texto(h.hasta) })),
  especiales: lista(x.especiales).map((h) => ({ llave: texto(h.llave), dia: texto(h.dia), cerrado: h.cerrado === true, desde: texto(h.desde), hasta: texto(h.hasta) })),
});
type Respuesta = { tipo: 'errores'; errores: Record<string, string> } | ReturnType<typeof avisoDe>;
export async function action({ context, request }: Route.ActionArgs) {
  const panel = await exigirPanel(context, '/panel/citas/horarios');
  const r = leerAgenda(leido(((await request.json()) ?? {}) as Record<string, unknown>), hoy(Date.now()));
  if ('errores' in r) return data<Respuesta>({ tipo: 'errores', errores: r.errores }, { status: 422 });
  try { await panel.guardarAgenda(r.agenda); } catch (e) { return data<Respuesta>(avisoDe(e), { status: 409 }); }
  return replace(`/panel/citas/horarios?guardada=${Date.now().toString(36)}`);
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos guardar. Revisá tu conexión y probá de nuevo: lo que escribiste sigue acá.');
export const meta: Route.MetaFunction = () => [{ title: 'Días y horarios · Panel de FRODA' }];

export default function Horarios({ loaderData: d, actionData }: Route.ComponentProps) { return <Formulario key={d.vez} d={d} r={actionData} />; }

type Horario = AgendaEscrita['horarios'][number];
type Especial = AgendaEscrita['especiales'][number];
const DURACIONES = [15, 20, 30, 45, 60, 90, 120];

function Formulario({ d: { agenda: a, vez, dia }, r }: { d: Route.ComponentProps['loaderData']; r: Route.ComponentProps['actionData'] }) {
  const mandar = useSubmit();
  const guardando = useNavigation().state !== 'idle';
  const form = useRef<HTMLFormElement>(null);
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  const proxima = useRef(0);
  const nueva = () => `n${proxima.current++}`;
  const [sucia, setSucia] = useState(false);
  const [v, setV] = useState({ minutos: String(a.minutos ?? ''), lugares: String(a.lugares), antesHoras: String(a.antesHoras), dias: String(a.dias) });
  const [horarios, setHorarios] = useState<Horario[]>(() => juntar(a.semana).map((h, i) => ({ llave: `h${i}`, dias: h.dias.map(String), desde: h.desde, hasta: h.hasta })));
  const [especiales, setEspeciales] = useState<Especial[]>(() => a.especiales.map((x, i) => ({ llave: `e${i}`, dia: x.dia, cerrado: x.desde === null, desde: x.desde ?? '', hasta: x.hasta ?? '' })));
  const poner = (c: Partial<typeof v>) => { setSucia(true); setV((x) => ({ ...x, ...c })); };
  const unHorario = (llave: string, c: Partial<Horario>) => { setSucia(true); setHorarios((l) => l.map((h) => (h.llave === llave ? { ...h, ...c } : h))); };
  const unEspecial = (llave: string, c: Partial<Especial>) => { setSucia(true); setEspeciales((l) => l.map((h) => (h.llave === llave ? { ...h, ...c } : h))); };
  // Una tarjeta que se sumó y quedó en blanco no cuenta.
  const escrita = (): AgendaEscrita => ({ version: a.version, ...v, horarios: horarios.filter((h) => h.dias.length || h.desde || h.hasta), especiales: especiales.filter((x) => x.dia || x.desde || x.hasta) });
  const minutos = Number(v.minutos);

  return (
    <div className="pagina panel-angosto">
      <p><Link className="texto-boton" to="/panel/citas">Volver a las citas</Link></p>
      <h1 className="titulo">Días y horarios</h1>
      <p className="suave">La tienda ofrece los horarios que queden libres. Cambiarlos no mueve las citas que ya están.</p>
      <form id="f-horarios" ref={form} noValidate onChange={alCorregir} onSubmit={(x) => { x.preventDefault(); void mandar(JSON.parse(JSON.stringify(escrita())), { method: 'post', encType: 'application/json' }); }}>
        <section className="panel-seccion" aria-labelledby="a-cita">
          <h2 id="a-cita" className="subtitulo">Cada cita</h2>
          <div className="panel-dos">
            <Campo como="select" nombre="minutos" rotulo="Cuánto dura" value={v.minutos} onChange={(x) => poner({ minutos: x.currentTarget.value })} error={e.minutos}>
              <option value="">Elegí</option>
              {[...new Set([...DURACIONES, ...(a.minutos ? [a.minutos] : [])])].sort((x, y) => x - y).map((m) => <option key={m} value={m}>{duracion(m)}</option>)}
            </Campo>
            <Campo nombre="lugares" rotulo="Clientas a la vez" inputMode="numeric" maxLength={2} value={v.lugares} onChange={(x) => poner({ lugares: x.currentTarget.value })} error={e.lugares} />
          </div>
        </section>

        <section className="panel-seccion" aria-labelledby="a-semana">
          <h2 id="a-semana" className="subtitulo">Todas las semanas</h2>
          {horarios.length === 0 && <p className="suave">Todavía no hay ninguno: la tienda no ofrece citas.</p>}
          <ul>
            {horarios.map((h, i) => (
              <Tarjeta key={h.llave} grupo={`horario-${h.llave}`} titulo={`Horario ${i + 1}`} error={e[`horario-${h.llave}`]} quitar={() => { setSucia(true); setHorarios((l) => l.filter((x) => x.llave !== h.llave)); }}>
                <div className="fichas semana">
                  {SEMANA.map((nombre, k) => {
                    const n = String(k + 1);
                    return <label key={n} className="ficha-op"><input type="checkbox" aria-label={nombre} checked={h.dias.includes(n)} onChange={(x) => unHorario(h.llave, { dias: x.currentTarget.checked ? [...h.dias, n] : h.dias.filter((o) => o !== n) })} /><span>{nombre.slice(0, 2)}</span></label>;
                  })}
                </div>
                <Rato de={h} minutos={minutos} cambiar={(c) => unHorario(h.llave, c)} />
              </Tarjeta>
            ))}
          </ul>
          <p><button type="button" className="boton secundario chico" onClick={() => setHorarios((l) => [...l, { llave: nueva(), dias: [], desde: '', hasta: '' }])}>Sumar un horario</button></p>
        </section>

        <section className="panel-seccion" aria-labelledby="a-dias">
          <h2 id="a-dias" className="subtitulo">Días distintos</h2>
          <p className="suave">Un feriado, un viaje de compra o un día con otro horario. Ese día vale esto y no lo de todas las semanas.</p>
          <ul>
            {especiales.map((x, i) => (
              <Tarjeta key={x.llave} grupo={`especial-${x.llave}`} titulo={`Día distinto ${i + 1}`} error={e[`especial-${x.llave}`]} quitar={() => { setSucia(true); setEspeciales((l) => l.filter((o) => o.llave !== x.llave)); }}>
                <Campo nombre={`dia-${x.llave}`} rotulo="Día" type="date" min={dia} value={x.dia} onChange={(o) => unEspecial(x.llave, { dia: o.currentTarget.value })} />
                <label className="medio-activo"><input type="checkbox" checked={x.cerrado} onChange={(o) => unEspecial(x.llave, { cerrado: o.currentTarget.checked })} /><span>Ese día no hay citas</span></label>
                {!x.cerrado && <Rato de={x} minutos={minutos} cambiar={(c) => unEspecial(x.llave, c)} />}
              </Tarjeta>
            ))}
          </ul>
          <p><button type="button" className="boton secundario chico" onClick={() => setEspeciales((l) => [...l, { llave: nueva(), dia: '', cerrado: true, desde: '', hasta: '' }])}>Sumar un día</button></p>
        </section>

        <section className="panel-seccion" aria-labelledby="a-pedir">
          <h2 id="a-pedir" className="subtitulo">Cuándo se puede pedir</h2>
          <div className="panel-dos">
            <Campo nombre="antesHoras" rotulo="Horas antes" inputMode="numeric" maxLength={3} value={v.antesHoras} onChange={(x) => poner({ antesHoras: x.currentTarget.value })} error={e.antesHoras} ayuda="Lo mínimo para avisarles a ustedes." />
            <Campo nombre="dias" rotulo="Días para adelante" inputMode="numeric" maxLength={3} value={v.dias} onChange={(x) => poner({ dias: x.currentTarget.value })} error={e.dias} ayuda="Hasta cuándo se ve la agenda." />
          </div>
        </section>
      </form>
      <div className="panel-guardar">
        <AlGuardar r={r} errores={e}>{sucia ? 'Hay cambios sin guardar.' : vez && <>Guardamos los horarios. <Link className="enlace" to="/cita">Verlos en la tienda</Link></>}</AlGuardar>
        <div className="panel-guardar-botones"><button type="submit" form="f-horarios" className="boton principal" aria-busy={guardando}>Guardar los horarios</button></div>
      </div>
    </div>
  );
}

/** Un horario o un día, con su error al pie. El foco va ahí si algo no cierra. */
function Tarjeta({ grupo, titulo, error, quitar, children }: { grupo: string; titulo: string; error?: string | undefined; quitar(): void; children: ReactNode }) {
  const id = useId();
  return (
    <li>
      <fieldset className="horario grupo" data-grupo={grupo} aria-describedby={error ? id : undefined} data-falla={error ? '' : undefined}>
        <legend className="oculto">{titulo}</legend>
        {children}
        {error && <p id={id} className="error">{error}</p>}
        <p><button type="button" className="texto-boton" onClick={quitar}>Quitar<span className="oculto"> el {titulo.toLowerCase()}</span></button></p>
      </fieldset>
    </li>
  );
}
/** Desde y hasta, y a la vista cuántas citas entran. */
function Rato({ de, minutos, cambiar }: { de: { llave: string; desde: string; hasta: string }; minutos: number; cambiar(c: { desde?: string; hasta?: string }): void }) {
  const entran = turnos(de.desde, de.hasta, minutos);
  return (
    <div>
      <div className="panel-dos">
        <Campo nombre={`desde-${de.llave}`} rotulo="Desde" type="time" value={de.desde} onChange={(x) => cambiar({ desde: x.currentTarget.value })} />
        <Campo nombre={`hasta-${de.llave}`} rotulo="Hasta" type="time" value={de.hasta} onChange={(x) => cambiar({ hasta: x.currentTarget.value })} />
      </div>
      {entran.length > 0 && <p className="suave horario-entran">{entran.length === 1 ? 'Entra una cita' : `Entran ${entran.length} citas`} por día: {enLista(entran)}.</p>}
    </div>
  );
}
