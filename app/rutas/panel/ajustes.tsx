import { useEffect, useRef, useState } from 'react';
import { data, Form, Link, replace, useFetcher, useNavigation } from 'react-router';
import { leerAjustes } from '../../aplicacion/leer-ajustes.ts';
import { faltaParaAbrir } from '../../dominio/apertura.ts';
import { copiaAtrasada } from '../../dominio/copia.ts';
import { escribirPrecio } from '../../dominio/dinero.ts';
import { duracion, fechaYHora } from '../../dominio/plazo.ts';
import { AlGuardar, Campo, Tilde, useErrores } from '../../presentacion/componentes/campos.tsx';
import { abre, cerrarHoja, cierra, Hoja } from '../../presentacion/componentes/hoja.tsx';
import { sinPerderLoEscrito } from '../../presentacion/sin-conexion.ts';
import { exigirAdministradora, visitaDe } from '../../visita.server.ts';
import { avisoDe } from './comun.server.ts';
import type { Route } from './+types/ajustes';

export async function loader({ context, request }: Route.LoaderArgs) {
  const a = await (await exigirAdministradora(context, '/panel/ajustes')).ajustes();
  const copia = visitaDe(context).servicios.copiaDelDia ? { ultima: a.ultimaCopia, atrasada: copiaAtrasada(a.ultimaCopia, a.desde, Date.now()) } : null;
  return { a, copia, vez: new URL(request.url).searchParams.get('guardada') ?? '' };
}

type Respuesta = { tipo: 'hecho' } | { tipo: 'errores'; errores: Record<string, string> } | ReturnType<typeof avisoDe>;
export async function action({ context, request }: Route.ActionArgs) {
  const panel = await exigirAdministradora(context, '/panel/ajustes');
  const f = await request.formData();
  const accion = f.get('accion');
  if (accion === 'abrir' || accion === 'cerrar') { await panel.abrirTienda(accion === 'abrir'); return data<Respuesta>({ tipo: 'hecho' }); }
  const [ids, precios, plazos] = [f.getAll('zona-id'), f.getAll('zona-precio'), f.getAll('zona-plazo')];
  const r = leerAjustes({
    texto: (k) => String(f.get(k) ?? ''), si: (k) => f.get(k) === 'si',
    zonas: f.getAll('zona-nombre').map((n, i) => ({ id: String(ids[i] ?? ''), nombre: String(n), precio: String(precios[i] ?? ''), plazo: String(plazos[i] ?? '') })),
  });
  if ('errores' in r) return data<Respuesta>({ tipo: 'errores', errores: r.errores }, { status: 422 });
  try { await panel.guardarAjustes(r.ajustes); } catch (e) { return data<Respuesta>(avisoDe(e), { status: 409 }); }
  return replace(`/panel/ajustes?guardada=${Date.now().toString(36)}`);
}
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction(), 'No pudimos guardar. Revisá tu conexión y probá de nuevo.');

export const meta: Route.MetaFunction = () => [{ title: 'Ajustes · Panel de FRODA' }];

export default function Ajustes({ loaderData: { a, copia, vez }, actionData }: Route.ComponentProps) {
  const form = useRef<HTMLFormElement>(null);
  const [sucia, setSucia] = useState('');
  const { errores, alCorregir } = useErrores(form, actionData?.tipo === 'errores' ? actionData.errores : undefined);
  const guardando = useNavigation().state !== 'idle';
  const cambio = sucia === `si${vez}`;
  return (
    <div className="pagina panel-angosto">
      <p><Link className="texto-boton" to="/panel/mas">Volver</Link></p>
      <h1 className="titulo">Ajustes</h1>
      <p className="suave">Lo que queda vacío se muestra entre corchetes en la tienda.</p>
      <Puerta abierta={a.abierta} falta={faltaParaAbrir(a)} />
      <Form id="f-ajustes" ref={form} method="post" noValidate preventScrollReset onChange={(e) => { setSucia(`si${vez}`); alCorregir(e); }}>
        <CamposDeAjustes key={vez} a={a} errores={errores} />
      </Form>
      {copia && (
        <section className="panel-seccion" aria-labelledby="j-copia">
          <h2 id="j-copia" className="subtitulo">Copia de seguridad</h2>
          <p className="suave">Se guarda sola todas las noches. {copia.ultima ? `La última, el ${fechaYHora(copia.ultima)}.` : 'Todavía no hay ninguna.'}</p>
          {copia.atrasada && <p className="error">Hace más de tres días que no se guarda. Avisale a quien cuida el sistema.</p>}
        </section>
      )}
      <div className="panel-guardar">
        <AlGuardar r={actionData} errores={errores}>{cambio ? 'Hay cambios sin guardar.' : vez && 'Guardamos los cambios.'}</AlGuardar>
        <div className="panel-guardar-botones"><button type="submit" form="f-ajustes" className="boton principal" aria-busy={guardando}>Guardar los ajustes</button></div>
      </div>
    </div>
  );
}

