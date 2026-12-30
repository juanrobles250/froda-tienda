import { randomUUID } from 'node:crypto';
import { useEffect, useRef, useState } from 'react';
import { data, Form, Link, useNavigation } from 'react-router';
import { leerGasto } from '../../aplicacion/leer-plata.ts';
import type { Movimiento } from '../../aplicacion/puertos-panel.ts';
import { escribirPrecio, mostrarPlata, mostrarPrecio } from '../../dominio/dinero.ts';
import { CATEGORIAS_DE_GASTO, porciento, recuperoDe, sumarCompras, type Compra } from '../../dominio/finanzas.ts';
import { dia, hoy, mes as nombreDelMes, sumarDias, sumarMeses } from '../../dominio/plazo.ts';
import { AvisoALaVista, Campo, Fichas, useErrores } from '../../presentacion/componentes/campos.tsx';
import { Datos } from '../../presentacion/componentes/datos.tsx';
import { GraficoDelAnio } from '../../presentacion/componentes/grafico-del-anio.tsx';
import { abrirHoja, cerrarHoja, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { Movimientos } from '../../presentacion/componentes/movimientos.tsx';
import { useIntento } from '../../presentacion/intento.ts';
import { siCambio, sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirAdministradora } from '../../visita.server.ts';
import { idDe, textoDe } from './comun.server.ts';
import type { Route } from './+types/finanzas';

const FORMA = /^20\d\d-(0[1-9]|1[0-2])$/;
export async function loader({ context, request }: Route.LoaderArgs) {
  const panel = await exigirAdministradora(context, '/panel/finanzas');
  const pedido = new URL(request.url).searchParams.get('mes') ?? '';
  const [ahora, este] = [hoy(Date.now()), hoy(Date.now()).slice(0, 7)];
  const mes = FORMA.test(pedido) && pedido <= este ? pedido : este;
  const [f, compras, medios] = await Promise.all([panel.finanzas(mes), panel.inversion(), panel.medios()]);
  return { f, compras, medios: medios.filter((m) => m.activo).map((m) => ({ valor: m.id, nombre: m.nombre })), esEste: mes === este, dia: ahora, intento: randomUUID() };
}
type Respuesta = { tipo: 'hecho' } | { tipo: 'errores'; errores: Record<string, string> } | { tipo: 'aviso'; aviso: string };
export async function action({ context, request }: Route.ActionArgs) {
  const panel = await exigirAdministradora(context, '/panel/finanzas');
  const f = await request.formData();
  const t = (k: string) => String(f.get(k) ?? '');
  try {
    if (t('accion') === 'borrar-gasto') await panel.borrarGasto(idDe(t('id')), t('version'));
    else if (t('accion') === 'borrar-ingreso') await panel.quitarPago(idDe(t('id')));
    else {
      const r = leerGasto(t, hoy(Date.now()));
      if ('errores' in r) return data<Respuesta>({ tipo: 'errores', errores: r.errores }, { status: 422 });
      const { id, version, categoria, ...resto } = r.valor;
      if (t('accion') === 'ingreso') await panel.guardarIngreso(resto); else await panel.guardarGasto({ ...resto, id: id && idDe(id), version, categoria: categoria || 'Otros' });
    }
  } catch (e) { return data<Respuesta>({ tipo: 'aviso', aviso: textoDe(e) }, { status: 409 }); }
  return data<Respuesta>({ tipo: 'hecho' });
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No llegó la respuesta. Tocá de nuevo: si ya había entrado, no se repite.');
export const shouldRevalidate = siCambio;
export const meta: Route.MetaFunction = () => [{ title: 'Finanzas · Panel de FRODA' }];

type Que = { que: 'gasto' | 'ingreso'; m: Movimiento | null };

export default function Finanzas({ loaderData: d, actionData: r }: Route.ComponentProps) {
  const { f } = d;
  const [abierto, setAbierto] = useState<Que>({ que: 'gasto', m: null });
  const [vez, setVez] = useState(0);
  const intento = useIntento(d.intento, r);
  const [antes, sigue] = [sumarMeses(f.mes, -1), sumarMeses(f.mes, 1)];
  const margen = f.vendido - f.costo;
  const abrir = (q: Que) => { setAbierto(q); setVez((n) => n + 1); };
  const mayor = Math.max(1, ...f.categorias.map((c) => c.monto));
  return (
    <div className="pagina panel-angosto">
      <h1 className="titulo">Finanzas</h1>
      <nav className="mes" aria-label="Mes">
        <Link className="texto-boton" to={`?mes=${antes}`} preventScrollReset>Anterior<span className="oculto">, {nombreDelMes(antes)}</span></Link>
        <p className="fuerte" aria-live="polite">{nombreDelMes(f.mes).replace(/^./, (l) => l.toUpperCase())}</p>
        {d.esEste ? <span /> : <Link className="texto-boton" to={`?mes=${sigue}`} preventScrollReset>Siguiente<span className="oculto">, {nombreDelMes(sigue)}</span></Link>}
      </nav>
      <dl className="numeros">
        <div className="numero-principal"><dt>Resultado</dt><dd>{mostrarPlata(f.ingresos - f.gastos)}</dd><dd className="suave">Lo que entró menos los gastos</dd></div>
        <div><dt>Ingresos</dt><dd>{mostrarPrecio(f.ingresos)}</dd>{f.otros > 0 && <dd className="suave">{mostrarPrecio(f.otros)} no son de ventas</dd>}</div>
        <div><dt>Gastos</dt><dd>{mostrarPrecio(f.gastos)}</dd></div>
        <div><dt>Margen</dt><dd>{mostrarPlata(margen)}</dd><dd className="suave">{f.vendido > 0 ? `${porciento(margen, f.vendido)}% de lo vendido` : 'Sin ventas'}</dd></div>
      </dl>
      <p className="suave nota">{f.ventas === 0 ? 'No hay ventas en este mes.' : <>{f.ventas === 1 ? '1 venta' : `${f.ventas} ventas`} y {f.prendas === 1 ? '1 prenda' : `${f.prendas} prendas`} por {mostrarPrecio(f.vendido)}.</>} El resultado mira la plata que entró y salió; el margen compara el precio de lo vendido con lo que costó.{f.sinCosto > 0 && ` ${f.sinCosto === 1 ? 'A una prenda le' : `A ${f.sinCosto} prendas les`} falta el costo: el margen real es menor.`}</p>
      <p className="fila-botones"><button type="button" className="boton principal" aria-haspopup="dialog" onClick={() => abrir({ que: 'gasto', m: null })}>Cargar un gasto</button><button type="button" className="boton secundario" aria-haspopup="dialog" onClick={() => abrir({ que: 'ingreso', m: null })}>Otro ingreso</button></p>

      <section className="panel-seccion" aria-labelledby="z-anio"><h2 id="z-anio" className="subtitulo">El año</h2><GraficoDelAnio meses={f.anio} actual={f.mes} /></section>

      {f.categorias.length > 0 && (
        <section className="panel-seccion" aria-labelledby="z-categorias">
          <h2 id="z-categorias" className="subtitulo">En qué se fue</h2>
          <ul className="categorias">{f.categorias.map((c) => <li key={c.nombre}><p><span>{c.nombre || 'Sin categoría'}</span><span><span className="precio">{mostrarPrecio(c.monto)}</span><span className="suave precio"> {porciento(c.monto, f.gastos)}%</span></span></p><i style={{ width: `${(c.monto / mayor) * 100}%` }} /></li>)}</ul>
        </section>
      )}

      <section className="panel-seccion" aria-labelledby="z-mov">
        <h2 id="z-mov" className="subtitulo">Movimientos del mes</h2>
        {f.movimientos.length === 0 ? <p className="suave">No hay ninguno.</p> : <Movimientos lista={f.movimientos} hoy={d.dia} alTocar={(m) => abrir({ que: m.tipo === 'gasto' ? 'gasto' : 'ingreso', m })} />}
      </section>

      <Invertido compras={d.compras} hoy={d.dia} />
      <CargarPlata key={vez} vez={vez} {...abierto} d={d} r={r} intento={intento} />
    </div>
  );
}

/** Cada vez que se abre es una hoja nueva, sin lo que quedó escrito en la anterior. Por eso se abre ella, cuando ya está puesta. */
function CargarPlata({ que, m, vez, d, r: respuesta, intento }: Que & { vez: number; d: Route.ComponentProps['loaderData']; r: Route.ComponentProps['actionData']; intento: string }) {
  const [alAbrir] = useState(respuesta);
  const r = respuesta === alAbrir ? undefined : respuesta; // Lo que se contestó antes de abrirla no es de esta.
  const form = useRef<HTMLFormElement>(null);
  const guardando = useNavigation().state !== 'idle';
  const { errores: e, alCorregir } = useErrores(form, r?.tipo === 'errores' ? r.errores : undefined);
  useEffect(() => { if (vez) abrirHoja('plata'); }, [vez]);
  useEffect(() => { if (r?.tipo === 'hecho') cerrarHoja('plata'); }, [r]);
  const gasto = que === 'gasto';
  const titulo = gasto ? (m ? 'Corregir el gasto' : 'Cargar un gasto') : m ? m.detalle : 'Otro ingreso';
  const categorias = [...new Set([...CATEGORIAS_DE_GASTO, ...(m?.categoria ? [m.categoria] : [])])];
  return (
    <Hoja id="plata" borde="inferior" nombre={titulo} clase="sumada">
      <div className="hoja-cabeza"><p className="hoja-titulo">{titulo}</p></div>
      <Form ref={form} method="post" className="grupo" noValidate preventScrollReset onChange={alCorregir}>
        <input type="hidden" name="intento" value={intento} /><input type="hidden" name="id" value={m?.id ?? ''} /><input type="hidden" name="version" value={m?.version ?? ''} />
        {gasto || !m ? (
          <>
            <Campo nombre="detalle" rotulo={gasto ? 'Qué fue' : 'De qué es'} defaultValue={m?.detalle} maxLength={200} autoComplete="off" error={e.detalle} ayuda={gasto ? undefined : 'Plata que entró y no es de una venta.'} />
            <div className="panel-dos">
              <Campo nombre="monto" rotulo="Monto" inputMode="decimal" defaultValue={m ? escribirPrecio(Math.abs(m.monto)) : ''} maxLength={16} autoComplete="off" error={e.monto} />
              <Campo nombre="fecha" rotulo="Fecha" type="date" min={sumarDias(d.dia, -365)} max={d.dia} defaultValue={m?.fecha ?? d.dia} error={e.fecha} />
            </div>
            {gasto && <Campo como="select" nombre="categoria" rotulo="Categoría" defaultValue={m?.categoria ?? CATEGORIAS_DE_GASTO[0]}>{categorias.map((c) => <option key={c}>{c}</option>)}</Campo>}
            <Fichas titulo="Medio de pago" nombre="medio" opciones={m && !d.medios.some((x) => x.valor === m.medioId) ? [...d.medios, { valor: m.medioId, nombre: m.medio }] : d.medios} valor={m?.medioId} error={e.medio} />
          </>
        ) : <p>{mostrarPrecio(m.monto)}, en {m.medio.toLowerCase()}, el {dia(m.fecha)}.</p>}
        {r?.tipo === 'aviso' && <AvisoALaVista por={r} clase="error">{r.aviso}</AvisoALaVista>}
        <div className="sumada-botones">{(gasto || !m) && <button type="submit" name="accion" value={que} className="boton principal" aria-busy={guardando}>Guardar</button>}<button className="boton secundario" {...cierra('plata')}>Volver</button></div>
        {m && <p><button type="submit" name="accion" value={gasto ? 'borrar-gasto' : 'borrar-ingreso'} className="texto-boton" onClick={(x) => { if (!confirm(`¿Borrar ${gasto ? 'este gasto' : 'este ingreso'} de ${mostrarPrecio(Math.abs(m.monto))}?`)) x.preventDefault(); }}>{gasto ? 'Borrar este gasto' : 'Borrar este ingreso'}</button></p>}
      </Form>
    </Hoja>
  );
}

/** Lo que se puso en prendas y cuánto volvió. No depende del mes: mira todas las compras. */
function Invertido({ compras, hoy: este }: { compras: Compra[]; hoy: string }) {
  const t = sumarCompras(compras);
  if (!t.unidades) return null;
  const r = recuperoDe(t);
  return (
    <section className="panel-seccion" aria-labelledby="z-invertido">
      <h2 id="z-invertido" className="subtitulo">Lo invertido en prendas</h2>
      {t.invertido === 0 ? <p className="suave">Cargá el costo de las prendas y acá vas a ver cuánto falta recuperar.</p> : (
        <>
          <p className="bajada">Recuperaron <strong className="precio">{mostrarPrecio(t.recuperado)}</strong> de <span className="precio">{mostrarPrecio(t.invertido)}</span>.</p>
          <div className="medidor" role="img" aria-label={`${Math.min(100, r.porcentaje)} por ciento recuperado`}><i style={{ width: `${Math.min(100, r.porcentaje)}%` }} /></div>
          <p className="suave">{r.faltan === 0 ? 'Ya se recuperó todo: lo que se venda de acá en más es ganancia.' : <>Faltan {mostrarPrecio(r.faltan)}.{t.reservado > 0 && ` Con lo reservado, ${mostrarPrecio(r.faltanConReservas)}.`}{r.prendasParaRecuperar !== null && r.prendasParaRecuperar > 0 && (r.alcanza ? ` Son unas ${r.prendasParaRecuperar} prendas más, al precio promedio de lo que queda.` : ' Vendiendo todo lo que queda no alcanza.')}</>}</p>
        </>
      )}
      <dl className="cuentas invertido">
        <div><dt>Para vender</dt><dd>{t.libres === 1 ? '1 prenda' : `${t.libres} prendas`}</dd></div>
        <div><dt>Lo que costó eso</dt><dd className="precio">{mostrarPrecio(t.stockACosto)}</dd></div>
        <div><dt>A precio de venta</dt><dd className="precio">{mostrarPrecio(t.stockAPrecio)}</dd></div>
      </dl>
      {t.sinCosto > 0 && <p className="suave">{t.sinCosto === 1 ? 'A 1 prenda le' : `A ${t.sinCosto} prendas les`} falta el costo.</p>}
      {compras.length > 1 && (
        <details className="mas-datos">
          <summary>Viaje por viaje</summary>
          <ul className="movimientos de-dos">{compras.map((c) => (
            <li key={c.viaje?.id ?? ''}>
              <div className="venta-cabeza"><p>{c.viaje?.nombre ?? 'Sin viaje'}</p><p className="precio">{mostrarPrecio(c.recuperado)}<span className="suave"> de {mostrarPrecio(c.invertido)}</span></p></div>
              <p className="suave"><Datos de={[c.viaje?.fecha && dia(c.viaje.fecha, este), c.unidades === 1 ? '1 prenda' : `${c.unidades} prendas`, c.vendidas === 1 ? '1 vendida' : `${c.vendidas} vendidas`]} /></p>
            </li>
          ))}</ul>
        </details>
      )}
    </section>
  );
}
