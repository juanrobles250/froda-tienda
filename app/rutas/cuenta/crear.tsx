import { useRef } from 'react';
import { data, Form, Link, redirect, useNavigation, useSearchParams } from 'react-router';
import { esMail } from '../../dominio/contacto.ts';
import { Campo, useErrores } from '../../presentacion/componentes/campos.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { rutaPropia, visitaDe } from '../../visita.server.ts';
import type { Route } from './+types/crear';
import { campo, exigirMails, frenarEnlace, type Respuesta } from './comun.server.ts';

export async function loader({ context }: Route.LoaderArgs) {
  const v = visitaDe(context);
  if (await v.persona()) throw redirect('/cuenta');
  if (!v.servicios.conMails) throw redirect('/cuenta/entrar');
  return { dePrueba: !!v.servicios.prueba };
}

export async function action({ context, request }: Route.ActionArgs) {
  const v = visitaDe(context);
  exigirMails(v);
  const mail = campo(await request.formData(), 'mail').trim();
  if (!esMail(mail)) return data<Respuesta>({ tipo: 'errores', errores: { mail: 'Revisá el mail: tiene que ser como nombre@correo.com.' } }, { status: 422 });
  const freno = await frenarEnlace(v, mail);
  if ('aviso' in freno) return data<Respuesta>({ tipo: 'aviso', aviso: freno.aviso }, { status: 429 });
  const volver = rutaPropia(new URL(request.url).searchParams.get('volver'), '');
  // La respuesta es la misma haya o no una cuenta con ese mail: así nadie puede averiguarlo.
  if (freno.mandar) await v.servicios.identidad.registrar(mail, (r) => `${v.sitio}/cuenta/${r}${volver ? `?volver=${encodeURIComponent(volver)}` : ''}`);
  return data<Respuesta>({ tipo: 'listo', mail });
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos crear la cuenta. Revisá tu conexión y probá de nuevo.');

export const meta: Route.MetaFunction = () => [{ title: 'Crear una cuenta · FRODA' }];

export default function Crear({ loaderData: { dePrueba }, actionData }: Route.ComponentProps) {
  const form = useRef<HTMLFormElement>(null);
  const [q] = useSearchParams();
  const { errores, alCorregir } = useErrores(form, actionData?.tipo === 'errores' ? actionData.errores : undefined);
  const esperando = useNavigation().state !== 'idle';
  if (actionData?.tipo === 'listo') return <RevisaElMail titulo="Revisá tu mail" texto={`Le mandamos un enlace a ${actionData.mail}. Abrilo para elegir tu contraseña y terminar.`} dePrueba={dePrueba} />;
  return (
    <div className="pagina angosta formulario">
      <h1 className="titulo">Creá tu cuenta</h1>
      <p>Sirve para ver tus pedidos y no volver a escribir la dirección.</p>
      <Form ref={form} method="post" noValidate className="grupo" onChange={alCorregir}>
        <Campo nombre="mail" rotulo="Mail" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={200} error={errores.mail} ayuda="Te mandamos un enlace para elegir tu contraseña." />
        {actionData?.tipo === 'aviso' && <p className="error" role="alert">{actionData.aviso}</p>}
        <button type="submit" className="boton principal" aria-busy={esperando}>Crear la cuenta</button>
      </Form>
      <p className="formulario-pie">¿Ya tenés una? <Link className="enlace" to={`/cuenta/entrar${q.size ? `?${q}` : ''}`}>Entrá</Link>.</p>
      <p className="suave">Usamos tu mail solo para tus pedidos. <Link className="enlace" to="/privacidad">Cómo cuidamos tus datos</Link>.</p>
    </div>
  );
}

export function RevisaElMail({ titulo, texto, dePrueba }: { titulo: string; texto: string; dePrueba: boolean }) {
  return (
    <div className="pagina angosta formulario" role="status">
      <h1 className="titulo">{titulo}</h1>
      <p className="bajada">{texto}</p>
      <p className="suave">Si no llega en unos minutos, fijate en el correo no deseado.</p>
      {dePrueba && <p className="aviso"><span className="fuerte">Tienda de prueba.</span> Los mails no salen de esta computadora: <Link className="enlace" to="/prueba/correo">leelos acá</Link>.</p>}
    </div>
  );
}
