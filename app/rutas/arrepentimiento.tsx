import { randomUUID } from 'node:crypto';
import { useRef, useState } from 'react';
import { data, Form, useNavigation, useRouteLoaderData } from 'react-router';
import { esId } from '../dominio/bolsa.ts';
import { revisarContacto } from '../dominio/contacto.ts';
import { Falla } from '../dominio/falla.ts';
import { Campo, useErrores } from '../presentacion/componentes/campos.tsx';
import { sinPerderLoEscrito } from '../presentacion/sin-conexion.ts';
import { anotar } from '../infraestructura/anotar.server.ts';
import type { loader as raiz } from '../root.tsx';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/arrepentimiento';

export const loader = () => ({ intento: randomUUID() });
type Respuesta = { tipo: 'listo'; codigo: string } | { tipo: 'errores'; errores: Record<string, string> } | { tipo: 'aviso'; aviso: string };

export async function action({ request, context }: Route.ActionArgs) {
  const { servicios: s, conexion, sitio } = visitaDe(context);
  const f = await request.formData();
  const t = (k: string, n: number) => String(f.get(k) ?? '').trim().slice(0, n);
  const p = { nombre: t('nombre', 120), mail: t('mail', 200), telefono: t('telefono', 30), pedido: t('pedido', 40), detalle: t('detalle', 1000) };
  const errores = revisarContacto(p);
  if (Object.keys(errores).length) return data<Respuesta>({ tipo: 'errores', errores }, { status: 422 });
  if (!(await s.tienda.permitido(`arrepentimiento:${conexion}`, 10, 3600))) return data<Respuesta>({ tipo: 'aviso', aviso: 'Recibimos muchos pedidos seguidos desde tu conexión. Esperá un rato o escribinos.' }, { status: 429 });
  try {
    const intento = t('intento', 36);
    const { codigo } = await s.tienda.pedirArrepentimiento({ ...p, intento: esId(intento) ? intento : null });
    void s.mantenimiento(sitio).catch((e: unknown) => anotar('mails', e));
    return data<Respuesta>({ tipo: 'listo', codigo });
  } catch (e) {
    if (e instanceof Falla) return data<Respuesta>({ tipo: 'aviso', aviso: 'Revisá los datos y probá de nuevo.' }, { status: 422 });
    throw e;
  }
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos mandarlo. Revisá tu conexión y probá de nuevo: lo que escribiste sigue acá.');

export const meta: Route.MetaFunction = () => [{ title: 'Botón de arrepentimiento · FRODA' }];

export default function Arrepentimiento({ loaderData, actionData }: Route.ComponentProps) {
  const [intento] = useState(loaderData.intento); // El mismo mientras esté en la página: si se corta internet y lo manda de nuevo, es un solo pedido.
  const form = useRef<HTMLFormElement>(null);
  const enviando = useNavigation().state === 'submitting';
  const { conMails } = useRouteLoaderData<typeof raiz>('root')!;
  const { errores, alCorregir } = useErrores(form, actionData?.tipo === 'errores' ? actionData.errores : undefined);
  if (actionData?.tipo === 'listo') {
    return (
      <div className="pagina texto" role="status">
        <h1 className="titulo">Recibimos tu pedido</h1>
        <p className="bajada">Este es tu código:</p>
        <p className="codigo-dado">{actionData.codigo}</p>
        <p>Guardalo.{conMails && ' También te lo mandamos por mail.'} Te escribimos para coordinar la devolución.</p>
      </div>
    );
  }
  return (
    <div className="pagina texto">
      <h1 className="titulo">Botón de arrepentimiento</h1>
      <p>Si compraste por acá y te arrepentiste, tenés 10 días corridos desde que recibiste la prenda para devolverla. Completá estos datos y te damos un código en el momento.</p>
      <Form ref={form} method="post" noValidate onChange={alCorregir}>
        <input type="hidden" name="intento" value={intento} />
        <Campo nombre="nombre" rotulo="Nombre y apellido" autoComplete="name" autoCapitalize="words" maxLength={120} error={errores.nombre} />
        <Campo nombre="mail" rotulo="Mail" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={200} error={errores.mail} />
        <Campo nombre="telefono" rotulo="Teléfono" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} error={errores.telefono} />
        <Campo nombre="pedido" rotulo="Número de pedido" opcional inputMode="numeric" maxLength={40} ayuda={`Está en ${conMails ? 'el mail que te mandamos' : 'la página de tu pedido'}. Si no lo tenés, seguí igual.`} />
        <Campo como="textarea" nombre="detalle" rotulo="¿Querés contarnos algo?" opcional maxLength={1000} />
        {actionData?.tipo === 'aviso' && <p className="error" role="alert">{actionData.aviso}</p>}
        <button type="submit" className="boton principal" aria-busy={enviando}>{enviando ? 'Mandando' : 'Pedir la devolución'}</button>
      </Form>
    </div>
  );
}
