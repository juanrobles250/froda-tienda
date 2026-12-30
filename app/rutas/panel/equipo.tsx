import { useEffect, useRef, useState } from 'react';
import { data, Form, Link, useNavigation } from 'react-router';
import type { Panel, PersonaDelEquipo } from '../../aplicacion/puertos-panel.ts';
import { esMail } from '../../dominio/contacto.ts';
import { huellaDe, nuevoCodigo, rutaDeClave } from '../../infraestructura/identidad.server.ts';
import { AvisoALaVista, Campo, Elegir, Opcion, useErrores } from '../../presentacion/componentes/campos.tsx';
import { abrirHoja, cerrarHoja, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirAdministradora, visitaDe } from '../../visita.server.ts';
import { idDe, textoDe } from './comun.server.ts';
import type { Route } from './+types/equipo';

export async function loader({ context }: Route.LoaderArgs) { return { equipo: await (await exigirAdministradora(context, '/panel/equipo')).equipo() }; }
type Respuesta = { tipo: 'hecho' } | { tipo: 'acceso'; id: string; enlace: string } | { tipo: 'errores'; errores: Record<string, string> } | { tipo: 'aviso'; aviso: string };

/** El enlace para que elija su contraseña (R43). Se arma acá y se dice una sola vez: la base guarda solo su huella. */
async function darAcceso(panel: Panel, sitio: string, id: string) {
  const codigo = nuevoCodigo();
  await panel.darAcceso(id, huellaDe(codigo));
  return data<Respuesta>({ tipo: 'acceso', id, enlace: `${sitio}/cuenta/${rutaDeClave(codigo)}?volver=/panel` });
}

export async function action({ context, request }: Route.ActionArgs) {
  const panel = await exigirAdministradora(context, '/panel/equipo');
  const { sitio } = visitaDe(context);
  const f = await request.formData();
  const t = (k: string) => String(f.get(k) ?? '').trim().slice(0, 200);
  const [id, nombre, mail, rol] = [t('id'), t('nombre'), t('mail'), t('rol') === 'administradora' ? 'administradora' as const : 'ventas' as const];
  try {
    if (t('accion') === 'sacar') { await panel.sacarPersona(idDe(id)); return data<Respuesta>({ tipo: 'hecho' }); }
    if (t('accion') === 'acceso') return await darAcceso(panel, sitio, idDe(id));
    const errores = { ...(nombre ? {} : { nombre: 'Escribí su nombre.' }), ...(id || esMail(mail) ? {} : { mail: 'Escribí el mail con el que va a entrar.' }) };
    if (Object.keys(errores).length) return data<Respuesta>({ tipo: 'errores', errores }, { status: 422 });
    const quien = await panel.guardarPersona(id ? { id: idDe(id), nombre, rol } : { mail, nombre, rol });
    // Quien ya tenía su contraseña entra con la que tiene.
    if (!id && !quien.entra) return await darAcceso(panel, sitio, quien.id);
  } catch (e) { return data<Respuesta>({ tipo: 'aviso', aviso: textoDe(e) }, { status: 409 }); }
  return data<Respuesta>({ tipo: 'hecho' });
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction());
export const meta: Route.MetaFunction = () => [{ title: 'Equipo · Panel de FRODA' }];

const ROL = { administradora: ['Administra', 'Todo: también finanzas, caja, equipo y ajustes.'], ventas: ['Ventas', 'Stock, ventas y clientas.'] } as const;

export default function Equipo({ loaderData: { equipo }, actionData: r }: Route.ComponentProps) {
  const [quien, setQuien] = useState<PersonaDelEquipo | null>(null);
  const [vez, setVez] = useState(0);
  const editar = (p: PersonaDelEquipo | null) => { setQuien(p); setVez((n) => n + 1); };
  const dado = r?.tipo === 'acceso' ? equipo.find((p) => p.id === r.id) : undefined;
  return (
    <div className="pagina panel-angosto">
      <p><Link className="texto-boton" to="/panel/mas">Volver</Link></p>
      <h1 className="titulo">Equipo</h1>
      <p className="suave">Cada persona entra con su mail y una contraseña que elige ella. En cada venta queda anotado quién la cargó.</p>
      <ul className="equipo">
        {equipo.map((p) => (
          <li key={p.id}>
            <p><span className="fuerte">{p.nombre}{p.yo && ' (vos)'}</span><span className="suave">{p.mail}</span><span className="suave">{ROL[p.rol][0]}{!p.entra && '. Todavía no eligió su contraseña'}</span></p>
            <button type="button" className="texto-boton" aria-haspopup="dialog" onClick={() => editar(p)}>Cambiar<span className="oculto"> a {p.nombre}</span></button>
          </li>
        ))}
      </ul>
      <p><button type="button" className="boton secundario" aria-haspopup="dialog" onClick={() => editar(null)}>Sumar a alguien</button></p>
      <Persona key={vez} vez={vez} quien={quien} r={r} />
      {r?.tipo === 'acceso' && dado && <Acceso key={r.enlace} enlace={r.enlace} nombre={dado.nombre} />}
    </div>
  );
}