/** Abierta o cerrada al público (R42). Va aparte de los otros ajustes: se cambia en el momento y no toca lo que se está escribiendo. */
function Puerta({ abierta, falta }: { abierta: boolean; falta: string[] }) {
  const f = useFetcher<typeof clientAction>();
  const listo = f.state === 'idle' && f.data && f.data.tipo === 'hecho';
  useEffect(() => { if (f.data?.tipo === 'hecho') cerrarHoja('puerta'); }, [f.data]);
  return (
    <section className="panel-seccion" aria-labelledby="j-puerta">
      <h2 id="j-puerta" className="subtitulo">{abierta ? 'Abierta al público' : 'Cerrada al público'}</h2>
      <p className="suave">{abierta ? 'Cualquiera puede ver la selección y comprar.' : 'La tienda la ve solo el equipo. Quien no es del equipo encuentra una tapa con el WhatsApp y el Instagram.'}</p>
      <p className="puerta-botones"><button className="boton secundario chico" {...abre('puerta')}>{abierta ? 'Cerrarla' : 'Abrirla'}</button>{!abierta && <Link className="texto-boton" to="/pronto">Ver la tapa</Link>}</p>
      <p role="status" className="oculto">{listo && (abierta ? 'La tienda está abierta al público.' : 'La tienda está cerrada al público.')}</p>
      <Hoja id="puerta" borde="inferior" nombre={abierta ? 'Cerrar la tienda' : 'Abrir la tienda'} clase="sumada">
        <div className="hoja-cabeza"><p className="hoja-titulo">{abierta ? '¿Cerrar la tienda?' : '¿Abrir la tienda?'}</p></div>
        {abierta ? <p>Nadie más que el equipo va a ver la selección. Quien ya hizo un pedido o pidió una cita la sigue viendo con su enlace.</p>
          : <p>Cualquiera con la dirección va a poder ver la selección, reservar y pedir una cita.</p>}
        {!abierta && falta.length > 0 && <div className="aviso"><p className="fuerte">Todavía falta</p><ul className="falta">{falta.map((x) => <li key={x}>{x}</li>)}</ul></div>}
        {f.data?.tipo === 'aviso' && <p className="error" role="alert">{f.data.aviso}</p>}
        <f.Form method="post" className="sumada-botones">
          <button type="submit" name="accion" value={abierta ? 'cerrar' : 'abrir'} className="boton principal" aria-busy={f.state !== 'idle'}>{abierta ? 'Cerrarla' : 'Abrirla al público'}</button>
          <button className="boton secundario" {...cierra('puerta')}>{abierta ? 'Dejarla abierta' : 'Todavía no'}</button>
        </f.Form>
      </Hoja>
    </section>
  );
}

