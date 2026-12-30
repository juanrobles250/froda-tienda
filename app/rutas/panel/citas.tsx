import { Link } from 'react-router';
import type { Cita, VerCitas } from '../../aplicacion/puertos-panel.ts';
import { diaDe } from '../../dominio/cita.ts';
import { cualDia, hoy } from '../../dominio/plazo.ts';
import { useAlDia } from '../../presentacion/al-dia.ts';
import { RenglonDeCita } from '../../presentacion/componentes/renglon-de-cita.tsx';
import { Solapas } from '../../presentacion/componentes/solapas.tsx';
import { useDeAPocas } from '../../presentacion/de-a-pocas.ts';
import { exigirPanel } from '../../visita.server.ts';
import type { Route } from './+types/citas';

const VER: Record<VerCitas, string> = { proximas: 'Próximas', pasadas: 'Pasadas', canceladas: 'Canceladas' };
const NADA: Record<VerCitas, string> = { proximas: 'No hay citas por venir.', pasadas: 'Todavía no hubo citas.', canceladas: 'No se canceló ninguna.' };

export async function loader({ context, request }: Route.LoaderArgs) {
  const panel = await exigirPanel(context, '/panel/citas');
  const ver = (Object.keys(VER) as VerCitas[]).find((v) => v === new URL(request.url).searchParams.get('ver')) ?? 'proximas';
  const [citas, a] = await Promise.all([panel.citas(ver), panel.agenda()]);
  return { citas, ver, sinHorarios: a.minutos === null || !(a.semana.length || a.especiales.some((e) => e.desde)), ahora: Date.now() };
}
export const meta: Route.MetaFunction = () => [{ title: 'Citas · Panel de FRODA' }];

export default function Citas({ loaderData: d }: Route.ComponentProps) {
  const { citas, ver, sinHorarios, ahora } = d;
  useAlDia();
  const [cuantas, verMas] = useDeAPocas(40);
  const dias = new Map<string, Cita[]>();
  for (const c of citas.slice(0, cuantas)) { const k = diaDe(c.inicio); dias.set(k, [...(dias.get(k) ?? []), c]); }
  return (
    <div className="pagina panel-angosto">
      <h1 className="titulo">Citas</h1>
      {sinHorarios && <div className="aviso"><p className="fuerte">La tienda todavía no ofrece citas.</p><p>Cargá los días y los horarios en que atienden, y las clientas van a poder elegir.</p></div>}
      <p className="fila-botones"><Link className={sinHorarios ? 'boton secundario' : 'boton principal'} to="/panel/citas/nueva">Cargar una cita</Link><Link className={sinHorarios ? 'boton principal' : 'boton secundario'} to="/panel/citas/horarios">Días y horarios</Link></p>
      <Solapas nombre="Qué citas ver" actual={ver} opciones={Object.entries(VER).map(([valor, nombre]) => ({ valor, nombre, a: valor === 'proximas' ? '/panel/citas' : `?ver=${valor}` }))} />
      {citas.length === 0 && <p className="panel-vacio">{NADA[ver]}</p>}
      {[...dias].map(([dia, suyas]) => (
        <section key={dia} className="citas-dia" aria-labelledby={`d-${dia}`}>
          <h2 id={`d-${dia}`} className="subtitulo">{cualDia(dia, hoy(ahora))}</h2>
          <ul className="panel-lista">{suyas.map((c) => <RenglonDeCita key={c.id} c={c} ahora={ahora} />)}</ul>
        </section>
      ))}
      {citas.length > cuantas && <p className="elegir-mas"><button type="button" className="texto-boton" onClick={verMas}>Ver más citas</button></p>}
      {citas.length === 200 && cuantas >= 200 && <p className="suave panel-hallados">Se ven las últimas 200.</p>}
    </div>
  );
}
