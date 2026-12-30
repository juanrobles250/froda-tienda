import { esId } from '../dominio/bolsa.ts';
import { revisarContacto, revisarDireccion, type Direccion } from '../dominio/contacto.ts';
import { mostrarPrecio } from '../dominio/dinero.ts';
import { entregasPosibles, pagosPosibles } from '../dominio/entrega.ts';
import { Falla } from '../dominio/falla.ts';
import { enLista } from '../dominio/texto.ts';
import type { Entrega, Pago } from '../dominio/pedido.ts';
import type { Inventario, Pedidos, Tienda } from './puertos.ts';

export interface FormularioCompra {
  intento: string; nombre: string; mail: string; telefono: string; entrega: string; zona: string; direccion: Direccion; pago: string; totalVisto: number | null;
}
export type Resultado =
  | { tipo: 'listo'; codigo: string; numero: number; distinto: boolean }
  | { tipo: 'errores'; errores: Record<string, string> }
  | { tipo: 'aviso'; aviso: string; sacar?: string[] };

const AVISOS: Record<string, string> = {
  bolsa_vacia: 'Tu bolsa está vacía.',
  demasiadas_reservas: 'Ya tenés pedidos sin pagar. Cuando los pagues o venzan, podés hacer otro. Si necesitás ayuda, escribinos.',
  demasiadas_en_la_conexion: 'Desde tu conexión hay muchas prendas reservadas sin pagar. Probá con otra red o escribinos y te ayudamos.',
  entrega_no_disponible: 'Esa forma de entrega dejó de estar disponible. Elegí otra.',
  pago_no_disponible: 'Ese medio de pago dejó de estar disponible. Elegí otro.',
  sin_precio: 'A una prenda le falta el precio. Escribinos y lo resolvemos.',
};

/** Revisa lo que escribió la clienta y le pide el pedido a la base, que es la que decide precio, stock y reserva. */
export async function confirmarPedido(
  { tienda, pedidos, inventario }: { tienda: Tienda; pedidos: Pedidos; inventario: Inventario },
  f: FormularioCompra, bolsa: string[], quien: { clienta: string | null; conexion: string },
): Promise<Resultado> {
  const ajustes = await tienda.ajustes();
  const entrega = entregasPosibles(ajustes).find((e) => e === f.entrega) as Entrega | undefined;
  const errores: Record<string, string> = { ...revisarContacto(f) };
  if (!entrega) errores.entrega = 'Elegí cómo la querés recibir.';
  if (entrega && entrega !== 'retiro') Object.assign(errores, revisarDireccion(f.direccion));
  if (entrega === 'zona' && !ajustes.zonas.some((z) => z.id === f.zona)) errores.zona = 'Elegí la zona de envío.';
  const pago = entrega && (pagosPosibles(ajustes, entrega).find((p) => p === f.pago) as Pago | undefined);
  if (!pago) errores.pago = 'Elegí cómo vas a pagar.';
  if (Object.keys(errores).length || !entrega || !pago) return { tipo: 'errores', errores };
  if (!esId(f.intento)) return { tipo: 'aviso', aviso: 'No pudimos guardar el pedido. Volvé a cargar la página y probá de nuevo.' };

  if (!(await tienda.permitido(`compra:${quien.conexion}`, 30, 3600))) {
    return { tipo: 'aviso', aviso: 'Hiciste muchos intentos seguidos. Esperá un rato y probá de nuevo.' };
  }
  try {
    const { codigo, numero, distinto = false } = await pedidos.crear({
      intento: f.intento, talles: bolsa, nombre: f.nombre, mail: f.mail, telefono: f.telefono, entrega, pago,
      zona: entrega === 'zona' ? f.zona : null, direccion: entrega === 'retiro' ? null : f.direccion, totalVisto: f.totalVisto, ...quien,
    });
    return { tipo: 'listo', codigo, numero, distinto };
  } catch (e) {
    if (!(e instanceof Falla)) throw e;
    if (e.motivo === 'agotada') {
      const sacar = e.detalle as string[];
      const nombres = (await inventario.lineas(sacar)).map((l) => l.prenda.nombre);
      const [cuales, la] = nombres.length > 1 ? [`${enLista(nombres)} se acaban de reservar.`, 'Las'] : [`${nombres[0] ?? 'Una prenda'} se acaba de reservar.`, 'La'];
      return { tipo: 'aviso', sacar, aviso: sacar.length < bolsa.length ? `${cuales} ${la} sacamos de tu bolsa. Lo demás sigue igual.` : cuales };
    }
    if (e.motivo === 'cambio_el_precio') return { tipo: 'aviso', aviso: `El precio cambió mientras comprabas. El total ahora es ${mostrarPrecio(e.detalle as number | null)}. Si está bien, confirmá de nuevo.` };
    const aviso = AVISOS[e.motivo];
    if (!aviso) throw e;
    return { tipo: 'aviso', aviso };
  }
}