function CamposDeAjustes({ a, errores: e }: { a: Route.ComponentProps['loaderData']['a']; errores: Record<string, string> }) {
  const [zonas, setZonas] = useState(() => a.zonas.map((z) => ({ llave: z.id!, id: z.id ?? '', nombre: z.nombre, precio: z.precio === null ? '' : escribirPrecio(z.precio), plazo: z.plazo })));
  const proxima = useRef(0);
  const [version] = useState(a.version); // La de lo que se está viendo, aunque la página se actualice.
  return (
    <>
      <input type="hidden" name="version" value={version} />
      <section className="panel-seccion grupo" aria-labelledby="j-reserva">
        <h2 id="j-reserva" className="subtitulo">Reserva</h2>
        <Campo nombre="reservaMinutos" rotulo="Minutos que se guarda la prenda" inputMode="numeric" defaultValue={a.reservaMinutos} error={e.reservaMinutos} ayuda={`Ahora: ${duracion(a.reservaMinutos)}. Si no pagan, vuelve sola a la selección.`} />
        <Campo nombre="reservaEfectivoMinutos" rotulo="Minutos si paga en efectivo" opcional inputMode="numeric" defaultValue={a.reservaEfectivoMinutos ?? ''} error={e.reservaEfectivoMinutos} ayuda="Vacío, es el mismo plazo." />
      </section>
      <section className="panel-seccion grupo" aria-labelledby="j-pago">
        <h2 id="j-pago" className="subtitulo">Pagos</h2>
        <Tilde nombre="transferencia" titulo="Transferencia" puesto={a.transferencia} error={e.transferencia} />
        <Campo como="textarea" nombre="transferenciaDatos" rotulo="Datos para transferir" opcional rows={4} maxLength={600} defaultValue={a.transferenciaDatos} ayuda="Se ven solo dentro del pedido de cada clienta." />
        <Tilde nombre="efectivo" titulo="Efectivo en el showroom" puesto={a.efectivo}>Solo para quien retira.</Tilde>
      </section>
      <section className="panel-seccion grupo" aria-labelledby="j-entrega">
        <h2 id="j-entrega" className="subtitulo">Entrega</h2>
        <Tilde nombre="retiro" titulo="Retiro en el showroom" puesto={a.retiro} error={e.retiro} />
        <Campo nombre="retiroDireccion" rotulo="Dirección del showroom" opcional maxLength={200} defaultValue={a.retiroDireccion} />
        <Campo nombre="retiroHorario" rotulo="Horario del showroom" opcional maxLength={200} defaultValue={a.retiroHorario} />
        <Tilde nombre="coordinar" titulo="Envío a coordinar" puesto={a.coordinar}>El costo y el día se acuerdan por WhatsApp.</Tilde>
        <Tilde nombre="zonasActivas" titulo="Envío por zonas" puesto={a.zonasActivas} error={e.zonasActivas}>Con costo y plazo a la vista.</Tilde>
        {zonas.map((z, i) => (
          <div key={z.llave} className="panel-talle zona" role="group" aria-label={`Zona ${i + 1}`}>
            <input type="hidden" name="zona-id" value={z.id} />
            <Campo nombre="zona-nombre" rotulo="Zona" defaultValue={z.nombre} maxLength={80} error={e[`zona-nombre-${i}`]} />
            <Campo nombre="zona-precio" rotulo="Precio" opcional inputMode="decimal" defaultValue={z.precio} maxLength={16} placeholder="[PRECIO]" error={e[`zona-precio-${i}`]} />
            <Campo nombre="zona-plazo" rotulo="Plazo" opcional defaultValue={z.plazo} maxLength={80} />
            <button type="button" className="texto-boton" onClick={() => setZonas((l) => l.filter((x) => x.llave !== z.llave))}>Quitar esta zona</button>
          </div>
        ))}
        <p><button type="button" className="boton secundario chico" onClick={() => setZonas((l) => [...l, { llave: `n${proxima.current++}`, id: '', nombre: '', precio: '', plazo: '' }])}>Sumar una zona</button></p>
      </section>
      <section className="panel-seccion grupo" aria-labelledby="j-contacto">
        <h2 id="j-contacto" className="subtitulo">Contacto</h2>
        <Campo nombre="whatsapp" rotulo="WhatsApp" opcional inputMode="tel" defaultValue={a.whatsapp} maxLength={24} error={e.whatsapp} ayuda="Con 549 adelante." />
        <Campo nombre="instagram" rotulo="Instagram" opcional defaultValue={a.instagram} maxLength={40} autoCapitalize="none" spellCheck={false} />
        <Campo nombre="atencionMail" rotulo="Mail de atención" opcional type="email" inputMode="email" defaultValue={a.atencionMail} maxLength={200} error={e.atencionMail} />
        <Campo nombre="atencionArea" rotulo="Quién responde los reclamos" opcional defaultValue={a.atencionArea} maxLength={120} ayuda="La ley pide decirlo, junto con el horario." />
        <Campo nombre="atencionHorario" rotulo="Horario de atención" opcional defaultValue={a.atencionHorario} maxLength={120} />
      </section>
      <section className="panel-seccion grupo" aria-labelledby="j-cambios">
        <h2 id="j-cambios" className="subtitulo">Cambios</h2>
        <Campo nombre="cambioDias" rotulo="Días para cambiar" inputMode="numeric" defaultValue={a.cambioDias} maxLength={3} error={e.cambioDias} ayuda="Corridos, desde que la recibe. Con esto el panel avisa qué cambios siguen vigentes." />
        <Campo como="textarea" nombre="cambiosTexto" rotulo="Política de cambios" opcional rows={5} maxLength={1500} defaultValue={a.cambiosTexto} />
      </section>
    </>
  );
}
