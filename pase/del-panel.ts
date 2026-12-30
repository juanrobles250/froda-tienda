// Trae el stock del panel que se usaba antes, con el archivo que exporta ese panel (R38 a R41). Entra todo o no entra nada.
// Los códigos quedan iguales. Lo que allá no estaba confirmado entra entre corchetes: acá no se completa, no se corrige y no se publica nada.
import { randomUUID } from 'node:crypto';
import { leerCodigo, numeroDe } from '../app/dominio/codigo.ts';
import { mostrarPrecio } from '../app/dominio/dinero.ts';
import { loQueSeSabe, SIN_COLOR, SIN_NOMBRE, type Foto } from '../app/dominio/prenda.ts';
import { slugDe } from '../app/dominio/texto.ts';
import type { Conexion } from '../app/infraestructura/base.server.ts';

/** `cost` es lo que se pagó; `real_cost`, eso con los gastos del viaje repartidos; `cash`, el precio de venta. */
interface Producto { code: string; name: string; category: string; trip: number; photo: string | null; cost: number | null; real_cost: number | null; cash: number | null; card: number | null; installments: number | null; pieces: number; note: string; active: number }
interface Variante { sku: string; code: string; color: string; size: string; qty: number | null; active: number }
export interface DelPanel { productos: Producto[]; variantes: Variante[] }

const COLUMNAS: Record<string, string[]> = {
  products: ['code', 'name', 'category', 'trip', 'photo', 'cost', 'real_cost', 'cash', 'card', 'installments', 'pieces', 'note', 'active'], variants: ['sku', 'code', 'color', 'size', 'qty', 'active'],
  sales: ['id', 'created', 'operator', 'shift_id', 'method', 'total', 'status', 'reason'], lines: ['id', 'sale_id', 'sku', 'name', 'color', 'size', 'qty', 'price', 'cost'],
  shifts: ['id', 'opened', 'closed', 'opened_by', 'closed_by', 'opening', 'counted', 'note'], movements: ['id', 'shift_id', 'created', 'operator', 'kind', 'amount', 'reason'],
  members: ['email', 'name', 'role'], settings: ['key', 'value'],
};
/** Con una sola fila acá, el pase no alcanza: esas ventas y esa plata se perderían. */
const TODAVIA_NO = { sales: 'ventas', lines: 'prendas vendidas', shifts: 'turnos de caja', movements: 'movimientos de caja' };

export const esDelPanel = (texto: string): boolean => texto.includes('froda.database-export');

const plata = (n: number | null): number | null => (n === null ? null : Math.round(Number((n * 100).toFixed(4))));
const numero = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const junto = (t: string): string => t.trim().replace(/\s+/g, ' ');
const conMayuscula = (t: string): string => t.charAt(0).toLocaleUpperCase('es') + t.slice(1);

