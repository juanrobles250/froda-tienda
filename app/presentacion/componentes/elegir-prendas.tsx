import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { leerCodigo } from '../../dominio/codigo.ts';
import { mostrarPrecio } from '../../dominio/dinero.ts';
import { hasta } from '../../dominio/plazo.ts';
import { nombreTalle, sinDefinir } from '../../dominio/prenda.ts';
import { sinViuda } from '../../dominio/texto.ts';
import { buscarPrendas, ESTADO_VENTA, leida, NOMBRE_CANAL, porModelo, type PrendaParaVender, type QuienLaTiene, type TalleParaVender } from '../../dominio/venta.ts';
import { Datos } from './datos.tsx';
import { Escanear } from './escanear.tsx';
import { FotoPrenda } from './foto.tsx';
import { abrirHoja, cierra, Hoja } from './hoja.tsx';
import { Link } from 'react-router';

export interface Elegida { prenda: PrendaParaVender; talle: TalleParaVender }
/** Encuentra un talle en la lista. Vacío: ya no está para vender. */
export function talleEn(prendas: PrendaParaVender[], id: string): Elegida | null {
  for (const prenda of prendas) for (const talle of prenda.talles) if (talle.id === id) return { prenda, talle };
  return null;
}

interface ParaVender {
  /** Suma una unidad de la etiqueta que se leyó. */
  alSumar(e: Elegida): void;
  /** El código con el que se entró, leído con la cámara del teléfono. `null` si no hay. */
  codigo: string | null;
  /** Se volvió a entrar para usar la cámara. */
  escanear: boolean;
  alEntrar(): void;
}

/** La lista para elegir qué se lleva: se busca escribiendo y se toca el talle, o se lee la etiqueta. Lo reservado se ve, con quién lo tiene.
    Un lector de códigos es un teclado: escribe el código en el buscador y termina con Enter. */
