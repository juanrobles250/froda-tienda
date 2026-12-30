import encodeQR from 'qr';
import { contenidoDelQr } from '../../dominio/codigo.ts';
import { mostrarPrecio } from '../../dominio/dinero.ts';
import { nombreTalle } from '../../dominio/prenda.ts';
import { Monograma } from './logo.tsx';

/** Una etiqueta de 50 × 30 mm: la de un talle de una prenda. */
export interface ParaEtiqueta { codigo: string; nombre: string; color: string; talle: string | null; precio: number | null }

const [LADO, PUNTO] = [16.5, 0.125]; // Milímetros. Una impresora de etiquetas pone ocho puntos por milímetro.
const dibujos = new Map<string, { modulos: number; mm: number; d: string }>();
/** El QR en un solo dibujo, para que no queden líneas blancas entre los cuadraditos. Cada uno mide una cantidad entera de puntos de la impresora: así ninguno sale más fino que otro. */
function dibujoDelQr(texto: string) {
  const hecho = dibujos.get(texto);
  if (hecho) return hecho;
  const filas = encodeQR(texto, 'raw', { ecc: 'medium', border: 1 }).slice(1, -1).map((f) => f.slice(1, -1));
  let d = '';
  filas.forEach((f, y) => { for (let x = 0; x < f.length; x++) if (f[x]) { let n = 1; while (f[x + n]) n++; d += `M${x} ${y}h${n}v1h-${n}z`; x += n; } });
  const listo = { modulos: filas.length, mm: Math.floor(LADO / filas.length / PUNTO) * PUNTO * filas.length, d };
  dibujos.set(texto, listo);
  return listo;
}

export function Etiqueta({ e, sitio, conPrecio }: { e: ParaEtiqueta; sitio: string; conPrecio: boolean }) {
  const qr = dibujoDelQr(contenidoDelQr(e.codigo, sitio));
  const talle = nombreTalle(e.talle);
  return (
    <div className="etiqueta-50">
      <div className="e50-codigo">
        <svg viewBox={`0 0 ${qr.modulos} ${qr.modulos}`} style={{ width: `calc(${qr.mm} * var(--mm))` }} shapeRendering="crispEdges" aria-hidden="true"><path d={qr.d} /></svg>
        <p>{e.codigo}</p>
      </div>
      <div className="e50-dice">
        <div className="e50-arriba"><span className="e50-logo"><Monograma /></span><p className={`e50-talle${talle.length > 7 ? ' largo' : talle.length > 3 ? ' medio' : ''}`}><span className="oculto">Talle </span>{talle}</p></div>
        <div><p className="e50-nombre">{e.nombre}</p><p className="e50-color">{e.color}</p></div>
        {conPrecio && e.precio !== null && <p className="e50-precio">{mostrarPrecio(e.precio)}</p>}
      </div>
    </div>
  );
}
