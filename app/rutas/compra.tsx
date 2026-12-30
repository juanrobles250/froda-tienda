import { randomUUID } from 'node:crypto';
import { useEffect, useReducer, useRef, useState } from 'react';
import { data, Form, Link, redirect, useNavigation, useRouteLoaderData } from 'react-router';
import { confirmarPedido } from '../aplicacion/confirmar-pedido.ts';
import { quitarDeLaBolsa } from '../dominio/bolsa.ts';
import { PROVINCIAS, revisarContacto, revisarDireccion } from '../dominio/contacto.ts';
import { mostrarPrecio, sumar } from '../dominio/dinero.ts';
import { costoDeEnvio, entregasPosibles, minutosDeReserva, pagosPosibles, totalDe } from '../dominio/entrega.ts';
import type { Entrega, Pago } from '../dominio/pedido.ts';
import { duracion } from '../dominio/plazo.ts';
import { nombreTalle } from '../dominio/prenda.ts';
import { sinViuda } from '../dominio/texto.ts';
import { Campo, Elegir, Opcion, useFocoEnError } from '../presentacion/componentes/campos.tsx';
import { FotoPrenda } from '../presentacion/componentes/foto.tsx';
import { sinPerderLoEscrito, siCambio } from '../presentacion/sin-conexion.ts';
import { useLoYaEscrito } from '../presentacion/temprano.ts';
import { anotar } from '../infraestructura/anotar.server.ts';
import type { loader as raiz } from '../root.tsx';
import { guardarBolsa, guardarCompra, siYaEntro, visitaDe } from '../visita.server.ts';
import type { Route } from './+types/compra';

export async function loader({ context, request }: Route.LoaderArgs) {
  await siYaEntro(context);
  const { servicios: s, bolsa, persona, compra, ajustes: leerAjustes } = visitaDe(context);
  const lineas = await s.inventario.lineas(bolsa);
  const sirven = lineas.length === bolsa.length && lineas.every((l) => l.prenda.talles.some((t) => t.id === l.talleId && t.libres > 0));
  if (!sirven) throw redirect('/bolsa');
  const [ajustes, yo] = await Promise.all([leerAjustes(), persona()]);
  const intento = compra ?? randomUUID();
  // Lo que el navegador pide por adelantado no empieza la compra: si no, quedaría guardado un número y el formulario tendría otro.
  const adelantado = /prefetch/.test(request.headers.get('Sec-Purpose') ?? request.headers.get('Purpose') ?? '');
  return data({ lineas: bolsa.map((id) => lineas.find((l) => l.talleId === id)!), ajustes, mail: yo?.mail ?? '', perfil: yo ? await s.cuenta(yo.id).perfil() : null, intento }, compra || adelantado ? {} : { headers: { 'Set-Cookie': await guardarCompra(intento) } });
}

export async function action({ request, context }: Route.ActionArgs) {
  const { servicios: s, bolsa, conexion, persona, sitio } = visitaDe(context);
  const f = await request.formData();
  const t = (k: string) => String(f.get(k) ?? '').trim().slice(0, 500);
  const total = t('totalVisto');
  const r = await confirmarPedido(s, {
    intento: t('intento'), nombre: t('nombre'), mail: t('mail'), telefono: t('telefono'), entrega: t('entrega'), zona: t('zona'), pago: t('pago'),
    direccion: { calle: t('calle'), piso: t('piso'), localidad: t('localidad'), provincia: t('provincia'), codigoPostal: t('codigoPostal'), indicaciones: t('indicaciones') },
    totalVisto: /^\d{1,12}$/.test(total) ? Number(total) : null,
  }, bolsa, { clienta: (await persona())?.id ?? null, conexion });
  if (r.tipo === 'listo') {
    // El mail sale enseguida, pero la clienta no espera por él. Si falla, se reintenta cada minuto.
    void s.mantenimiento(sitio).catch((e: unknown) => anotar('mails', e));
    throw redirect(`/pedido/${r.codigo}${r.distinto ? '?antes' : ''}`, { headers: { 'Set-Cookie': await guardarCompra(t('intento')) } });
  }
  const sacar = r.tipo === 'aviso' ? r.sacar : undefined;
  return data(r, { status: r.tipo === 'errores' ? 422 : 409, ...(sacar ? { headers: { 'Set-Cookie': await guardarBolsa(context, quitarDeLaBolsa(bolsa, sacar)) } } : {}) });
}

