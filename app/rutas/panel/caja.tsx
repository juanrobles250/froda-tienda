import { randomUUID } from 'node:crypto';
import { useEffect, useRef, useState } from 'react';
import { data, Form, Link, useNavigation, useRevalidator } from 'react-router';
import { leerCierre, leerMovimiento } from '../../aplicacion/leer-plata.ts';
import type { CierreDeCaja } from '../../aplicacion/puertos-panel.ts';
import { escribirPrecio, leerPrecio, mostrarPlata, mostrarPrecio } from '../../dominio/dinero.ts';
import { dia, hora, hoy, sumarDias } from '../../dominio/plazo.ts';
import { AvisoALaVista, Campo, Fichas, useErrores } from '../../presentacion/componentes/campos.tsx';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { abre, cerrarHoja, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { Movimientos } from '../../presentacion/componentes/movimientos.tsx';
import { useIntento } from '../../presentacion/intento.ts';
import { siCambio, sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirAdministradora } from '../../visita.server.ts';
import { textoDe } from './comun.server.ts';
import type { Route } from './+types/caja';

export async function loader({ context, request }: Route.LoaderArgs) {
  const panel = await exigirAdministradora(context, '/panel/caja');
  const cuantos = Math.min(500, Math.max(30, Number(new URL(request.url).searchParams.get('ver')) || 30));
  return { c: await panel.caja(cuantos), cuantos, intento: randomUUID() };
}
type Respuesta = { tipo: 'hecho'; monto: number } | { tipo: 'cerrada'; diferencia: number; queda: number } | { tipo: 'errores'; de: 'mover' | 'cerrar'; errores: Record<string, string> } | { tipo: 'aviso'; de?: 'mover' | 'cerrar'; aviso: string };
export async function action({ context, request }: Route.ActionArgs) {
  const panel = await exigirAdministradora(context, '/panel/caja');
  const f = await request.formData();
  const t = (k: string) => String(f.get(k) ?? '');
  const de = t('accion') === 'cerrar' ? 'cerrar' : 'mover';
  try {
    if (de === 'cerrar') {
      const r = leerCierre(t);
      if ('errores' in r) return data<Respuesta>({ tipo: 'errores', de, errores: r.errores }, { status: 422 });
      return data<Respuesta>({ tipo: 'cerrada', ...(await panel.cerrarCaja(r.valor)) });
    }
    const r = leerMovimiento(t, hoy(Date.now()));
    if ('errores' in r) return data<Respuesta>({ tipo: 'errores', de, errores: r.errores }, { status: 422 });
    return data<Respuesta>({ tipo: 'hecho', monto: (await panel.moverCaja(r.valor)).monto });
  } catch (e) { return data<Respuesta>({ tipo: 'aviso', de, aviso: textoDe(e) }, { status: 409 }); }
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No llegó la respuesta. Tocá de nuevo: si ya había entrado, no se repite.');
export const shouldRevalidate = siCambio;
export const meta: Route.MetaFunction = () => [{ title: 'Caja · Panel de FRODA' }];

type Tipo = 'retiro' | 'aporte' | 'ajuste';
/** Cada hoja muestra solo lo que se le contestó a ella. Si se cortó, no se sabe de cuál es: lo dice la que está abierta. */
const paraLa = (hoja: 'mover' | 'cerrar', r: Respuesta | undefined) => (r && 'de' in r && r.de && r.de !== hoja ? undefined : r);
/** "Coincide", "Faltan $ 1.500", "Sobran $ 200". */
const comoDio = (diferencia: number): string => (diferencia === 0 ? 'Coincide' : `${diferencia < 0 ? 'Faltan' : 'Sobran'} ${mostrarPrecio(Math.abs(diferencia))}`);

export default function Caja({ loaderData: { c, cuantos, intento: nuevo }, actionData: respuesta }: Route.ComponentProps) {
  const form = useRef<HTMLFormElement>(null);
  const guardando = useNavigation().state !== 'idle';
  const { revalidate } = useRevalidator();
  const [tipo, setTipo] = useState<Tipo>('retiro');
  const [medio, setMedio] = useState('');
  const intento = useIntento(nuevo, respuesta);
  const r = paraLa('mover', respuesta);
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  useEffect(() => { if (r?.tipo === 'hecho') { form.current?.reset(); setMedio(''); cerrarHoja('mover'); } }, [r]);
  const total = (k: 'venia' | 'hay') => c.medios.reduce((n, m) => n + m[k], 0);
  const elegido = c.medios.find((m) => m.id === medio);
  return (
    <div className="pagina panel-angosto">
      <h1 className="titulo">Caja</h1>
      <dl className="numeros"><div className="numero-principal"><dt>Hay ahora</dt><dd>{mostrarPlata(total('hay'))}</dd><dd className="suave">Venía con {mostrarPlata(total('venia'))} de días anteriores</dd></div></dl>
      {r?.tipo === 'hecho' && <p className="aviso" role="status">{r.monto === 0 ? 'Coincide: no hacía falta ajustar nada.' : `Anotado: ${mostrarPlata(r.monto)}.`}</p>}
      {r?.tipo === 'cerrada' && <p className="aviso" role="status">{r.diferencia === 0 ? 'Cerraste la caja y coincide.' : `Cerraste la caja. ${comoDio(r.diferencia)}, y quedó anotado.`} En efectivo {r.queda === 0 ? 'no queda nada' : <>quedan <span className="precio">{mostrarPrecio(r.queda)}</span></>}.</p>}
      <ul className="caja-medios">
        {c.medios.map((m) => (
          <li key={m.id}><p className="caja-medio"><span className="fuerte">{m.nombre}</span><strong className="precio">{mostrarPlata(m.hay)}</strong></p>
            <p className="suave"><Datos de={[`Venía ${mostrarPlata(m.venia)}`, m.entro > 0 && `Entró ${mostrarPrecio(m.entro)}`, m.salio > 0 && `Salió ${mostrarPrecio(m.salio)}`]} /></p></li>
        ))}
      </ul>
      <p className="fila-botones"><button className="boton principal" {...abre('cerrar', () => void revalidate())}>Cerrar la caja</button><button className="boton secundario" {...abre('mover')}>Retiro o aporte</button></p>
      {c.cierres.length > 0 && (
        <section className="panel-seccion" aria-labelledby="x-cierres">
          <h2 id="x-cierres" className="subtitulo">Últimos cierres</h2>
          <ul className="movimientos de-dos">{c.cierres.slice(0, 3).map((x) => <Cierre key={x.id} x={x} hoy={c.dia} />)}</ul>
          {c.cierres.length > 3 && <details className="mas-datos"><summary>Ver los anteriores</summary><ul className="movimientos de-dos">{c.cierres.slice(3).map((x) => <Cierre key={x.id} x={x} hoy={c.dia} />)}</ul></details>}
        </section>
      )}
      <section className="panel-seccion" aria-labelledby="x-mov">
        <h2 id="x-mov" className="subtitulo">Últimos movimientos</h2>
        {c.movimientos.length === 0 ? <p className="suave">Todavía no hay ninguno.</p> : <Movimientos lista={c.movimientos} hoy={c.dia} />}
        {c.movimientos.length === cuantos && cuantos < 500 && <p className="elegir-mas"><Link className="texto-boton" to={`?ver=${cuantos + 70}`} preventScrollReset replace>Ver más</Link></p>}
      </section>
      <Hoja id="mover" borde="inferior" nombre="Mover la caja" clase="sumada">
        <div className="hoja-cabeza"><p className="hoja-titulo">Mover la caja</p></div>
        <Form ref={form} method="post" className="grupo" noValidate onChange={alCorregir}>
          <input type="hidden" name="intento" value={intento} /><input type="hidden" name="habia" value={elegido?.hay ?? ''} />
          <Fichas titulo="Qué fue" nombre="tipo" valor={tipo} alElegir={setTipo} opciones={[{ valor: 'retiro', nombre: 'Retiro' }, { valor: 'aporte', nombre: 'Aporte' }, { valor: 'ajuste', nombre: 'Ajuste' }]} error={e.tipo} />
          <Fichas titulo="De dónde" nombre="medio" valor={medio} alElegir={setMedio} opciones={c.medios.map((m) => ({ valor: m.id, nombre: m.nombre }))} error={e.medio} />
          <Campo nombre="monto" rotulo={tipo === 'ajuste' ? 'Cuánto contaste' : 'Monto'} inputMode="decimal" maxLength={16} autoComplete="off" error={e.monto} ayuda={tipo === 'ajuste' ? `Lo que hay de verdad.${elegido ? ` Según las cuentas, ${mostrarPlata(elegido.hay)}.` : ''} La diferencia queda anotada.` : undefined} />
          {tipo !== 'ajuste' && <Campo nombre="fecha" rotulo="Fecha" type="date" opcional min={sumarDias(c.dia, -365)} max={c.dia} defaultValue={c.dia} error={e.fecha} />}
          <Campo nombre="nota" rotulo="Nota" opcional maxLength={200} autoComplete="off" />
          {r?.tipo === 'aviso' && <AvisoALaVista por={r} clase="error">{r.aviso}</AvisoALaVista>}
          <div className="sumada-botones"><button type="submit" className="boton principal" aria-busy={guardando}>Anotarlo</button><button className="boton secundario" {...cierra('mover')}>Volver</button></div>
        </Form>
      </Hoja>
      <Cerrar c={c} intento={intento} r={paraLa('cerrar', respuesta)} guardando={guardando} />
    </div>
  );
}

function Cierre({ x, hoy: este }: { x: CierreDeCaja; hoy: string }) {
  return (
    <li>
      <div className="venta-cabeza"><p>{x.fecha === este ? 'Hoy' : dia(x.fecha)}, {hora(x.cuando)}</p><p className={x.contado === x.esperado ? 'suave' : 'fuerte'}>{comoDio(x.contado - x.esperado)}</p></div>
      <p className="suave"><Datos de={[`Había ${mostrarPlata(x.contado)}`, x.retirado > 0 && `se retiraron ${mostrarPrecio(x.retirado)}`, x.quien, x.nota]} /></p>
    </li>
  );
}

/** Se cuenta el efectivo, se ve en el momento si coincide y se anota cuánto se retira. No traba nada: después de cerrar se sigue vendiendo. */
function Cerrar({ c, intento, r, guardando }: { c: Route.ComponentProps['loaderData']['c']; intento: string; r: Respuesta | undefined; guardando: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  const [[hay, retiro], setEscrito] = useState(['', '']);
  useEffect(() => { if (r?.tipo === 'cerrada') { form.current?.reset(); setEscrito(['', '']); cerrarHoja('cerrar'); } }, [r]);
  const efectivo = c.medios.find((m) => m.id === c.efectivo);
  // Lo que tenía que haber queda fijo desde que escribe lo que contó. Si entró una venta en el medio, la base avisa y acá se ve la cuenta nueva.
  const [fijo, setFijo] = useState<number | null>(null);
  useEffect(() => setFijo(null), [r]);
  const habia = fijo ?? efectivo?.hay ?? 0;
  const contado = leerPrecio(hay) ?? null;
  const saca = leerPrecio(retiro) ?? 0;
  if (!efectivo) return null;
  return (
    <Hoja id="cerrar" borde="inferior" nombre="Cerrar la caja" clase="sumada">
      <div className="hoja-cabeza"><p className="hoja-titulo">Cerrar la caja</p></div>
      <Form ref={form} method="post" className="grupo" noValidate onChange={alCorregir}>
        <input type="hidden" name="intento" value={intento} /><input type="hidden" name="habia" value={habia} />
        <p>En efectivo tendría que haber <strong className="precio">{mostrarPlata(habia)}</strong>.</p>
        <div className="cierre-cuenta">
          <Campo nombre="hay" rotulo="Cuánto contaste" inputMode="decimal" value={hay} onChange={(x) => { const v = x.currentTarget.value; setFijo(habia); setEscrito(([, b]) => [v, b!]); }} maxLength={16} autoComplete="off" error={e.hay} />
          <p role="status" className="cierre-da">{contado !== null && <span className={contado === habia ? undefined : 'fuerte'}>{comoDio(contado - habia)}</span>}</p>
        </div>
        <Campo nombre="retiro" rotulo="Cuánto retirás" opcional inputMode="decimal" value={retiro} onChange={(x) => { const v = x.currentTarget.value; setEscrito(([a]) => [a!, v]); }} maxLength={16} autoComplete="off" error={e.retiro}
          ayuda={contado !== null && saca <= contado ? `Quedan ${mostrarPrecio(contado - saca)} en la caja.` : 'Lo que se llevan. Vacío, queda todo en la caja.'} />
        {contado !== null && contado > 0 && saca !== contado && <p className="pegado"><button type="button" className="texto-boton" onClick={() => setEscrito(([a]) => [a!, escribirPrecio(contado)])}>Retirar todo</button></p>}
        <Campo nombre="nota" rotulo="Nota" opcional maxLength={200} autoComplete="off" />
        {r?.tipo === 'aviso' && <AvisoALaVista por={r} clase="error">{r.aviso}</AvisoALaVista>}
        <div className="sumada-botones"><button type="submit" name="accion" value="cerrar" className="boton principal" aria-busy={guardando}>Cerrar la caja</button><button className="boton secundario" {...cierra('cerrar')}>Volver</button></div>
      </Form>
    </Hoja>
  );
}
