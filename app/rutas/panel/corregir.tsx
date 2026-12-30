import { useRef, useState } from 'react';
import { data, Form, Link, replace, useNavigation } from 'react-router';
import { leerCorreccion } from '../../aplicacion/leer-venta.ts';
import { escribirPrecio } from '../../dominio/dinero.ts';
import { hoy, sumarDias } from '../../dominio/plazo.ts';
import { CANALES, NOMBRE_CANAL } from '../../dominio/venta.ts';
import { AlGuardar, Campo, Fichas, useErrores } from '../../presentacion/componentes/campos.tsx';
import { ElegirClienta, type DatosDeClienta } from '../../presentacion/componentes/elegir-clienta.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirPanel } from '../../visita.server.ts';
import { avisoDe, idDe } from './comun.server.ts';
import type { Route } from './+types/corregir';

export async function loader({ params, context }: Route.LoaderArgs) {
  const id = idDe(params.id);
  const panel = await exigirPanel(context, `/panel/pedidos/${id}/corregir`);
  const [v, clientas] = await Promise.all([panel.venta(id), panel.clientas()]);
  if (!v) throw new Response('No está', { status: 404 });
  if (v.estado === 'cancelado' || v.estado === 'vencido') throw replace(`/panel/pedidos/${id}`);
  return { v, clientas: clientas.map(({ id: c, nombre, telefono, instagram }) => ({ id: c, nombre, telefono, instagram })), dia: hoy(Date.now()) };
}

type Respuesta = { tipo: 'errores'; errores: Record<string, string> } | ReturnType<typeof avisoDe>;
export async function action({ params, context, request }: Route.ActionArgs) {
  const id = idDe(params.id);
  const panel = await exigirPanel(context, `/panel/pedidos/${id}/corregir`);
  const v = await panel.venta(id);
  if (!v) throw new Response('No está', { status: 404 });
  const f = await request.formData();
  const t = (k: string) => String(f.get(k) ?? '').slice(0, 1000);
  const r = leerCorreccion({
    version: t('version'), canal: t('canal'), fecha: t('fecha'), descuento: t('descuento'), envio: t('envio'), envioForma: t('envioForma'), notas: t('notas'), entregadaEl: t('entregadaEl'),
    ficha: t('ficha'), nombre: t('nombre'), telefono: t('telefono'), instagram: t('instagram'), aceptaDatos: f.has('aceptaDatos'),
  }, v, hoy(Date.now()));
  if ('errores' in r) return data<Respuesta>({ tipo: 'errores', errores: r.errores }, { status: 422 });
  try { await panel.corregir(r.venta); } catch (e) { return data<Respuesta>(avisoDe(e), { status: 409 }); }
  return replace(`/panel/pedidos/${id}?corregida`);
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos guardar. Revisá tu conexión y probá de nuevo: lo que escribiste sigue acá.');
export const meta: Route.MetaFunction = ({ loaderData: d }) => [{ title: `Corregir la venta ${d?.v.numero ?? ''} · Panel de FRODA` }];

export default function Corregir({ loaderData: { v, clientas, dia }, actionData: r }: Route.ComponentProps) {
  const form = useRef<HTMLFormElement>(null);
  const guardando = useNavigation().state !== 'idle';
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  const [quien, setQuien] = useState<DatosDeClienta>({ ficha: v.ficha?.id ?? '', nombre: '', telefono: '', instagram: '', aceptaDatos: false });
  const web = v.canal === 'web';
  return (
    <div className="pagina panel-angosto">
      <p><Link className="texto-boton" to={`/panel/pedidos/${v.id}`}>Volver a la venta {v.numero}</Link></p>
      <h1 className="titulo">Corregir los datos</h1>
      <p className="suave">Las prendas se cambian desde la venta, y los pagos se anotan ahí.</p>
      <Form id="f-corregir" ref={form} method="post" noValidate onChange={alCorregir}>
        <input type="hidden" name="version" value={v.version} /><input type="hidden" name="ficha" value={quien.ficha} />
        <section className="panel-seccion grupo" aria-labelledby="r-clienta"><h2 id="r-clienta" className="subtitulo">Clienta</h2><ElegirClienta clientas={clientas} v={quien} cambiar={(c) => setQuien((a) => ({ ...a, ...c }))} errores={e} /></section>
        <section className="panel-seccion grupo" aria-labelledby="r-venta">
          <h2 id="r-venta" className="subtitulo">Venta</h2>
          {!web && <Fichas titulo="Por dónde compró" nombre="canal" valor={v.canal as (typeof CANALES)[number]} opciones={CANALES.map((x) => ({ valor: x, nombre: NOMBRE_CANAL[x] }))} />}
          <div className="panel-dos">
            {!web && <Campo nombre="fecha" rotulo="Fecha" type="date" min={sumarDias(dia, -365)} max={dia} defaultValue={v.fecha} error={e.fecha} />}
            {v.estado === 'entregado' && <Campo nombre="entregadaEl" rotulo="La recibió" type="date" min={v.fecha} max={dia} defaultValue={v.entregadaEl ?? ''} error={e.entregadaEl} />}
          </div>
          {v.estado === 'entregado' && <p className="ayuda pegado">El plazo de cambio se cuenta desde el día en que la recibió.</p>}
          <Campo nombre="descuento" rotulo="Descuento" opcional defaultValue={v.descuento ? escribirPrecio(v.descuento) : ''} maxLength={16} autoComplete="off" error={e.descuento} ayuda="Un monto o un porcentaje, por ejemplo 10%." />
          {v.entrega !== 'retiro' && <div className="panel-dos"><Campo nombre="envio" rotulo="Costo del envío" opcional inputMode="decimal" defaultValue={v.envio === null ? '' : escribirPrecio(v.envio)} maxLength={16} autoComplete="off" error={e.envio} /><Campo nombre="envioForma" rotulo="Cómo sale" opcional defaultValue={v.envioForma} maxLength={60} autoComplete="off" /></div>}
          <Campo como="textarea" nombre="notas" rotulo="Notas" opcional rows={3} defaultValue={v.notas} maxLength={1000} ayuda="Las ve solo el equipo." />
        </section>
      </Form>
      <div className="panel-guardar">
        <AlGuardar r={r} errores={e} />
        <div className="panel-guardar-botones"><button type="submit" form="f-corregir" className="boton principal" aria-busy={guardando}>Guardar los cambios</button></div>
      </div>
    </div>
  );
}
