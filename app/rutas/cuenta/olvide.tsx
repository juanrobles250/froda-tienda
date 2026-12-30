import { data, Form, Link, useNavigation } from 'react-router';
import { esMail } from '../../dominio/contacto.ts';
import { Campo } from '../../presentacion/componentes/campos.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { anotar } from '../../infraestructura/anotar.server.ts';
import { visitaDe } from '../../visita.server.ts';
import type { Route } from './+types/olvide';
import { campo, exigirMails, frenarEnlace, type Respuesta } from './comun.server.ts';
import { RevisaElMail } from './crear.tsx';

export function loader({ context }: Route.LoaderArgs) { const { conMails, prueba } = visitaDe(context).servicios; return { conMails, dePrueba: !!prueba }; }

export async function action({ context, request }: Route.ActionArgs) {
  const v = visitaDe(context);
  exigirMails(v);
  const mail = campo(await request.formData(), 'mail').trim();
  if (!esMail(mail)) return data<Respuesta>({ tipo: 'errores', errores: { mail: 'Escribí tu mail.' } }, { status: 422 });
  const freno = await frenarEnlace(v, mail);
  if ('aviso' in freno) return data<Respuesta>({ tipo: 'aviso', aviso: freno.aviso }, { status: 429 });
  // No se espera a que termine: si tardara distinto cuando la cuenta existe, el tiempo la delataría.
  if (freno.mandar) void v.servicios.identidad.pedirRecupero(mail, (r) => `${v.sitio}/cuenta/${r}`).catch((e: unknown) => anotar('recupero', e));
  return data<Respuesta>({ tipo: 'listo', mail });
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos mandarlo. Revisá tu conexión y probá de nuevo.');

export const meta: Route.MetaFunction = () => [{ title: 'Elegir otra contraseña · FRODA' }];

export default function Olvide({ loaderData: { conMails, dePrueba }, actionData }: Route.ComponentProps) {
  const esperando = useNavigation().state !== 'idle';
  if (!conMails) return (
    <div className="pagina angosta formulario">
      <h1 className="titulo">Elegí otra contraseña</h1>
      <p>Pedile un enlace nuevo a quien administra la tienda: lo saca del panel, en Equipo. Al abrirlo elegís otra y entrás.</p>
      <p><Link className="boton secundario" to="/cuenta/entrar">Volver</Link></p>
    </div>
  );
  if (actionData?.tipo === 'listo') return <RevisaElMail titulo="Revisá tu mail" texto={`Si hay una cuenta con ${actionData.mail}, te mandamos un enlace para elegir otra contraseña.`} dePrueba={dePrueba} />;
  return (
    <div className="pagina angosta formulario">
      <h1 className="titulo">Elegí otra contraseña</h1>
      <p>Escribí tu mail y te mandamos un enlace.</p>
      <Form method="post" noValidate className="grupo">
        <Campo nombre="mail" rotulo="Mail" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={200} error={actionData?.tipo === 'errores' ? actionData.errores.mail : undefined} />
        {actionData?.tipo === 'aviso' && <p className="error" role="alert">{actionData.aviso}</p>}
        <button type="submit" className="boton principal" aria-busy={esperando}>Mandarme el enlace</button>
      </Form>
    </div>
  );
}
