import { NOMBRE_MOVIMIENTO } from './finanzas.ts';
import { ESTADO_VENTA, NOMBRE_CANAL } from './venta.ts';

/** Lo que en la base es una palabra clave, en la planilla va como se lo nombra en el panel. */
const NOMBRES = {
  canal: NOMBRE_CANAL, estado: ESTADO_VENTA, movimiento: NOMBRE_MOVIMIENTO,
  tienda: { borrador: 'Sin publicar', publicada: 'Publicada', retirada: 'Fuera de la tienda' }, vuelta: { vuelve: 'Para vender de nuevo', falla: 'Con una falla' },
};
type Tipo = 'texto' | 'numero' | 'monto' | 'fecha' | 'si' | keyof typeof NOMBRES;
type Columna = [titulo: string, tipo: Tipo];
/** En el mismo orden que `panel_exportar`, en la base. */
export const PLANILLAS = {
  stock: { nombre: 'Stock', columnas: [['Código', 'texto'], ['Prenda', 'texto'], ['Tipo', 'texto'], ['Color', 'texto'], ['Talle', 'texto'], ['En la tienda', 'tienda'], ['Para vender', 'numero'], ['Reservadas', 'numero'], ['Vendidas', 'numero'],
    ['Precio', 'monto'], ['Costo', 'monto'], ['Proveedor', 'texto'], ['Viaje', 'texto'], ['Comprada', 'fecha'], ['Notas', 'texto']] },
  ventas: { nombre: 'Ventas', columnas: [['Número', 'numero'], ['Fecha', 'fecha'], ['Canal', 'canal'], ['Estado', 'estado'], ['Clienta', 'texto'], ['Teléfono', 'texto'], ['Prendas', 'monto'], ['Descuento', 'monto'], ['Envío', 'monto'], ['Total', 'monto'],
    ['Cobrado', 'monto'], ['Saldo', 'monto'], ['Forma de envío', 'texto'], ['La recibió', 'fecha'], ['Notas', 'texto']] },
  prendas: { nombre: 'Prendas vendidas', columnas: [['Venta', 'numero'], ['Fecha', 'fecha'], ['Estado', 'estado'], ['Código', 'texto'], ['Prenda', 'texto'], ['Color', 'texto'], ['Talle', 'texto'], ['Precio', 'monto'], ['Costo', 'monto'], ['Devuelta', 'fecha'], ['Cómo volvió', 'vuelta']] },
  clientas: { nombre: 'Clientas', columnas: [['Nombre', 'texto'], ['Teléfono', 'texto'], ['Instagram', 'texto'], ['Mail', 'texto'], ['Localidad', 'texto'], ['Talles', 'texto'], ['Acepta que la contactemos', 'si'], ['Compras', 'numero'], ['Comprado', 'monto'], ['Debe', 'monto'], ['A favor', 'monto'], ['Última compra', 'fecha'], ['Notas', 'texto']] },
  cobros: { nombre: 'Cobros', columnas: [['Fecha', 'fecha'], ['Tipo', 'movimiento'], ['Venta', 'numero'], ['Clienta', 'texto'], ['Monto', 'monto'], ['Medio', 'texto'], ['Detalle', 'texto']] },
  gastos: { nombre: 'Gastos', columnas: [['Fecha', 'fecha'], ['Categoría', 'texto'], ['Detalle', 'texto'], ['Monto', 'monto'], ['Medio', 'texto']] },
  caja: { nombre: 'Movimientos de caja', columnas: [['Fecha', 'fecha'], ['Tipo', 'movimiento'], ['Monto', 'monto'], ['Medio', 'texto'], ['Nota', 'texto']] },
} satisfies Record<string, { nombre: string; columnas: Columna[] }>;
export type Planilla = keyof typeof PLANILLAS;

function celda(v: unknown, tipo: Tipo): string {
  if (v === null || v === undefined || v === '') return '';
  if (tipo === 'monto') return (Number(v) / 100).toFixed(2).replace('.', ',');
  if (tipo === 'si') return v ? 'Sí' : 'No';
  const t = tipo in NOMBRES ? (NOMBRES[tipo as keyof typeof NOMBRES] as Record<string, string>)[String(v)] ?? String(v) : String(v);
  // Un texto que empieza así, Excel lo toma como una cuenta y la hace: con el apóstrofo adelante queda como texto.
  const seguro = tipo === 'texto' && /^[=+\-@＝＋－＠\t\r\n]/.test(t) ? `'${t}` : t;
  return /[";\r\n]/.test(seguro) ? `"${seguro.replaceAll('"', '""')}"` : seguro;
}

/** Como la abre Excel en español: punto y coma, coma decimal y la marca que le dice que hay acentos. */
export function planilla(cual: Planilla, filas: unknown[][]): string {
  const { columnas } = PLANILLAS[cual];
  return `\uFEFF${[columnas.map(([t]) => t), ...filas.map((f) => columnas.map(([, tipo], i) => celda(f[i], tipo as Tipo)))].map((f) => f.join(';')).join('\r\n')}\r\n`;
}