export function ElegirPrendas({ prendas, elegidas, alTocar, ahora, pocas = false, vender, children }: { prendas: PrendaParaVender[]; elegidas: string[]; alTocar(e: Elegida): void; ahora: number; pocas?: boolean; vender?: ParaVender; children?: React.ReactNode }) {
  const [buscar, setBuscar] = useState('');
  const [cuantas, setCuantas] = useState(pocas ? 4 : 24);
  const [tomada, setTomada] = useState<Elegida | null>(null);
  const [dice, setDice] = useState('');
  const campo = useRef<HTMLInputElement>(null);
  const texto = useDeferredValue(buscar);
  const halladas = useMemo(() => {
    const l = buscarPrendas(prendas, texto);
    const hay = (p: PrendaParaVender) => p.talles.some((t) => t.libres > 0);
    // Los colores de un modelo van juntos. El que sigue a otro no repite el nombre.
    return porModelo([...l.filter(hay), ...l.filter((p) => !hay(p))]).flatMap((g) => g.map((p, i) => ({ p, repite: i > 0 && p.nombre === g[i - 1]!.nombre, sigue: i < g.length - 1 })));
  }, [prendas, texto]);

  /** Hace lo que corresponde con una etiqueta y lo cuenta. Sin un código, `null`: es una búsqueda. */
  const leer = (escrito: string): { dice: string; sigue: boolean; que: string; elegida?: Elegida } | null => {
    const codigo = leerCodigo(escrito);
    if (!codigo) return null;
    const r = leida(prendas, codigo, elegidas);
    if (r.que === 'no-esta') return { que: r.que, sigue: true, dice: `${codigo} no está para vender.` };
    if (r.que === 'elegir') { setBuscar(r.prenda.codigo); return { que: r.que, sigue: false, dice: `Elegí el ${r.colores ? 'color y el talle' : 'talle'} de ${r.prenda.nombre}.` }; }
    const [elegida, cual] = [{ prenda: r.prenda, talle: r.talle }, [r.prenda.nombre, ...(sinDefinir(r.prenda.color) ? [] : [r.prenda.color.toLowerCase()]), `talle ${nombreTalle(r.talle.nombre)}`].join(', ')];
    if (r.que === 'reservada') return { que: r.que, sigue: true, dice: `Está reservada: ${cual}.`, elegida };
    if (r.que === 'puesta' || (!vender && elegidas.includes(r.talle.id))) return { que: 'puesta', sigue: true, dice: `Ya está en la cuenta: ${cual}.` };
    (vender?.alSumar ?? alTocar)(elegida);
    return { que: 'suma', sigue: true, dice: `Sumamos ${cual}.` };
  };
  const alEscribir = (escrito: string) => {
    const r = leer(escrito);
    if (!r) return;
    setDice(r.dice);
    if (r.que === 'elegir') return;
    // Queda listo para la próxima etiqueta. Si no está, se ve qué se leyó y lo que se lea después lo pisa.
    if (r.que === 'no-esta') campo.current?.select(); else setBuscar('');
    if (r.que === 'reservada') { setTomada(r.elegida!); abrirHoja('tomada'); }
  };
  const codigo = vender?.codigo ?? null;
  const entro = useRef('');
  useEffect(() => { if (codigo && entro.current !== codigo) { entro.current = codigo; alEscribir(codigo); vender!.alEntrar(); } }, [codigo]);
  // En la computadora el buscador ya está listo para escribir o para el lector. En el celular no: abriría el teclado encima de la lista.
  const conLector = !!vender;
  useEffect(() => {
    if (!conLector) return;
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) campo.current?.focus({ preventScroll: true });
    // Si lo último fue tocar un botón, lo que escribe el lector va igual al buscador: su Enter apretaría ese botón otra vez.
    const alTeclear = (e: KeyboardEvent) => {
      const donde = e.target as Element;
      if (e.key.length !== 1 || e.key === ' ' || e.ctrlKey || e.metaKey || e.altKey || donde.matches('input:not([type=radio], [type=checkbox]), textarea, select') || document.querySelector('dialog[open]')) return;
      campo.current?.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', alTeclear);
    return () => document.removeEventListener('keydown', alTeclear);
  }, [conLector]);
  return (
    <>
      <div className={vender ? 'elegir-buscar con-camara' : 'elegir-buscar'}>
        <label htmlFor="elegir" className="oculto">Buscar una prenda</label>
        <input ref={campo} id="elegir" type="search" className="entrada" placeholder="Nombre, código, color o talle" value={buscar} onChange={(e) => { setDice(''); setBuscar(e.currentTarget.value); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); alEscribir(e.currentTarget.value); } }}
          autoComplete="off" enterKeyHint="search" maxLength={120} />
        {vender && <Escanear alLeer={(t) => leer(t) ?? { dice: 'Eso no es una etiqueta de FRODA.', sigue: true }} puestas={elegidas.length} alEntrar={vender.escanear} />}
        <p role="status" className="elegir-dice">{dice}</p>
      </div>
      <p role="status" className="oculto">{texto && !dice && `${halladas.length} para «${texto}»`}</p>
      {halladas.length === 0 && <p className="panel-vacio">{texto ? `No hay nada para vender con «${texto}».` : 'No hay prendas para vender.'}</p>}
      <ul className="elegir">
        {halladas.slice(0, cuantas).map(({ p, repite, sigue }) => (
          <li key={p.id} className={sigue ? 'renglon sigue' : 'renglon'}>
            <FotoPrenda foto={p.foto} prenda={p} lugar="chica" adorno />
            <div>
              <p className="elegir-nombre">{repite ? `En ${p.color.toLowerCase()}` : sinViuda(p.nombre)}</p>
              <p className="suave"><Datos de={[p.codigo, !repite && p.color, <span className="precio">{mostrarPrecio(p.precio)}</span>]} /></p>
              <div className="fichas" role="group" aria-label={`Talles de ${p.nombre}, ${p.color}`}>
                {p.talles.map((t) => {
                  const puestas = elegidas.filter((x) => x === t.id).length;
                  const libre = t.libres > 0 || puestas > 0;
                  return (
                    <button key={t.id} type="button" className={`talle-op${libre ? '' : ' tomada'}`} aria-pressed={libre ? puestas > 0 : undefined} aria-haspopup={libre ? undefined : 'dialog'}
                      onClick={() => { setDice(''); if (libre) alTocar({ prenda: p, talle: t }); else { setTomada({ prenda: p, talle: t }); abrirHoja('tomada'); } }}>
                      <span className="oculto">Talle </span>{nombreTalle(t.nombre)}{puestas > 1 ? ` × ${puestas}` : !libre ? <small> Reservada</small> : t.libres > 1 && !puestas ? <small> Hay {t.libres}</small> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {halladas.length > cuantas && <p className="elegir-mas"><button type="button" className="texto-boton" onClick={() => setCuantas((n) => n + 24)}>Ver más prendas</button></p>}
      {children}
      <Hoja id="tomada" borde="inferior" nombre="Quién la tiene reservada" clase="sumada">
        <div className="hoja-cabeza"><p className="hoja-titulo">Está reservada</p></div>
        {tomada && <Reservada {...tomada} reservas={tomada.talle.reservas} ahora={ahora} />}
        <div className="sumada-botones"><button className="boton secundario" {...cierra('tomada')}>Elegir otra</button></div>
      </Hoja>
    </>
  );
}

/** Quién tiene la prenda y cómo seguir. Si la que está adelante es la misma clienta, la venta se cobra desde ahí. */
export function Reservada({ prenda, talle, reservas, ahora }: { prenda: { nombre: string }; talle: { nombre: string | null }; reservas: QuienLaTiene[]; ahora: number }) {
  return (
    <div className="tomada-detalle">
      <p>{prenda.nombre}, talle {nombreTalle(talle.nombre)}.</p>
      {reservas.map((r) => (
        <div key={r.id} className="aviso">
          <p className="fuerte">{r.nombre || 'Sin nombre'}</p>
          <p>{NOMBRE_CANAL[r.canal]}, venta {r.numero}. {r.estado === 'reservado' ? `Reservada ${r.hasta ? `hasta ${hasta(r.hasta, ahora)}` : 'con seña'}` : ESTADO_VENTA[r.estado]}.</p>
          <p><Link className="texto-boton" to={`/panel/pedidos/${r.id}`}>Ver esa venta</Link></p>
        </div>
      ))}
      <p className="suave">Si la clienta es la misma, cobrala desde esa venta.</p>
    </div>
  );
}
