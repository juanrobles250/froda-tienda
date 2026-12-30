import { randomUUID } from 'node:crypto';
import { useMemo, useRef, useState } from 'react';
import { data, Form, Link, useNavigation } from 'react-router';
import { leerPrecios } from '../../aplicacion/leer-plata.ts';
import { escribirPrecio, leerMultiplicador, leerPrecio, mostrarPlata, mostrarPrecio, precioDesdeCosto } from '../../dominio/dinero.ts';
import { porciento } from '../../dominio/finanzas.ts';
import { sinViuda } from '../../dominio/texto.ts';
import { AlGuardar, AvisoALaVista, Campo, Fichas, useErrores } from '../../presentacion/componentes/campos.tsx';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { useIntento } from '../../presentacion/intento.ts';
import { siCambio, sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirAdministradora } from '../../visita.server.ts';
import { idDe, textoDe } from './comun.server.ts';
import type { Route } from './+types/precios';

export async function loader({ context }: Route.LoaderArgs) {
  const prendas = (await (await exigirAdministradora(context, '/panel/precios')).prendas()).filter((p) => p.precio === null && p.talles.some((t) => t.unidades > t.vendidas));
  const corta = ({ id, codigo, nombre, color, costo }: (typeof prendas)[number]) => ({ id, codigo, nombre, color, costo: costo ?? 0 });
  return { con: prendas.filter((p) => p.costo !== null).map(corta), sin: prendas.filter((p) => p.costo === null).map(corta), intento: randomUUID() };
}
type Respuesta = { tipo: 'hecho'; cuantas: number } | { tipo: 'errores'; errores: Record<string, string> } | { tipo: 'aviso'; aviso: string };
export async function action({ context, request }: Route.ActionArgs) {
  const panel = await exigirAdministradora(context, '/panel/precios');
  const f = await request.formData();
  const lista = (k: string) => f.getAll(k).map(String);
  const r = leerPrecios(lista('id').slice(0, 500).map(idDe), lista('precio'));
  if ('errores' in r) return data<Respuesta>({ tipo: 'errores', errores: r.errores }, { status: 422 });
  try { return data<Respuesta>({ tipo: 'hecho', cuantas: await panel.ponerPrecios({ intento: String(f.get('intento') ?? ''), precios: r.precios }) }); } catch (e) { return data<Respuesta>({ tipo: 'aviso', aviso: textoDe(e) }, { status: 409 }); }
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No llegó la respuesta. Tocá de nuevo: si ya habían entrado, no se repiten.');
export const shouldRevalidate = siCambio;
export const meta: Route.MetaFunction = () => [{ title: 'Precios desde el costo · Panel de FRODA' }];

const REDONDEOS = [{ valor: '0', nombre: 'Sin redondear' }, { valor: '10000', nombre: 'A $\u00A0100' }, { valor: '50000', nombre: 'A $\u00A0500' }, { valor: '100000', nombre: 'A $\u00A01.000' }];

export default function Precios({ loaderData: { con, sin, intento: nuevo }, actionData: r }: Route.ComponentProps) {
  const form = useRef<HTMLFormElement>(null);
  const guardando = useNavigation().state !== 'idle';
  const intento = useIntento(nuevo, r);
  const [por, setPor] = useState('2');
  const [redondeo, setRedondeo] = useState('0');
  const [escritos, setEscritos] = useState<Record<string, string>>({}); // Los que se cambiaron a mano: no los pisa la cuenta.
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  const veces = leerMultiplicador(por);
  const de = (id: string, costo: number) => escritos[id] ?? (veces === undefined ? '' : escribirPrecio(precioDesdeCosto(costo, veces, Number(redondeo))));
  const cuantas = useMemo(() => con.filter((p) => leerPrecio(de(p.id, p.costo))).length, [con, escritos, veces, redondeo]);
  return (
    <div className="pagina panel-angosto">
      <p><Link className="texto-boton" to="/panel/prendas?ver=resumen">Volver al stock</Link></p>
      <h1 className="titulo">Precios desde el costo</h1>
      <p className="suave">Para las que están en el stock sin precio. A las que ya tienen no se les toca nada.</p>
      {r?.tipo === 'hecho' && <AvisoALaVista por={r}><p>{r.cuantas === 1 ? 'Le pusimos precio a 1 prenda.' : `Les pusimos precio a ${r.cuantas} prendas.`}</p></AvisoALaVista>}
      {con.length === 0 && <p className="panel-vacio">{sin.length ? 'Las que faltan tampoco tienen el costo cargado.' : 'Todas las que están en el stock tienen precio.'}</p>}
      {con.length > 0 && (
        <Form id="f-precios" ref={form} method="post" noValidate preventScrollReset onChange={alCorregir}>
          <input type="hidden" name="intento" value={intento} />
          <section className="panel-seccion grupo" aria-label="Cómo se calculan">
            <Campo nombre="por" rotulo="Multiplicar el costo por" inputMode="decimal" className="entrada corta-n" value={por} onChange={(x) => setPor(x.currentTarget.value)} maxLength={5} autoComplete="off" error={veces === undefined ? 'Poné un número entre 1 y 20. Por ejemplo 2, o 2,2.' : undefined} />
            <Fichas titulo="Redondear para arriba" nombre="redondeo" opciones={REDONDEOS} valor={redondeo} alElegir={setRedondeo} />
          </section>
          <section className="panel-seccion" aria-labelledby="p-quedan">
            <h2 id="p-quedan" className="subtitulo">Cómo quedan</h2>
            <p className="suave">Podés corregir cualquiera. La que dejes vacía sigue sin precio.</p>
            <ul className="cuenta-lineas precios-lista">
              {con.map((p) => {
                const precio = leerPrecio(de(p.id, p.costo));
                return (
                  <li key={p.id} data-grupo={`precio-${p.id}`}>
                    <div className="cuenta-prenda"><p>{sinViuda(p.nombre)}</p><p className="suave"><Datos de={[p.color, `Costó ${mostrarPrecio(p.costo)}`, precio ? `Margen ${mostrarPlata(precio - p.costo)}, el ${porciento(precio - p.costo, precio)}%` : null]} /></p></div>
                    <div className="cuenta-precio"><input type="hidden" name="id" value={p.id} /><Campo nombre="precio" rotulo={`Precio de ${p.nombre}, ${p.color}`} inputMode="decimal" value={de(p.id, p.costo)} onChange={(x) => { const v = x.currentTarget.value; setEscritos((a) => ({ ...a, [p.id]: v })); }} maxLength={16} autoComplete="off" placeholder="[PRECIO]" error={e[`precio-${p.id}`]} /></div>
                  </li>
                );
              })}
            </ul>
          </section>
        </Form>
      )}
      {sin.length > 0 && (
        <section className="panel-seccion" aria-labelledby="p-sin">
          <h2 id="p-sin" className="subtitulo">Falta el costo</h2>
          <ul className="movimientos">{sin.map((p) => <li key={p.id}><p><Link className="enlace" to={`/panel/prendas/${p.id}#f-interno`}>{p.nombre}</Link><span className="suave">{p.color}</span></p><p className="suave">{p.codigo}</p></li>)}</ul>
        </section>
      )}
      {con.length > 0 && (
        <div className="panel-guardar">
          <AlGuardar r={r} errores={e}>{cuantas === 0 ? 'No hay ninguno para guardar.' : ''}</AlGuardar>
          <div className="panel-guardar-botones"><button type="submit" form="f-precios" className="boton principal" aria-busy={guardando} disabled={cuantas === 0}>{cuantas === 1 ? 'Ponerle precio a 1' : `Ponerles precio a ${cuantas}`}</button></div>
        </div>
      )}
    </div>
  );
}
