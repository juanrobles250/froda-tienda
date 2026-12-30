import { useEffect, useRef, useState } from 'react';
import { Link, useFetcher, useRouteLoaderData } from 'react-router';
import { ordenar } from '../dominio/catalogo.ts';
import { mostrarPrecio } from '../dominio/dinero.ts';
import { urlDePrevia } from '../dominio/foto.ts';
import { enlaceWhatsApp } from '../dominio/pedido.ts';
import { disponibilidad, nombreTalle, resumir, textoUnidades } from '../dominio/prenda.ts';
import { sinViuda } from '../dominio/texto.ts';
import { FotoPrenda } from '../presentacion/componentes/foto.tsx';
import { FotoPrincipal, OtrasFotos, Visor } from '../presentacion/componentes/galeria.tsx';
import { abrirHoja, cierra, Hoja } from '../presentacion/componentes/hoja.tsx';
import { IconoFlecha } from '../presentacion/componentes/iconos.tsx';
import { fotoPrevia, Grilla, recordar } from '../presentacion/componentes/tarjeta.tsx';
import { siCambio, sinPerderLoEscrito } from '../presentacion/sin-conexion.ts';
import { useLoYaEscrito } from '../presentacion/temprano.ts';
import type { loader as raiz } from '../root.tsx';
import { visitaDe } from '../visita.server.ts';
import type { Route } from './+types/ficha';
import { cambiarBolsa } from './bolsa.server.ts';

export async function loader({ params, context }: Route.LoaderArgs) {
  const { servicios: s, bolsa: enBolsa, sitio, ajustes: leerAjustes } = visitaDe(context);
  const [ficha, ajustes] = await Promise.all([s.inventario.ficha(params.slug), leerAjustes()]);
  if (!ficha) throw new Response('No está', { status: 404 });
  const { combina, colores, ...prenda } = ficha;
  const estado = disponibilidad(prenda);
  // Si ya no se puede comprar, se muestran otras del mismo tipo o, si no hay, lo que combina o lo más nuevo.
  let [otras, queSon] = [combina, 'Con qué va'];
  if (estado !== 'disponible' || !combina.length) {
    queSon = estado === 'disponible' ? 'Más de la selección' : 'Con la misma idea';
    const demas = ordenar(await s.inventario.catalogo()).filter((p) => p.id !== prenda.id && disponibilidad(p) === 'disponible');
    otras = [...demas.filter((p) => p.tipo === prenda.tipo), ...combina, ...demas].filter((p, i, l) => l.findIndex((x) => x.id === p.id) === i);
  }
  return {
    prenda, estado, colores: colores.map(({ id, slug, nombre, color, fotos }) => ({ id, slug, nombre, color, foto: fotos[0] ?? null })), otras: otras.slice(0, 4).map(resumir), queSon, sitio, enBolsa: prenda.talles.filter((t) => enBolsa.includes(t.id)).map((t) => t.id),
    entrega: { retiro: ajustes.retiro, direccion: ajustes.retiroDireccion, horario: ajustes.retiroHorario, zonas: ajustes.zonas, coordinar: ajustes.coordinar }, cambios: ajustes.cambiosTexto,
  };
}

export const shouldRevalidate = siCambio;

/** Suma desde su propia página: si fuera desde la de la bolsa, al tocar el botón habría que traerla primero. */
export const action = ({ request, context }: Route.ActionArgs) => cambiarBolsa(request, context);
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => sinPerderLoEscrito(() => serverAction());

export const meta: Route.MetaFunction = ({ loaderData: d }) => {
  if (!d) return [{ title: 'FRODA' }];
  const { prenda: p, sitio } = d;
  const descripcion = p.descripcion.split(/\n/)[0] || `${p.nombre}, ${p.color.toLowerCase()}.`;
  return [
    { title: `${p.nombre} · FRODA` }, { name: 'description', content: descripcion }, { property: 'og:title', content: p.nombre }, { property: 'og:description', content: descripcion },
    { property: 'og:type', content: 'product' }, { property: 'og:url', content: `${sitio}/prendas/${p.slug}` }, ...(p.fotos[0] ? [{ property: 'og:image', content: sitio + urlDePrevia(p.fotos[0]) }] : []),
  ];
};

