import { useRef } from 'react';
import { data, Form, Link, redirect, useNavigation } from 'react-router';
import { revisarClave } from '../../dominio/contacto.ts';
import { useErrores } from '../../presentacion/componentes/campos.tsx';
import { CampoClave } from '../../presentacion/componentes/clave.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { guardarSesion, rutaPropia, visitaDe } from '../../visita.server.ts';
import type { Route } from './+types/clave';
import { campo } from './comun.server.ts';

type Respuesta = { tipo: 'errores'; errores: Record<string, string> } | { tipo: 'aviso'; aviso: string } | { tipo: 'vencido' };

/** Se llega por el enlace del mail o por el que le pasa quien administra. Abrirlo no lo gasta: los correos y WhatsApp los abren solos para revisarlos o mostrar una vista previa. */
export async function loader({ context, params, request }: Route.LoaderArgs) {
  const v = visitaDe(context);
  const mail = await v.servicios.identidad.deQuien(params.codigo);
  const volver = rutaPropia(new URL(request.url).searchParams.get('volver'), '/cuenta');
  // Es común volver a tocar el enlace viejo desde el chat. Si ya entró, sigue a donde iba.
  if (!mail && (await v.persona())) throw redirect(volver);
  return data({ mail, volver }, mail ? {} : { status: 410 });
}

export async function action({ context, params, request }: Route.ActionArgs) {
  const clave = campo(await request.formData(), 'clave', 201);
  const mala = revisarClave(clave);
  if (mala) return data<Respuesta>({ tipo: 'errores', errores: { clave: mala } }, { status: 422 });
  const sesion = await visitaDe(context).servicios.identidad.elegirClave(params.codigo, clave);
  if (!sesion) return data<Respuesta>({ tipo: 'vencido' }, { status: 410 });
  throw redirect(rutaPropia(new URL(request.url).searchParams.get('volver'), '/cuenta'), { headers: { 'Set-Cookie': await guardarSesion(sesion) } });
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos guardarla. Revisá tu conexión y probá de nuevo.');

export const meta: Route.MetaFunction = () => [{ title: 'Elegí tu contraseña · FRODA' }];

export default function Clave({ loaderData: { mail, volver }, actionData: r }: Route.ComponentProps) {
  const form = useRef<HTMLFormElement>(null);
  const { errores, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  const esperando = useNavigation().state !== 'idle';
  if (!mail || r?.tipo === 'vencido') return (
    <div className="pagina angosta formulario" role="status">
      <h1 className="titulo">El enlace venció</h1>
      <p>Sirve por un tiempo y una sola vez. Si ya elegiste tu contraseña, entrá con ella.</p>
      <div className="sumada-botones"><Link className="boton principal" to={`/cuenta/entrar?volver=${encodeURIComponent(volver)}`}>Entrar</Link><Link className="boton secundario" to="/cuenta/olvide">Pedir otro</Link></div>
    </div>
  );
  return (
    <div className="pagina angosta formulario">
      <h1 className="titulo">Elegí tu contraseña</h1>
      <p>Con ella y tu mail, <span className="fuerte dato">{mail}</span>, vas a entrar siempre.</p>
      <Form ref={form} method="post" noValidate className="grupo" onChange={alCorregir}>
        {/* No se ve: es para que el teléfono guarde la contraseña junto con su mail. */}
        <input type="text" name="usuario" autoComplete="username" value={mail} readOnly hidden />
        <CampoClave nueva error={errores.clave} />
        {r?.tipo === 'aviso' && <p className="error" role="alert">{r.aviso}</p>}
        <button type="submit" className="boton principal" aria-busy={esperando}>Guardarla y entrar</button>
      </Form>
    </div>
  );
}