/** Lee el archivo y lo controla antes de tocar la base. Si algo no cierra, dice todo lo que encontró, no solo lo primero. */
export function leerDelPanel(texto: string): DelPanel {
  const mal: string[] = [];
  const cortar = (): void => { if (mal.length) throw new Error(`No se pasó nada. ${mal.length === 1 ? 'Hay un problema' : `Hay ${mal.length} problemas`} en el archivo:\n${[...mal.slice(0, 30), ...(mal.length > 30 ? ['…'] : [])].map((x) => `- ${x}`).join('\n')}`); };
  let datos: { format?: unknown; tables?: Record<string, { columns?: unknown; rows?: unknown }> } = {};
  try { datos = JSON.parse(/```json\s*([\s\S]*?)\n```/.exec(texto)?.[1] ?? texto.replace(/^\uFEFF/, '')) as typeof datos; } catch { mal.push('No se puede leer: está cortado, o no es el que exporta el panel.'); }
  cortar();
  if (datos.format !== 'froda.database-export.v1') mal.push(`Es de otra versión de la exportación: ${String(datos.format)}.`);
  const tablas = datos.tables ?? {};
  for (const t of Object.keys(COLUMNAS)) if (!tablas[t]) mal.push(`Falta la tabla ${t}.`);
  for (const [t, { columns, rows }] of Object.entries(tablas)) {
    const [van, vienen] = [COLUMNAS[t], Array.isArray(columns) ? columns.map(String) : []];
    if (!van) mal.push(`Trae la tabla ${t}, que este pase no conoce.`);
    else if ([...van].sort().join() !== [...vienen].sort().join()) mal.push(`La tabla ${t} cambió: tenía ${van.join(', ')}, y ahora trae ${vienen.join(', ')}.`);
    if (!Array.isArray(rows)) mal.push(`La tabla ${t} no trae sus filas.`);
    else {
      const dice = new RegExp(`^\\|\\s*${t}\\s*\\|\\s*(\\d+)\\s*\\|`, 'm').exec(texto)?.[1];
      if (dice === undefined) mal.push(`No dice cuántas filas tiene ${t}: sin eso no se sabe si está completo.`);
      else if (Number(dice) !== rows.length) mal.push(`De ${t} dice ${dice} filas y trae ${rows.length}.`);
      if (rows.length && t in TODAVIA_NO) mal.push(`Ya tiene ${TODAVIA_NO[t as keyof typeof TODAVIA_NO]} (${rows.length}), y este pase trae solo el stock.`);
    }
  }
  cortar();
  const [productos, variantes] = [tablas['products']!.rows as Producto[], tablas['variants']!.rows as Variante[]];
  const [codigos, etiquetas, combinaciones] = [new Set<string>(), new Set<string>(), new Map<string, string>()];
  for (const p of productos) {
    const falla = (que: string) => mal.push(`${p.code}: ${que}.`);
    if (typeof p.code !== 'string' || leerCodigo(p.code) !== p.code || p.code.split('-').length !== 2) { mal.push(`«${String(p.code)}» no es un código de prenda.`); continue; }
    if (codigos.has(p.code)) falla('está dos veces');
    codigos.add(p.code);
    for (const [que, x, tope] of [['el nombre', p.name, 120], ['la categoría', p.category, 40], ['la nota', p.note, 800]] as const) if (typeof x !== 'string' || x.trim().length > tope) falla(`${que} no entra en ${tope} letras`);
    for (const [que, x] of [['el costo', p.cost], ['el costo final', p.real_cost], ['el precio', p.cash], ['el precio con tarjeta', p.card], ['el precio en cuotas', p.installments]] as const) if (x !== null && !numero(x)) falla(`${que} no es un número`);
    if (!Number.isInteger(p.trip) || p.trip < 1 || p.trip > 99) falla('no dice de qué viaje es');
    if (!Number.isInteger(p.pieces) || p.pieces < 1) falla('no dice cuántas piezas tiene');
    if (p.active !== 0 && p.active !== 1) falla('no dice si está activa');
    if (p.photo !== null && typeof p.photo !== 'string') falla('la foto no es un archivo');
  }
  for (const v of variantes) {
    const falla = (que: string) => mal.push(`${v.sku}: ${que}.`);
    if (typeof v.sku !== 'string' || leerCodigo(v.sku) !== v.sku || v.sku.split('-').length !== 3) { mal.push(`«${String(v.sku)}» no es un código de etiqueta.`); continue; }
    if (etiquetas.has(v.sku)) falla('está dos veces');
    etiquetas.add(v.sku);
    if (!codigos.has(v.code) || !v.sku.startsWith(`${v.code}-`)) falla(`no es una etiqueta de ${v.code}`);
    if (typeof v.color !== 'string' || v.color.trim().length > 30) falla('el color no entra en 30 letras');
    if (typeof v.size !== 'string' || v.size.trim().length > 20) falla('el talle no entra en 20 letras');
    if (v.qty !== null && (!Number.isInteger(v.qty) || v.qty < 0 || v.qty > 999)) falla('la cantidad no es un número');
    if (v.active !== 0 && v.active !== 1) falla('no dice si está activa');
    // Con un color y un talle en dos etiquetas no se sabe cuál es la que vale. Sin confirmar, pueden ser dos cosas distintas.
    const combinacion = [v.code, colorDe(String(v.color)), talleDe(String(v.size))].join('|').toLowerCase();
    if (v.active === 1 && talleDe(String(v.size)) !== null) { if (combinaciones.has(combinacion)) falla(`es el mismo color y talle que ${combinaciones.get(combinacion)}`); combinaciones.set(combinacion, v.sku); }
  }
  cortar();
  return { productos, variantes };
}

