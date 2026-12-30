// Un archivo como el que exporta el panel que se usaba antes, con prendas inventadas. El de verdad no se guarda en el repositorio.
export type Fila = Record<string, unknown>;
export const producto = (code: string, c: Fila = {}): Fila => ({ code, name: 'Blusa de prueba', category: 'Blusas', trip: 2, photo: `/fotos/${code}.jpg`, cost: 1000, real_cost: 1100, cash: 2200, card: null, installments: null, pieces: 1, note: '', active: 1, ...c });
export const variante = (sku: string, color: string, size: string, qty: number | null = 1, c: Fila = {}): Fila => ({ sku, code: sku.split('-').slice(0, 2).join('-'), color, size, qty, active: 1, ...c });
const COLUMNAS: Record<string, string[]> = { members: ['email', 'name', 'role'], lines: ['id', 'sale_id', 'sku', 'name', 'color', 'size', 'qty', 'price', 'cost'], shifts: ['id', 'opened', 'closed', 'opened_by', 'closed_by', 'opening', 'counted', 'note'],
  movements: ['id', 'shift_id', 'created', 'operator', 'kind', 'amount', 'reason'], sales: ['id', 'created', 'operator', 'shift_id', 'method', 'total', 'status', 'reason'], settings: ['key', 'value'], variants: Object.keys(variante('FR-001-01', '', '')), products: Object.keys(producto('FR-001')) };
export interface Archivo { format: string; tables: Record<string, { columns: string[]; rows: Fila[] }>; dice: Record<string, number> }
export const armar = (products: Fila[], variants: Fila[], cambiar: (a: Archivo) => void = () => {}): string => {
  const filas: Record<string, Fila[]> = { products, variants, members: [{ email: 'alguien@prueba.test', name: 'Prueba', role: 'admin' }], settings: [{ key: 'a', value: 'b' }] };
  const a: Archivo = { format: 'froda.database-export.v1', tables: Object.fromEntries(Object.entries(COLUMNAS).map(([t, columns]) => [t, { columns: [...columns], rows: [...(filas[t] ?? [])] }])), dice: {} };
  a.dice = Object.fromEntries(Object.entries(a.tables).map(([t, { rows }]) => [t, rows.length]));
  cambiar(a);
  return `# Exportación de prueba\n\n## Control de integridad\n\n| Tabla | Registros |\n|---|---:|\n${Object.entries(a.dice).map(([t, n]) => `| ${t} | ${n} |`).join('\n')}\n\n## Guía para migrar\n\n| Tabla | Función |\n|---|---|\n| products | Modelos. |\n\n## Datos completos (JSON)\n\n\`\`\`json\n${JSON.stringify({ format: a.format, export_date: '2026-12-24', tables: a.tables }, null, 2)}\n\`\`\`\n`;
};

export const PRODUCTOS = [
  producto('REM-001', { name: '', category: 'Remeras', trip: 1, cost: null, real_cost: null, cash: null }), // Del primer viaje: ni nombre, ni color, ni cuántas hay.
  producto('CHA-002', { name: 'chaleco tejido', category: 'Chalecos', trip: 1, note: 'Color/estampa informado: verde.', pieces: 2 }),
  producto('FR-001', { name: 'pantalón de muestra', category: 'Pantalones', cost: 10_000, real_cost: 10_666.666666666666, cash: 21_333.33 }),
  producto('FR-002', { name: 'Vestido  largo ', category: 'Vestidos', photo: null, note: 'Dato pendiente de confirmar.' }),
  producto('FR-003', { name: 'Remera', category: 'Remeras' }), producto('FR-004', { name: 'Pantalón De Muestra', category: 'Pantalones', real_cost: 1000 }), producto('FR-005', { name: 'Cinto', category: '', cash: 0, real_cost: null, cost: 500.5 }),
  producto('FR-010', { name: 'No va más', active: 0 }),
];
export const VARIANTES = [
  variante('FR-001-02', 'Negro', 'M', 2), variante('FR-001-01', 'Negro', 'S'), variante('FR-001-03', 'crudo', 'S'), variante('FR-001-04', 'CRUDO', 'u', 0), variante('FR-001-05', 'Rojo', 'S', 1, { active: 0 }),
  variante('FR-002-01', '?', '?'), variante('FR-002-02', '? (rayado)', '?'), variante('FR-002-03', '', 'M'), variante('FR-002-04', '? (Rayado)', 'L'),
  variante('FR-003-01', '', '', null), variante('FR-004-01', 'Negro', '38'), variante('FR-005-07', 'Suela', 'Único', 5), variante('FR-010-01', 'Negro', 'M'),
];
