import { useRef } from 'react';
import { data, Form, Link, redirect, useNavigation, useRouteLoaderData, useSearchParams } from 'react-router';
import { esMail } from '../../dominio/contacto.ts';
import { AvisoALaVista, Campo, useErrores } from '../../presentacion/componentes/campos.tsx';
import { CampoClave } from '../../presentacion/componentes/clave.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import type { loader as raiz } from '../../root.tsx';
import { guardarSesion, rutaPropia, visitaDe } from '../../visita.server.ts';
import type { Route } from './+types/entrar';
import { campo, frenarIngreso, type Respuesta } from './comun.server.ts';

const destino = (request: Request) => rutaPropia(new URL(request.url).searchParams.get('volver'), '/cuenta');

export async function loader({ context, request }: Route.LoaderArgs) {
  const v = visitaDe(context);
  if (await v.persona()) throw redirect(destino(request));
  return { atajo: !!v.servicios.prueba?.equipo };
}

export async function action({ context, request }: Route.ActionArgs) {
  const v = visitaDe(context);
  const { identidad, prueba } = v.servicios;
  const f = await request.formData();
  // Atajo para probar el panel. Solo existe en el modo local, donde la cuenta y los datos son de mentira.
  const atajo = f.get('atajo') === 'equipo' ? prueba?.equipo : undefined;
  const [mail, clave] = atajo ? [atajo.mail, atajo.clave] : [campo(f, 'mail').trim(), campo(f, 'clave')];
  if (!esMail(mail) || !clave) return data<Respuesta>({ tipo: 'errores', errores: { ...(esMail(mail) ? {} : { mail: 'Escribí tu mail.' }), ...(clave ? {} : { clave: 'Escribí tu contraseña.' }) } }, { status: 422 });
  const freno = atajo ? null : await frenarIngreso(v, mail);
  if (freno) return data<Respuesta>({ tipo: 'aviso', aviso: freno }, { status: 429 });
  const sesion = await identidad.ingresar(mail, clave);
  if (!sesion) return data<Respuesta>({ tipo: 'aviso', aviso: 'El mail o la contraseña no coinciden.' }, { status: 401 });
  return redirect(atajo ? '/panel' : destino(request), { headers: { 'Set-Cookie': await guardarSesion(sesion) } });
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos entrar. Revisá tu conexión y probá de nuevo.');

export const meta: Route.MetaFunction = () => [{ title: 'Entrar · FRODA' }];

export default function Entrar({ loaderData: { atajo }, actionData }: Route.ComponentProps) {
  const form = useRef<HTMLFormElement>(null);
  const [q] = useSearchParams();
  const volver = q.get('volver') ? `?volver=${encodeURIComponent(q.get('volver')!)}` : '';
  const { errores, alCorregir } = useErrores(form, actionData?.tipo === 'errores' ? actionData.errores : undefined);
  const esperando = useNavigation().state !== 'idle';
  const { conMails } = useRouteLoaderData<typeof raiz>('root')!;
  return (
    <div className="pagina angosta formulario">
      <h1 className="titulo">Entrá a tu cuenta</h1>
      <Form ref={form} method="post" noValidate className="grupo" onChange={alCorregir}>
        <Campo nombre="mail" rotulo="Mail" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={200} error={errores.mail} />
        <CampoClave error={errores.clave} />
        {actionData?.tipo === 'aviso' && <AvisoALaVista por={actionData} clase="error">{actionData.aviso}</AvisoALaVista>}
        <button type="submit" className="boton principal" aria-busy={esperando}>Entrar</button>
      </Form>
      <p className="formulario-pie"><Link className="texto-boton" to="/cuenta/olvide">No me acuerdo la contraseña</Link></p>
      {conMails ? <p>¿No tenés cuenta? <Link className="enlace" to={`/cuenta/crear${volver}`}>Creá una</Link>. Para comprar no hace falta.</p>
        : <p>Por acá entra el equipo de FRODA. Si es tu primera vez, pedile el enlace a quien administra.</p>}
      {atajo && (
        <Form method="post" className="aviso formulario-prueba">
          <p><span className="fuerte">Tienda de prueba.</span> Para ver el panel donde se cargan las prendas:</p>
          <button type="submit" name="atajo" value="equipo" className="boton secundario">Entrar como equipo</button>
        </Form>
      )}
    </div>
  );
}