/** "?" y vacío: no se sabe. "? (Rayado)": no se sabe, con una pista. */
function colorDe(t: string): string {
  const c = junto(t), pista = /^\?\s*\(?(.*?)\)?$/.exec(c);
  return pista ? `${SIN_COLOR} ${conMayuscula(pista[1]!)}`.trim() : c ? conMayuscula(c) : SIN_COLOR;
}
/** "u" es la manera corta de escribir Único. */
function talleDe(t: string): string | null { const n = junto(t); return !n || n.startsWith('?') ? null : /^(u|unico|único)$/i.test(n) ? 'Único' : n; }

export interface PrendaTraida { codigo: string; modelo: string; slug: string; nombre: string; tipo: string; color: string; precio: number | null; costo: number | null; notas: string; viaje: number; talles: { codigo: string; nombre: string | null; unidades: number }[] }

/** Una prenda por cada color de cada modelo, como las guarda la tienda. La que no dice qué colores tiene es una sola, sin unidades. */
export function prendasDe({ productos, variantes }: DelPanel): PrendaTraida[] {
  const enlaces = new Set<string>();
  const enlaceLibre = (pedido: string) => { let [s, n] = [pedido, 1]; while (enlaces.has(s)) s = `${pedido}-${++n}`; enlaces.add(s); return s; };
  return productos.filter((p) => p.active === 1).flatMap((p) => {
    const nombre = junto(p.name) ? conMayuscula(junto(p.name)) : SIN_NOMBRE;
    const colores = new Map<string, { color: string; talles: PrendaTraida['talles'] }>();
    for (const v of variantes.filter((x) => x.code === p.code && x.active === 1).sort((a, b) => a.sku.localeCompare(b.sku))) {
      const color = colorDe(v.color), llave = color.toLowerCase();
      const c = colores.get(llave) ?? { color, talles: [] };
      if (v.qty !== null) c.talles.push({ codigo: v.sku, nombre: talleDe(v.size), unidades: v.qty });
      colores.set(llave, c);
    }
    if (!colores.size) colores.set('', { color: SIN_COLOR, talles: [] });
    const notas = [junto(p.note), p.pieces > 1 && `Son ${p.pieces} piezas que se venden juntas.`, p.cost !== null && plata(p.cost) !== plata(p.real_cost) && `Costo de compra, sin los gastos del viaje: ${mostrarPrecio(plata(p.cost))}.`,
      p.card !== null && `Con tarjeta: ${mostrarPrecio(plata(p.card))}.`, p.installments !== null && `En cuotas: ${mostrarPrecio(plata(p.installments))}.`].filter(Boolean).join('\n');
    const modelo = randomUUID();
    return [...colores.values()].map(({ color, talles }) => ({
      codigo: p.code, modelo, slug: enlaceLibre(nombre === SIN_NOMBRE ? slugDe(p.code) : slugDe(colores.size > 1 ? `${nombre} ${loQueSeSabe(color)}` : nombre)), nombre, tipo: junto(p.category) || '[TIPO]', color,
      precio: plata(p.cash) || null, costo: plata(p.real_cost) ?? plata(p.cost), notas, viaje: p.trip, talles,
    }));
  });
}

export type Referencia = Pick<Foto, 'clave' | 'formato' | 'ancho' | 'alto' | 'anchos'>;
/** Los códigos de cada cosa que falta o que conviene mirar, para completarla desde el panel. */
export interface Traido {
  modelos: number; prendas: number; etiquetas: number; unidades: number; viajes: { nombre: string; modelos: number; unidades: number }[];
  faltan: Record<'nombre' | 'color' | 'talle' | 'cuántas hay' | 'precio' | 'costo', string[]>; seLlamanIgual: string[][]; inactivas: string[]; proximo: string; referencias: number;
}
const nombreDelViaje = (n: number): string => ['Primer viaje', 'Segundo viaje', 'Tercer viaje'][n - 1] ?? `Viaje ${n}`;
const enOrden = (l: Iterable<string>): string[] => [...new Set(l)].sort((a, b) => a.localeCompare(b));

