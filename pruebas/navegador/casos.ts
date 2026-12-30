export interface Caso { nombre: string; descripcion?: string; tipo?: string; precio?: number; talles?: (string | null)[]; fotos?: [number, number][]; color?: string; /** Es otro color de ese caso. */ colorDe?: string }
/** Las ventas de la tienda con movimiento, por lo que tiene de particular cada una. */
export type Movida = Record<'entregada' | 'cambiada' | 'cancelada' | 'enviada' | 'sena' | 'reservada' | 'debe' | 'conFalla' | 'tarde' | 'codigoTarde' | 'web' | 'webReservada' | 'clienta' | 'cuentaDebe' | 'cuentaAFavor' | 'cuentaAlDia' | 'prenda' | 'sinDatos' | 'etiquetaReservada' | 'cita' | 'citaDeHoy' | 'citaSinAnotar' | 'citaCancelada' | 'codigoDeCita' | 'codigoCancelada', string>;
export interface Escenario { casos: Record<string, { id: string; slug: string; nombre: string; talles: string[] }>; vencidoLibre: string; vencidoOcupado: string; vencidoConPrecio: string; reservada: string; movida?: Movida }

const frase = 'Tela con caída, corte amplio y costuras prolijas; va con sandalias bajas y una cartera chica. ';
/** Lo que pide la guía de calidad para títulos, descripciones, precios, talles y fotos. */
export const CASOS = {
  corto: { nombre: 'Top', precio: 123_400, descripcion: '' },
  de33: { nombre: 'Vestido corto de lino con volados', precio: 1_234_500, descripcion: 'Una sola línea.' },
  de60: { nombre: 'Vestido largo de satén con encaje en el escote y en el ruedo', precio: 12_345_600, descripcion: 'Primera línea.\nSegunda línea.\nTercera línea.' },
  de90: { nombre: 'Conjunto de blazer cruzado y pantalón recto de lino con cinturón forrado y botones de raso', precio: 1_234_567_890, descripcion: frase.repeat(9).slice(0, 800) },
  palabra: { nombre: 'Electroencefalografistaelectroencefalografista', precio: 123_456_700 },
  tildes: { nombre: 'Ñandutí “Québec” y pingüino: ¿Qué jugó Íñigo?', descripcion: 'Párrafo uno.\n\nPárrafo dos.' },
  codigo: { nombre: '<img src=x onerror="document.title=1">', descripcion: '<script>document.title="entró"</script><b>negrita</b>' },
  talles: { nombre: 'Pantalón de muchos talles', talles: ['S', 'M', '38', 'S/M', 'Único', null] },
  dos: { nombre: 'Prenda de dos fotos', fotos: [[1200, 1800], [1080, 1350]] },
  // Cinco colores de un modelo, para que en un teléfono no entren en una fila.
  color1: { nombre: 'Vestido de cinco colores', color: 'Negro' }, color2: { nombre: 'Vestido de cinco colores', color: 'Verde agua con rayas finas', colorDe: 'color1' }, color3: { nombre: 'Vestido de cinco colores', color: 'Electroencefalográfico', colorDe: 'color1' },
  color4: { nombre: 'Vestido de cinco colores', color: 'Marfil', colorDe: 'color1' }, color5: { nombre: 'Vestido de cinco colores', color: 'Azul marino', colorDe: 'color1' },
  doce: { nombre: 'Prenda de doce fotos', fotos: [[1080, 1080], [1800, 1200], [900, 2000], [1200, 1800], [1080, 1350], [1080, 1920], [1440, 1800], [1000, 1500], [1500, 1000], [700, 900], [1080, 1440], [1440, 1440]] },
} satisfies Record<string, Caso>;