/** Cada vez que se abre es una hoja nueva, sin lo que quedó escrito en la anterior. Por eso se abre ella, cuando ya está puesta. */
function Persona({ quien, vez, r: respuesta }: { quien: PersonaDelEquipo | null; vez: number; r: Route.ComponentProps['actionData'] }) {
  const [alAbrir] = useState(respuesta);
  const r = respuesta === alAbrir ? undefined : respuesta; // Lo que se contestó antes de abrirla era de otra persona.
  const form = useRef<HTMLFormElement>(null);
  const guardando = useNavigation().state !== 'idle';
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  useEffect(() => { if (vez) abrirHoja('persona'); }, [vez]);
  useEffect(() => { if (r?.tipo === 'hecho' || r?.tipo === 'acceso') cerrarHoja('persona'); }, [r]);
  const titulo = quien?.nombre ?? 'Sumar a alguien';
  return (
    <Hoja id="persona" borde="inferior" nombre={quien ? `Cambiar a ${quien.nombre}` : titulo} clase="sumada">
      <div className="hoja-cabeza"><p className="hoja-titulo">{titulo}</p></div>
      <Form ref={form} method="post" className="grupo" noValidate onChange={alCorregir}>
        {quien ? <input type="hidden" name="id" value={quien.id} /> : <Campo nombre="mail" rotulo="Mail" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={200} error={e.mail} ayuda="Con el que va a entrar. Después te damos un enlace para que elija su contraseña." />}
        <Campo nombre="nombre" rotulo="Nombre" defaultValue={quien?.nombre} maxLength={60} autoComplete="off" error={e.nombre} ayuda="Como aparece en las ventas que carga." />
        <Elegir titulo="Qué puede hacer">{(['ventas', 'administradora'] as const).map((x) => <Opcion key={x} nombre="rol" valor={x} titulo={ROL[x][0]} defaultChecked={(quien?.rol ?? 'ventas') === x}>{ROL[x][1]}</Opcion>)}</Elegir>
        {r?.tipo === 'aviso' && <AvisoALaVista por={r} clase="error">{r.aviso}</AvisoALaVista>}
        <div className="sumada-botones"><button type="submit" className="boton principal" aria-busy={guardando}>{quien ? 'Guardar' : 'Sumarla'}</button><button className="boton secundario" {...cierra('persona')}>Volver</button></div>
        {quien && (
          <div className="persona-mas">
            <p><button type="submit" name="accion" value="acceso" className="texto-boton">{quien.entra ? 'Darle un enlace para otra contraseña' : 'Darle un enlace para entrar'}</button></p>
            {!quien.yo && <p><button type="submit" name="accion" value="sacar" className="texto-boton" onClick={(x) => { if (!confirm(`¿Sacar a ${quien.nombre} del equipo? Deja de entrar al panel; lo que cargó queda.`)) x.preventDefault(); }}>Sacarla del equipo</button></p>}
          </div>
        )}
      </Form>
    </Hoja>
  );
}

/** El enlace, una sola vez. Se comparte con lo que ofrezca el teléfono, que incluye WhatsApp; si no ofrece nada, se copia. */
function Acceso({ enlace, nombre }: { enlace: string; nombre: string }) {
  const [comparte, setComparte] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const caja = useRef<HTMLParagraphElement>(null);
  useEffect(() => { setComparte(typeof navigator.share === 'function'); abrirHoja('acceso'); }, []);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(enlace); setCopiado(true); } catch { getSelection()?.selectAllChildren(caja.current!); }
  };
  const compartir = () => navigator.share({ text: `Hola, ${nombre}. Con este enlace elegís tu contraseña y entrás al panel de FRODA. Sirve una sola vez y vence en tres días.`, url: enlace }).catch(() => { /* Cerró la lista sin elegir a quién. */ });
  return (
    <Hoja id="acceso" borde="inferior" nombre={`El enlace de ${nombre}`} clase="sumada">
      <div className="hoja-cabeza"><p className="hoja-titulo">El enlace de {nombre}</p></div>
      <p>Mandáselo solo a esa persona: con él elige su contraseña y entra al panel. Sirve una sola vez y vence en tres días.</p>
      <p ref={caja} className="aviso enlace-dado">{enlace}</p>
      <p className="suave">Al cerrar esto no se vuelve a mostrar. Si se pierde, le das otro.</p>
      <div className="sumada-botones">
        {comparte && <button type="button" className="boton principal" onClick={() => void compartir()}>Compartirlo</button>}
        <button type="button" className={`boton ${comparte ? 'secundario' : 'principal'}`} onClick={() => void copiar()}>{copiado ? 'Copiado' : 'Copiar el enlace'}</button>
        <button className="texto-boton" {...cierra('acceso')}>Listo</button>
      </div>
      <span role="status" className="oculto">{copiado && 'Enlace copiado'}</span>
    </Hoja>
  );
}