/** Cada foto va a todos los colores de su modelo: el panel anterior tenía una por código. */
export const ponerReferencias = (c: Conexion, referencias: Map<string, Referencia>): Promise<unknown> =>
  c.consultar(`insert into tienda.referencias (prenda_id, clave, formato, ancho, alto, anchos) select g.id, x.clave, x.formato, x.ancho, x.alto, x.anchos from jsonb_to_recordset($1::text::jsonb) as x (codigo text, clave text, formato text, ancho integer, alto integer, anchos integer[]) join tienda.prendas g on g.codigo = x.codigo`,
    [JSON.stringify([...referencias].map(([codigo, r]) => ({ codigo, ...r })))]);

export const traerDelPanel = (conexion: Conexion, datos: DelPanel, referencias: Map<string, Referencia> = new Map()): Promise<Traido> => conexion.transaccion(async (c) => {
  const { productos, variantes } = datos;
  const hay = await c.consultar<{ si: boolean }>('select exists (select 1 from tienda.prendas) or exists (select 1 from tienda.codigos) or exists (select 1 from tienda.viajes) or exists (select 1 from tienda.pedidos) or exists (select 1 from tienda.caja) as si');
  if (hay[0]!.si) throw new Error('La tienda ya tiene datos. El pase va sobre una recién creada.');
  const prendas = prendasDe(datos), viajes = [...new Set(productos.map((p) => p.trip))].sort((a, b) => a - b);
  const correr = (sql: string, filas: object[]) => c.consultar(sql, [JSON.stringify(filas)]);

  // Los viajes, sin fecha: el panel no la guardaba. El último queda primero en las listas.
  await correr(`insert into tienda.viajes (nombre, creado_en, cambiado_en) select x.nombre, now() - x.atras * interval '1 minute', now() from jsonb_to_recordset($1::text::jsonb) as x (nombre text, atras integer)`, viajes.map((n) => ({ nombre: nombreDelViaje(n), atras: viajes.at(-1)! - n })));
  // Todos los códigos quedan tomados, también los de las que no entran. La numeración de cada uno sigue después de su última etiqueta.
  await correr('insert into tienda.codigos (codigo, etiquetas) select x.codigo, x.etiquetas from jsonb_to_recordset($1::text::jsonb) as x (codigo text, etiquetas smallint)',
    productos.map((p) => ({ codigo: p.code, etiquetas: Math.max(0, ...variantes.filter((v) => v.code === p.code).map((v) => Number(v.sku.split('-')[2]))) })));
  await correr(`insert into tienda.prendas (codigo, modelo, slug, nombre, tipo, color, precio, costo, notas, viaje_id, creada_en, cambiada_en)
    select x.codigo, x.modelo, x.slug, x.nombre, x.tipo, x.color, x.precio, x.costo, x.notas, v.id, v.creado_en, now() from jsonb_to_recordset($1::text::jsonb) as x (codigo text, modelo uuid, slug text, nombre text, tipo text, color text, precio bigint, costo bigint, notas text, viaje text)
    join tienda.viajes v on v.nombre = x.viaje`, prendas.map((p) => ({ ...p, viaje: nombreDelViaje(p.viaje) })));
  await correr(`insert into tienda.talles (prenda_id, codigo, nombre, unidades, orden) select g.id, x.codigo, x.nombre, x.unidades, x.orden from jsonb_to_recordset($1::text::jsonb) as x (slug text, codigo text, nombre text, unidades integer, orden integer) join tienda.prendas g on g.slug = x.slug`,
    prendas.flatMap((p) => p.talles.map((t, orden) => ({ ...t, slug: p.slug, orden }))));
  await ponerReferencias(c, referencias);
  const ultimo = Math.max(0, ...productos.filter((p) => p.code.startsWith('FR-')).map((p) => numeroDe(p.code)));
  await c.consultar(`select setval('tienda.numero_prenda', $1::bigint, $2::boolean)`, [Math.max(1, ultimo), ultimo > 0]);

  // La comparación: cada etiqueta y cada modelo del archivo contra lo que quedó guardado. No usa nada de lo que se armó arriba.
  const [guardadas, modelos] = [
    await c.consultar<{ sku: string; code: string; qty: number; precio: number | null; costo: number | null; viaje: string }>(`select t.codigo as sku, g.codigo as code, t.unidades as qty, g.precio::float8 as precio, g.costo::float8 as costo, v.nombre as viaje from tienda.talles t join tienda.prendas g on g.id = t.prenda_id join tienda.viajes v on v.id = g.viaje_id`),
    await c.consultar<{ code: string; modelos: number; precio: number | null; publicadas: number }>(`select codigo as code, count(distinct modelo)::integer as modelos, max(precio)::float8 as precio, count(*) filter (where estado <> 'borrador')::integer as publicadas from tienda.prendas group by codigo`)];
  const activos = new Map(productos.filter((p) => p.active === 1).map((p) => [p.code, p]));
  const deAntes = [...variantes.filter((v) => v.active === 1 && v.qty !== null && activos.has(v.code)).map((v) => { const p = activos.get(v.code)!; return [v.sku, v.code, v.qty, plata(p.cash) || null, plata(p.real_cost) ?? plata(p.cost), nombreDelViaje(p.trip)].join(' · '); }), ...[...activos.values()].map((p) => [p.code, 1, plata(p.cash) || null, 0].join(' · '))];
  const deAhora = [...guardadas.map((g) => [g.sku, g.code, g.qty, g.precio, g.costo, g.viaje].join(' · ')), ...modelos.map((m) => [m.code, m.modelos, m.precio, m.publicadas].join(' · '))];
  const [antes, ahora] = [new Set(deAntes), new Set(deAhora)], distintas = [...deAntes.filter((x) => !ahora.has(x)), ...deAhora.filter((x) => !antes.has(x))];
  if (distintas.length || deAntes.length !== deAhora.length) throw new Error(`No da igual y no se pasó nada: ${distintas.slice(0, 10).join('; ')}`);

  await c.consultar(`select tienda.anotar('pase desde el panel anterior', null, $1::text::jsonb)`, [JSON.stringify({ modelos: activos.size, etiquetas: guardadas.length })]);
  const con = (es: (p: PrendaTraida) => boolean) => enOrden(prendas.filter(es).map((p) => p.codigo));
  const porNombre = new Map<string, string[]>();
  for (const p of activos.values()) if (junto(p.name)) porNombre.set(junto(p.name).toLowerCase(), [...(porNombre.get(junto(p.name).toLowerCase()) ?? []), p.code]);
  const unidades = (l: { qty: number }[]) => l.reduce((n, x) => n + x.qty, 0);
  return {
    modelos: activos.size, prendas: prendas.length, etiquetas: guardadas.length, unidades: unidades(guardadas), referencias: referencias.size,
    viajes: viajes.map((n) => ({ nombre: nombreDelViaje(n), modelos: [...activos.values()].filter((p) => p.trip === n).length, unidades: unidades(guardadas.filter((g) => g.viaje === nombreDelViaje(n))) })),
    faltan: { nombre: con((p) => p.nombre === SIN_NOMBRE), color: con((p) => p.color.startsWith(SIN_COLOR)), talle: con((p) => p.talles.some((t) => t.nombre === null)), 'cuántas hay': con((p) => p.talles.length === 0), precio: con((p) => p.precio === null), costo: con((p) => p.costo === null) },
    seLlamanIgual: [...porNombre.values()].filter((l) => l.length > 1), inactivas: [...productos.filter((p) => p.active === 0).map((p) => p.code), ...variantes.filter((v) => v.active === 0 && activos.has(v.code)).map((v) => v.sku)],
    proximo: `FR-${String(ultimo + 1).padStart(3, '0')}`,
  };
});
