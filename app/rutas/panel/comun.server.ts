import { mostrarPlata, mostrarPrecio } from '../../dominio/dinero.ts';
import { Falla } from '../../dominio/falla.ts';
import { NOMBRE_FALTA, type Falta } from '../../dominio/prenda.ts';
import { enLista } from '../../dominio/texto.ts';
import { SOLO_ADMINISTRAN } from '../../visita.server.ts';

const FORMA = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Lo que viene en la dirección tiene que ser un identificador; si no, la página no existe. */
export function idDe(id: string): string {
  if (!FORMA.test(id)) throw new Response('No está', { status: 404 });
  return id;
}

const TEXTOS: Record<string, string> = {
  no_existe: 'Ya no está: puede que la hayan borrado desde otro teléfono.',
  cambio_en_el_medio: 'Cambió mientras tenías esto abierto, o ya se había guardado. Fijate cómo quedó y, si hace falta, hacelo de nuevo.',
  no_esta_el_viaje: 'Ese viaje ya no está. Elegí otro.',
  viaje_repetido: 'Ya hay un viaje con ese nombre. Elegilo de la lista, o ponele otro nombre a este.',
  viaje_con_prendas: 'Tiene prendas y no se puede borrar. Pasalas primero a otro viaje.',
  talle_con_pedidos: 'Ese talle ya tiene ventas y no se puede quitar. Dejalo en 0 unidades.',
  prenda_con_pedidos: 'Tiene ventas y no se puede borrar. Podés sacarla de la tienda.',
  demasiadas_fotos: 'Entran 12 fotos por prenda. Quitá una para sumar otra.',
  ultima_foto: 'Es la única foto y la prenda está publicada. Sumá otra antes de quitarla.',
  paso_no_permitido: 'La venta ya cambió de estado. Mirá cómo quedó.',
  medio_no_disponible: 'Ese medio de pago ya no se ofrece. Elegí otro.',
  medio_repetido: 'Hay dos medios de pago con el mismo nombre.',
  bolsa_vacia: 'Elegí al menos una prenda.',
  sin_precio: 'A una prenda le falta el precio.',
  descuento_de_mas: 'El descuento no puede ser más que lo que suman las prendas.',
  ya_devuelta: 'Esa prenda ya se había devuelto. Mirá cómo quedó la venta.',
  primero_el_reintegro: 'Una parte de esa plata ya se devolvió o se usó en otra compra. Quitá primero eso.',
  pago_compartido: 'Tiene un pago que ella hizo por varias compras, o con lo que tenía a favor. Para ponerla a nombre de otra, quitá primero ese pago.',
  falta_clienta: 'Queda plata pendiente y la venta no dice de quién es. Resolvela ahora, o poné la clienta en «Corregir los datos».',
  pedido_en_curso: 'Tiene una venta en curso o plata pendiente en su cuenta. Cuando se resuelva, la vas a poder borrar.',
  arrepentimiento_pendiente: 'Tiene un arrepentimiento sin resolver. Cuando lo resuelvas, la vas a poder borrar.',
  mail_invalido: 'Revisá el mail: tiene que ser como nombre@correo.com.',
  ultima_administradora: 'Tiene que quedar al menos una persona que administre y que ya haya elegido su contraseña.',
  ya_habia_entrado: 'Lo que mandaste antes ya había entrado. Fijate cómo quedó y, si hace falta, corregilo.',
  ya_paso: 'Esa hora ya pasó. Elegí otra.',
  cita_cancelada: 'Esa cita ya se había cancelado. Mirá cómo quedó.',
  cita_pendiente: 'Tiene una cita pendiente. Cuando pase o se cancele, la vas a poder borrar.',
  horarios_encimados: 'Hay dos horarios que se enciman. Revisalos.',
  fecha_invalida: 'Esa fecha todavía no llegó, o es de hace más de un año.',
};
/** Pasa una falla de la base a un texto para mostrar. Si no es una regla del negocio, sigue como error. */
export function textoDe(e: unknown): string {
  if (!(e instanceof Falla)) throw e;
  if (e.motivo === 'sin_permiso') throw new Response('Esta parte es solo para el equipo.', { status: 403 });
  if (e.motivo === 'solo_administradora') throw new Response(SOLO_ADMINISTRAN, { status: 403 });
  if (e.motivo === 'falta') return `Está publicada: no puede quedar sin ${enLista((e.detalle as Falta[]).map((f) => NOMBRE_FALTA[f]))}.`;
  if (e.motivo === 'unidades_tomadas') return `Se vendió o se reservó una${e.detalle ? ` del talle ${String(e.detalle)}` : ''} mientras editabas. Fijate cuántas quedan y volvé a poner las unidades.`;
  if (e.motivo === 'color_repetido') return `De este modelo ya hay una de color ${String(e.detalle).toLowerCase()}. Si son más unidades, sumalas en esa.`;
  if (e.motivo === 'retiro_de_mas') return `No se puede retirar más de lo que contaste: ${mostrarPrecio(Number(e.detalle))}.`;
  if (e.motivo === 'cobro_de_mas') return Number(e.detalle) > 0 ? `Es más de lo que falta cobrar: ${mostrarPrecio(Number(e.detalle))}.` : 'Ya estaba todo cobrado. Mirá cómo quedó.';
  if (e.motivo === 'reintegro_de_mas') return `Es más de lo que se puede devolver: ${mostrarPrecio(Number(e.detalle))}.`;
  if (e.motivo === 'clienta_repetida') return `Ya está cargada: ${(e.detalle as { nombre: string }).nombre}.`;
  if (e.motivo === 'caja_cambio') return `Mientras contabas entró o salió plata: ahora tendría que haber ${mostrarPlata(Number(e.detalle))}. Contá de nuevo.`;
  return TEXTOS[e.motivo] ?? 'No se pudo guardar. Revisá los datos.';
}

const QUEDO_VIEJA = ['cambio_en_el_medio', 'unidades_tomadas'];
/** Para las páginas donde se escribe mucho: si quedaron viejas no se vuelven a leer solas, porque se perdería lo escrito. `recargar` les pide que ofrezcan
    "Ver cómo quedó". Ahí alcanza con la primera frase, que dice qué pasó: el botón dice qué hacer. */
export function avisoDe(e: unknown) {
  const [aviso, recargar] = [textoDe(e), e instanceof Falla && QUEDO_VIEJA.includes(e.motivo)];
  return { tipo: 'aviso' as const, aviso: recargar ? `${aviso.split('. ')[0]}.` : aviso, recargar };
}