export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  sinPerderLoEscrito(() => serverAction(), 'No pudimos guardar el pedido. Revisá tu conexión y probá de nuevo: tus datos siguen acá.');
export const shouldRevalidate = siCambio;

export const meta: Route.MetaFunction = () => [{ title: 'Tu compra · FRODA' }];

const TITULO_PAGO: Record<Pago, string> = { transferencia: 'Transferencia', efectivo: 'Efectivo en el showroom' };

export default function Compra(props: Route.ComponentProps) {
  if (props.loaderData.lineas.length) return <Formulario {...props} />;
  const { actionData: r } = props;
  // Se quedó sin prendas: la que quería la reservó otra clienta un momento antes, o entró con la bolsa vacía.
  return (
    <div className="pagina angosta">
      <h1 className="titulo">Tu compra</h1>
      <div className="vacio pila"><p className="bajada" role="status">{r?.tipo === 'aviso' ? `${r.aviso} Si la reserva vence, vuelve a la selección.` : 'Todavía no sumaste prendas.'}</p><Link to="/prendas" className="boton principal">Ver la selección</Link></div>
    </div>
  );
}

function Formulario({ loaderData: { lineas, ajustes, mail, perfil, intento: nuevo }, actionData }: Route.ComponentProps) {
  const form = useRef<HTMLFormElement>(null);
  const enviando = useNavigation().formAction?.startsWith('/compra') ?? false;
  const { conMails } = useRouteLoaderData<typeof raiz>('root')!;
  const [intento] = useState(nuevo); // El mismo mientras dure la compra: si se toca dos veces, es un solo pedido.
  const entregas = entregasPosibles(ajustes);
  const [entrega, setEntrega] = useState<Entrega | ''>(entregas.length === 1 ? entregas[0]! : '');
  const [zona, setZona] = useState(ajustes.zonas.length === 1 ? ajustes.zonas[0]!.id : '');
  const pagos = pagosPosibles(ajustes, entrega || 'retiro');
  const [elegido, setPago] = useState<Pago | ''>('');
  const pago = pagos.length === 1 ? pagos[0]! : elegido && pagos.includes(elegido) ? elegido : '';
  const [errores, setErrores] = useState<Record<string, string>>(actionData?.tipo === 'errores' ? actionData.errores : {});
  const [fallo, setFallo] = useState<object>(); // Cambia solo al intentar confirmar: el foco no salta mientras corrige.
  const [aviso, setAviso] = useState(actionData?.tipo === 'aviso' ? actionData.aviso : '');

  useEffect(() => {
    if (!actionData) return;
    const e = actionData.tipo === 'errores' ? actionData.errores : {};
    setErrores(e); setFallo(e);
    setAviso(actionData.tipo === 'aviso' ? actionData.aviso : '');
  }, [actionData]);
  useFocoEnError(form, fallo);
  useLoYaEscrito(form, (f) => {
    if (f.get('entrega')) setEntrega(f.get('entrega') as Entrega);
    if (f.get('pago')) setPago(f.get('pago') as Pago);
    if (f.get('zona')) setZona(String(f.get('zona')));
  });

  const subtotal = sumar(lineas.map((l) => l.prenda.precio));
  const envio = entrega ? costoDeEnvio(entrega, ajustes.zonas.find((z) => z.id === zona)) : null;
  const total = entrega ? totalDe(subtotal, envio as number | null | 'a_coordinar') : subtotal;
  const varias = lineas.length > 1;
  const plazo = duracion(minutosDeReserva(ajustes, pago || 'transferencia'));

  const revisar = (): Record<string, string> => {
    const f = new FormData(form.current!);
    const t = (k: string) => String(f.get(k) ?? '');
    const e: Record<string, string> = { ...revisarContacto({ nombre: t('nombre'), mail: t('mail'), telefono: t('telefono') }) };
    if (!entrega) e.entrega = 'Elegí cómo la querés recibir.';
    if (entrega && entrega !== 'retiro') Object.assign(e, revisarDireccion({ calle: t('calle'), piso: '', localidad: t('localidad'), provincia: t('provincia'), codigoPostal: '', indicaciones: '' }));
    if (entrega === 'zona' && !zona) e.zona = 'Elegí la zona de envío.';
    if (!pago) e.pago = 'Elegí cómo vas a pagar.';
    return e;
  };
  // Cuando ya hubo un error, se va borrando a medida que lo corrige. Antes de confirmar no se marca nada.
  const [cambios, contar] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const e = revisar();
    setErrores((antes) => { const quedan = Object.keys(antes).filter((k) => e[k]); return quedan.length === Object.keys(antes).length ? antes : Object.fromEntries(quedan.map((k) => [k, e[k]!])); });
  }, [cambios]);

  return (
    <div className="pagina compra">
      <h1 className="titulo">Tu compra</h1>
      <Form ref={form} method="post" noValidate onChange={contar}
        onSubmit={(e) => { setAviso(''); const x = revisar(); if (enviando) e.preventDefault(); else if (Object.keys(x).length) { e.preventDefault(); setErrores(x); setFallo(x); } }}>
        <input type="hidden" name="intento" value={intento} />
        <input type="hidden" name="totalVisto" value={total ?? ''} />
        <div className="compra-pasos">
          <section aria-labelledby="c-datos">
            <h2 id="c-datos" className="subtitulo">Tus datos</h2>
            {!mail && conMails && <p className="suave">¿Tenés cuenta? <Link className="enlace" to="/cuenta/entrar?volver=/compra">Entrá</Link> y los completamos. No hace falta tener una.</p>}
            <div className="grupo">
              <Campo nombre="nombre" rotulo="Nombre y apellido" autoComplete="name" autoCapitalize="words" maxLength={120} defaultValue={perfil?.nombre} error={errores.nombre} />
              <Campo nombre="mail" rotulo="Mail" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={200} defaultValue={mail} error={errores.mail} ayuda={conMails ? 'Te mandamos el pedido y cómo sigue.' : 'Queda en tu pedido, por si tenemos que escribirte.'} />
              <Campo nombre="telefono" rotulo="Teléfono" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} defaultValue={perfil?.telefono} error={errores.telefono} ayuda="Con característica. Lo usamos solo por este pedido." />
            </div>
          </section>

          <section aria-labelledby="c-entrega">
            <h2 id="c-entrega" className="subtitulo">Cómo la{varias ? 's' : ''} querés recibir</h2>
            <Elegir titulo="Entrega" oculto error={errores.entrega}>
              {entregas.includes('zona') && <Opcion nombre="entrega" valor="zona" titulo="Envío a domicilio" precio={ajustes.zonas.length === 1 ? mostrarPrecio(ajustes.zonas[0]!.precio) : undefined} checked={entrega === 'zona'} onChange={() => setEntrega('zona')}>{ajustes.zonas.length === 1 ? [ajustes.zonas[0]!.nombre, ajustes.zonas[0]!.plazo].filter(Boolean).join(' · ') : 'El costo depende de la zona.'}</Opcion>}
              {entregas.includes('coordinar') && <Opcion nombre="entrega" valor="coordinar" titulo="Envío a coordinar" checked={entrega === 'coordinar'} onChange={() => setEntrega('coordinar')}>Te escribimos por WhatsApp para acordar el costo y el día.</Opcion>}
              {entregas.includes('retiro') && <Opcion nombre="entrega" valor="retiro" titulo="Retiro en el showroom" precio="Sin costo" checked={entrega === 'retiro'} onChange={() => setEntrega('retiro')}>{ajustes.retiroDireccion || '[DIRECCIÓN]'}. {ajustes.retiroHorario || '[HORARIO]'}</Opcion>}
            </Elegir>
            <div className="grupo compra-direccion">
              {ajustes.zonas.length > 1 ? (
                <div className="compra-zona">
                  <Campo como="select" nombre="zona" rotulo="Zona" defaultValue={zona} onChange={(e) => setZona(e.currentTarget.value)} error={errores.zona}>
                    <option value="">Elegí tu zona</option>
                    {ajustes.zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre} · {mostrarPrecio(z.precio)}</option>)}
                  </Campo>
                </div>
              ) : <input type="hidden" name="zona" value={zona} />}
              <Campo nombre="calle" rotulo="Calle y número" autoComplete="address-line1" maxLength={160} defaultValue={perfil?.direccion?.calle} error={errores.calle} />
              <Campo nombre="piso" rotulo="Piso y departamento" opcional autoComplete="address-line2" maxLength={60} defaultValue={perfil?.direccion?.piso} />
              <Campo nombre="localidad" rotulo="Localidad" autoComplete="address-level2" maxLength={100} defaultValue={perfil?.direccion?.localidad} error={errores.localidad} />
              <Campo como="select" nombre="provincia" rotulo="Provincia" autoComplete="address-level1" defaultValue={perfil?.direccion?.provincia ?? ''} error={errores.provincia}>
                <option value="">Elegí tu provincia</option>{PROVINCIAS.map((p) => <option key={p}>{p}</option>)}
              </Campo>
              <Campo nombre="codigoPostal" rotulo="Código postal" opcional autoComplete="postal-code" maxLength={12} defaultValue={perfil?.direccion?.codigoPostal} />
              <Campo nombre="indicaciones" rotulo="Indicaciones para la entrega" opcional maxLength={300} defaultValue={perfil?.direccion?.indicaciones} />
            </div>
          </section>

          <section aria-labelledby="c-pago">
            <h2 id="c-pago" className="subtitulo">Cómo vas a pagar</h2>
            <Elegir titulo="Pago" oculto error={errores.pago}>
              {pagos.map((p) => (
                <Opcion key={p} nombre="pago" valor={p} titulo={TITULO_PAGO[p]} checked={pago === p} onChange={() => setPago(p)}>
                  {p === 'transferencia' ? 'Al confirmar te mostramos los datos.' : 'Pagás cuando la retirás.'}
                </Opcion>
              ))}
            </Elegir>
          </section>
        </div>

        <section className="compra-resumen" aria-labelledby="c-resumen">
          <h2 id="c-resumen" className="subtitulo">Resumen</h2>
          <ul>
            {lineas.map(({ talleId, prenda: p }) => (
              <li key={talleId} className="resumen-linea">
                <FotoPrenda foto={p.fotos[0] ?? null} prenda={p} lugar="chica" adorno />
                <p><span className="nombre-prenda">{sinViuda(p.nombre)}</span><span className="suave">Talle {nombreTalle(p.talles.find((t) => t.id === talleId)!.nombre)}</span></p>
                <p className="precio">{mostrarPrecio(p.precio)}</p>
              </li>
            ))}
          </ul>
          <dl className="cuentas">
            <div><dt>{entrega === 'retiro' ? 'Retiro en el showroom' : 'Envío'}</dt><dd>{!entrega ? 'Elegí cómo recibirla' : envio === 'a_coordinar' ? 'A coordinar' : envio === 0 ? 'Sin costo' : mostrarPrecio(envio as number | null)}</dd></div>
            <div className="cuentas-total"><dt>Total</dt><dd className="precio" aria-live="polite">{mostrarPrecio(total)}</dd></div>
          </dl>
          <p>{`Al confirmar, te la${varias ? 's' : ''} guardamos ${plazo}${pago === 'efectivo' ? '. Escribinos para coordinar cuándo pasás.' : ' para que hagas la transferencia.'}`}</p>
          <div role="alert">{aviso && <p className="error">{aviso}</p>}</div>
          <button type="submit" className="boton principal ancho-total" aria-busy={enviando}>{enviando ? 'Confirmando' : 'Confirmar el pedido'}</button>
          <p className="suave">Usamos tus datos solo para este pedido. <Link className="enlace" to="/privacidad">Cómo los cuidamos</Link>.</p>
        </section>
      </Form>
    </div>
  );
}