export default function Ficha({ loaderData }: Route.ComponentProps) {
  // Una ficha por prenda: al pasar de una a otra, la galería y el talle elegido empiezan de cero.
  return <Contenido key={loaderData.prenda.id} {...loaderData} />;
}

function Contenido({ prenda, estado, colores, otras, queSon, sitio, enBolsa, entrega, cambios }: Route.ComponentProps['loaderData']) {
  const { whatsapp, citas, enBolsa: total } = useRouteLoaderData<typeof raiz>('root')!;
  const enviar = useFetcher<typeof action>();
  const [previa] = useState(() => fotoPrevia(prenda.slug));
  const quedan = prenda.talles.filter((t) => t.libres > 0);
  const [talle, setTalle] = useState(quedan.length === 1 ? quedan[0]!.id : '');
  const [falta, setFalta] = useState(false);
  const primero = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useLoYaEscrito(form, (f) => { if (f.get('talle')) setTalle(String(f.get('talle'))); });
  const unidades = textoUnidades(prenda);
  const hayTalles = prenda.talles.length > 1;
  const yaEsta = enBolsa.includes(talle) || (!hayTalles && enBolsa.length > 0);
  const consulta = enlaceWhatsApp(whatsapp, `Hola, quiero consultar por: ${prenda.nombre}. ${sitio}/prendas/${prenda.slug}`);
  const respuesta = enviar.data;

  useEffect(() => { if (enviar.state === 'idle' && respuesta?.tipo === 'sumada') abrirHoja('sumada'); }, [enviar.state, respuesta]);

  const boton = estado !== 'disponible' ? whatsapp && <a className="boton secundario" href={consulta}>Preguntar por WhatsApp</a>
    : yaEsta ? <Link className="boton principal" to="/bolsa">Ver la bolsa</Link>
    : <button form="comprar" type="submit" className="boton principal" aria-busy={enviar.state !== 'idle'}>Sumar a la bolsa</button>;

  return (
    <>
      <article className="ficha">
        <FotoPrincipal prenda={prenda} previa={previa} />
        <div className="ficha-datos ancho">
          <h1>{sinViuda(prenda.nombre)}</h1>
          <p className={estado === 'disponible' ? 'ficha-precio precio en-barra' : 'ficha-precio precio'}>{mostrarPrecio(prenda.precio)}</p>
          {unidades && <p className="ficha-unidades etiqueta volanta">{unidades}</p>}

          {estado === 'disponible' ? (
            /* Si el programa todavía no cargó, se suma igual y se ve la bolsa. */
            <form ref={form} id="comprar" method="post" action="/bolsa" className="ficha-comprar" onSubmit={(e) => {
              e.preventDefault();
              if (talle) void enviar.submit(e.currentTarget, { method: 'post', action: `/prendas/${prenda.slug}` });
              else { setFalta(true); primero.current?.focus(); }
            }}>
              <input type="hidden" name="accion" value="sumar" />
              {hayTalles ? (
                <fieldset aria-describedby={falta ? 'falta-talle' : undefined}>
                  <legend className="rotulo">Talle</legend>
                  <div className="pastillas">
                    {prenda.talles.map((t) => {
                      const sirve = t.libres > 0;
                      return (
                        <label key={t.id} className="pastilla">
                          <input ref={sirve && t.id === quedan[0]?.id ? primero : undefined} type="radio" name="talle" value={t.id} disabled={!sirve} checked={talle === t.id} onChange={() => { setTalle(t.id); setFalta(false); }} />
                          {nombreTalle(t.nombre)}{!sirve && <span className="oculto">, {t.reservada ? 'reservado' : 'vendido'}</span>}
                        </label>
                      );
                    })}
                  </div>
                  {falta && <p id="falta-talle" className="error" role="alert">Elegí el talle.</p>}
                </fieldset>
              ) : <><p><span className="fuerte">Talle</span> {nombreTalle(prenda.talles[0]!.nombre)}</p><input type="hidden" name="talle" value={talle} /></>}
            </form>
          ) : (
            <div className="aviso ficha-aviso">
              <p className="fuerte">{estado === 'reservada' ? 'Reservada' : 'Vendida'}</p>
              <p>{estado === 'reservada' ? 'Esta prenda está reservada. Si se libera, vuelve a estar disponible acá.' : `Esta pieza ya se vendió.${otras.length ? ' Te mostramos otras con la misma idea.' : ''}`}</p>
            </div>
          )}

          {boton && <div className="ficha-boton">{boton}</div>}
          <div role="status" className="ficha-estado">{respuesta && 'aviso' in respuesta && <p className="error">{respuesta.aviso}</p>}</div>

          {colores.length > 0 && (
            <section className="ficha-colores" aria-labelledby="colores">
              <h2 id="colores" className="rotulo-sans">También en</h2>
              <ul>{colores.map((c) => <li key={c.id} data-prenda><FotoPrenda foto={c.foto} prenda={c} lugar="chica" adorno /><Link to={`/prendas/${c.slug}`} prefetch="intent" onClick={recordar}>{c.color}</Link></li>)}</ul>
            </section>
          )}

          {prenda.descripcion && <p className="ficha-descripcion parrafo renglones">{prenda.descripcion}</p>}

          {prenda.talles.some((t) => t.medidas) && (
            <section className="ficha-medidas" aria-label="Medidas">
              <h2 className="rotulo-sans">Medidas</h2>
              <dl>{prenda.talles.filter((t) => t.medidas).map((t) => <div key={t.id}>{hayTalles && <dt className="fuerte">Talle {nombreTalle(t.nombre)}</dt>}<dd className="renglones">{t.medidas}</dd></div>)}</dl>
            </section>
          )}

          <div className="plegables">
            {citas && estado === 'disponible' && <Link className="plegable-enlace" to={`/cita?prenda=${prenda.slug}`}>Probártela en el showroom<IconoFlecha /></Link>}
            <details name="mas">
              <summary>Envío y retiro</summary>
              <ul className="pila">
                {entrega.zonas.map((z) => <li key={z.id}>{z.nombre}: {mostrarPrecio(z.precio)}. {z.plazo}</li>)}
                {entrega.coordinar && <li>También coordinamos el envío con vos.</li>}
                {entrega.retiro && <li>Retiro en el showroom, sin costo: {entrega.direccion || '[DIRECCIÓN]'}. {entrega.horario || '[HORARIO]'}</li>}
              </ul>
            </details>
            <details name="mas"><summary>Cambios</summary><p>{cambios || '[POLÍTICA DE CAMBIOS]'}</p></details>
            {whatsapp && <details name="mas"><summary>¿Dudás con el talle o el color?</summary><p>Escribinos y te pasamos las medidas o más fotos.</p><p><a className="texto-boton" href={consulta}>Preguntar por WhatsApp</a></p></details>}
          </div>

        </div>
        <OtrasFotos prenda={prenda} />
        {/* En el celular el precio y el botón quedan siempre a mano, abajo. En la computadora van con los datos. */}
        {boton && <div className="barra-compra">{estado === 'disponible' && <p className="barra-precio precio" aria-hidden="true">{mostrarPrecio(prenda.precio)}</p>}{boton}</div>}
      </article>

      {otras.length > 0 && (
        <section className="seccion" aria-labelledby="otras">
          <div className="cabeza ancho"><h2 id="otras" className="titulo">{queSon}</h2></div>
          <Grilla prendas={otras} corta parejas />
        </section>
      )}
      <div className="aire" />

      <Visor prenda={prenda} />
      <Hoja id="sumada" borde="inferior" nombre="Sumada a la bolsa" clase="sumada">
        <div className="hoja-cabeza"><p className="hoja-titulo">La sumamos a tu bolsa</p></div>
        <div className="sumada-prenda">
          <FotoPrenda foto={prenda.fotos[0] ?? null} prenda={prenda} lugar="chica" adorno />
          <div><p className="nombre-prenda">{sinViuda(prenda.nombre)}</p><p className="suave">Talle {nombreTalle(prenda.talles.find((t) => t.id === talle)?.nombre ?? null)}</p><p className="precio">{mostrarPrecio(prenda.precio)}</p></div>
        </div>
        <p className="suave">La prenda se reserva cuando confirmás el pedido.</p>
        {/* Con una sola prenda, la bolsa sería un paso de más: la compra ya muestra el resumen. */}
        <div className="sumada-botones">{total > 1 ? <Link className="boton principal" to="/bolsa">Ver la bolsa</Link> : <Link className="boton principal" to="/compra">Continuar con la compra</Link>}<button className="boton secundario" {...cierra('sumada')}>Seguir mirando</button></div>
      </Hoja>
    </>
  );
}
