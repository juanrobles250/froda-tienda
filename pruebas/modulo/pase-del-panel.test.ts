// El pase desde el panel que se usaba antes (R38 a R41). El archivo de acá es inventado, con la forma del que exporta ese panel: el de verdad no se guarda en el repositorio.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Panel } from '../../app/aplicacion/puertos-panel.ts';
import { abrirPglite } from '../../app/infraestructura/pglite.server.ts';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { leerDelPanel, prendasDe, traerDelPanel, type Traido } from '../../pase/del-panel.ts';
import { noCoinciden } from './controles.ts';
import { equipoDe } from './equipo.ts';
import { armar, producto, PRODUCTOS, variante, VARIANTES, type Archivo, type Fila } from './panel-anterior.ts';
import { mundoLocal, type Mundo } from './preparar.ts';

describe('R40 · traer el stock del panel anterior', () => {
  let m: Mundo, panel: Panel, r: Traido;
  beforeAll(async () => {
    m = await mundoLocal(); panel = panelDe(m.base, m.duena.id);
    await m.hora(new Date('2026-12-24T12:00:00-03:00'));
    r = await traerDelPanel(m.conexion, leerDelPanel(armar(PRODUCTOS, VARIANTES)), new Map([['REM-001', { clave: 'r'.repeat(32), formato: 'webp', ancho: 720, alto: 960, anchos: [320, 720] }], ['FR-001', { clave: 'f'.repeat(32), formato: 'webp', ancho: 320, alto: 400, anchos: [320] }]]));
  });
  afterAll(async () => { expect(await noCoinciden(m.conexion)).toEqual({}); await m.cerrar(); });
  const de = async (codigo: string) => Promise.all((await panel.prendas()).filter((p) => p.codigo === codigo).map(async (p) => (await panel.prenda(p.id))!));

  it('cada modelo entra con su código, una prenda por color, y cada etiqueta con sus unidades', async () => {
    const [negro, crudo, ...mas] = (await de('FR-001')).sort((a, b) => b.color.localeCompare(a.color));
    expect(mas).toEqual([]);
    expect(negro).toMatchObject({ nombre: 'Pantalón de muestra', color: 'Negro', tipo: 'Pantalones', slug: 'pantalon-de-muestra-negro', precio: 21_333_33, costo: 10_666_67, proveedor: '', estado: 'borrador', viaje: { nombre: 'Segundo viaje', fecha: null }, notas: expect.stringMatching(/^Costo de compra, sin los gastos del viaje: \$\s?10\.000\.$/) });
    expect(negro!.talles.map((t) => [t.codigo, t.nombre, t.unidades])).toEqual([['FR-001-01', 'S', 1], ['FR-001-02', 'M', 2]]);
    // El mismo color escrito de dos maneras es uno solo.
    expect(crudo!.talles.map((t) => [t.codigo, t.nombre, t.unidades])).toEqual([['FR-001-03', 'S', 1], ['FR-001-04', 'Único', 0]]);
    expect([crudo!.color, crudo!.modelo === negro!.modelo, negro!.colores.map((c) => c.color)]).toEqual(['Crudo', true, ['Crudo']]);
    expect((await de('FR-004'))[0]).toMatchObject({ slug: 'pantalon-de-muestra', costo: 1000_00, notas: '' });
    expect((await de('FR-005'))[0]).toMatchObject({ tipo: '[TIPO]', precio: null, costo: 500_50, slug: 'cinto', talles: [{ codigo: 'FR-005-07', nombre: 'Único', unidades: 5 }] });
  });

  it('lo que no estaba confirmado queda entre corchetes, y nada se publica', async () => {
    expect((await de('REM-001'))).toMatchObject([{ nombre: '[NOMBRE]', color: '[COLOR]', slug: 'rem-001', precio: null, costo: null, talles: [], viaje: { nombre: 'Primer viaje', fecha: null } }]);
    expect((await de('CHA-002'))).toMatchObject([{ nombre: 'Chaleco tejido', color: '[COLOR]', talles: [], notas: expect.stringMatching(/^Color\/estampa informado: verde\.\nSon 2 piezas que se venden juntas\.\nCosto de compra/) }]);
    // Sin color y con una pista son dos cosas distintas. Los que no dicen nada, "?" y vacío, son lo mismo.
    expect((await de('FR-002')).sort((a, b) => a.color.length - b.color.length).map((p) => [p.color, p.nombre, p.talles.map((t) => [t.codigo, t.nombre])])).toEqual([['[COLOR]', 'Vestido largo', [['FR-002-01', null], ['FR-002-03', 'M']]], ['[COLOR] Rayado', 'Vestido largo', [['FR-002-02', null], ['FR-002-04', 'L']]]]);
    expect((await de('FR-003'))).toMatchObject([{ color: '[COLOR]', talles: [] }]); // No dice cuántas hay: no se cuenta ninguna.
    expect((await panel.prendas()).every((p) => p.estado === 'borrador')).toBe(true); expect(await m.base.llamar('catalogo')).toEqual([]);
  });

  it('dice cuánto pasó, qué falta y qué conviene mirar', () => {
    expect(r).toEqual({
      modelos: 7, prendas: 9, etiquetas: 10, unidades: 2 + 1 + 1 + 0 + 4 + 1 + 5, referencias: 2, viajes: [{ nombre: 'Primer viaje', modelos: 2, unidades: 0 }, { nombre: 'Segundo viaje', modelos: 5, unidades: 14 }], proximo: 'FR-011',
      faltan: { nombre: ['REM-001'], color: ['CHA-002', 'FR-002', 'FR-003', 'REM-001'], talle: ['FR-002'], 'cuántas hay': ['CHA-002', 'FR-003', 'REM-001'], precio: ['FR-005', 'REM-001'], costo: ['REM-001'] },
      seLlamanIgual: [['FR-001', 'FR-004']], inactivas: ['FR-010', 'FR-001-05'],
    });
  });

  it('la foto de referencia es de todos los colores del modelo, y sirve para reconocerla sin contar como foto', async () => {
    expect((await panel.prendas()).filter((p) => p.referencia).map((p) => [p.codigo, p.foto, p.referencia!.clave[0]]).sort()).toEqual([['FR-001', null, 'f'], ['FR-001', null, 'f'], ['REM-001', null, 'r']]);
  });

  it('después se sigue trabajando: la numeración continúa, se vende con la etiqueta y se completa lo que faltaba', async () => {
    const { panel: suyo, efectivo, formulario } = await equipoDe(m), [chaleco] = await de('CHA-002'), [cinto] = await de('FR-005'), [negro] = (await de('FR-001')).filter((p) => p.color === 'Negro');
    const nueva = await suyo.guardarPrenda({ id: null, slug: 'nueva', nombre: 'Nueva', descripcion: '', tipo: 'Blusas', color: 'Negro', precio: 100, combina: [], talles: [{ id: null, nombre: 'M', medidas: '', libres: 1, libresVistas: 0 }] });
    expect((await suyo.prenda(nueva.id))!.codigo).toBe('FR-011'); // El 010 estaba desactivado, pero su código ya se usó.
    await suyo.registrar({ intento: randomUUID(), canal: 'showroom', fecha: null, lineas: [{ talle: negro!.talles[0]!.id, precio: 21_333_33 }], descuento: 0, entrega: 'llevada', envio: null, envioForma: '', direccion: null, notas: '', ficha: null, clienta: null, pagos: [{ monto: 21_333_33, medio: efectivo }], hasta: null });
    expect((await suyo.prenda(negro!.id))!.talles[0]).toMatchObject({ codigo: 'FR-001-01', unidades: 1, vendidas: 1 });
    // Las etiquetas nuevas siguen después de la última de cada código, aunque sea la de una que no pasó.
    const sumar = async (p: typeof chaleco, c: object = {}) => { const f = formulario(p!, c); await suyo.guardarPrenda({ ...f, talles: [...f.talles, { id: null, nombre: 'XL', medidas: '', libres: 1, libresVistas: 0 }] }); return (await suyo.prenda(p!.id))!.talles.at(-1)!.codigo; };
    expect([await sumar(chaleco, { color: 'Verde' }), await sumar(cinto), await sumar((await suyo.prenda(negro!.id))!)]).toEqual(['CHA-002-01', 'FR-005-08', 'FR-001-06']);
  });

  it('una segunda vez no entra', async () => { await expect(traerDelPanel(m.conexion, leerDelPanel(armar(PRODUCTOS, VARIANTES)))).rejects.toThrow('La tienda ya tiene datos'); });
});

describe('R40 · un archivo que no se puede traer', () => {
  const con = (cambiar: (a: Archivo) => void) => () => leerDelPanel(armar(structuredClone(PRODUCTOS), structuredClone(VARIANTES), cambiar));
  const fila = (t: string, i: number, c: Fila) => con((a) => { Object.assign(a.tables[t]!.rows[i]!, c); });
  it('si ya tiene ventas o caja, frena y dice qué trae: este pase es solo del stock', () => {
    for (const [t, dice] of [['sales', 'ventas'], ['lines', 'prendas vendidas'], ['shifts', 'turnos de caja'], ['movements', 'movimientos de caja']] as const)
      expect(con((a) => { a.tables[t]!.rows.push({ id: 1 }); a.dice[t] = 1; })).toThrow(`Ya tiene ${dice} (1), y este pase trae solo el stock.`);
  });
  it('si está incompleto, cortado o cambió de forma, no empieza', () => {
    for (const [f, dice] of [
      [con((a) => { a.dice.products = 9; }), 'De products dice 9 filas y trae 8'], [con((a) => { delete a.dice.variants; }), 'No dice cuántas filas tiene variants'], [con((a) => { a.format = 'froda.database-export.v2'; }), 'Es de otra versión de la exportación: froda.database-export.v2'],
      [con((a) => { delete a.tables.shifts; }), 'Falta la tabla shifts'], [con((a) => { a.tables.reservas = { columns: ['id'], rows: [] }; a.dice.reservas = 0; }), 'Trae la tabla reservas, que este pase no conoce'],
      [con((a) => { a.tables.products!.columns.push('tela'); }), 'La tabla products cambió'], [() => leerDelPanel(armar(PRODUCTOS, VARIANTES).slice(0, 2500)), 'No se puede leer'], [() => leerDelPanel(''), 'No se puede leer'],
    ] as const) expect(f).toThrow(dice);
  });
  it('un dato que no se entiende se dice con su código, y todos juntos', () => {
    for (const [f, dice] of [
      [fila('products', 2, { code: 'FR-1' }), '«FR-1» no es un código de prenda'], [fila('products', 3, { code: 'FR-001' }), 'FR-001: está dos veces'], [fila('products', 2, { name: 'x'.repeat(121) }), 'FR-001: el nombre no entra en 120 letras'],
      [fila('products', 2, { cash: '1000' }), 'FR-001: el precio no es un número'], [fila('products', 2, { real_cost: -1 }), 'FR-001: el costo final no es un número'], [fila('products', 2, { trip: null }), 'FR-001: no dice de qué viaje es'], [fila('products', 2, { active: 'sí' }), 'FR-001: no dice si está activa'],
      [fila('variants', 0, { sku: 'FR-001' }), '«FR-001» no es un código de etiqueta'], [fila('variants', 1, { sku: 'FR-001-02' }), 'FR-001-02: está dos veces'], [fila('variants', 0, { code: 'FR-099' }), 'no es una etiqueta de FR-099'], [fila('variants', 0, { qty: 1.5 }), 'FR-001-02: la cantidad no es un número'],
      [fila('variants', 0, { size: 'S' }), 'FR-001-01: es el mismo color y talle que FR-001-02'], [fila('variants', 0, { color: 'x'.repeat(31) }), 'FR-001-02: el color no entra en 30 letras'],
    ] as const) expect(f).toThrow(dice);
    expect(con((a) => { a.tables.products!.rows[2]!.cash = 'x'; a.tables.variants!.rows[0]!.qty = -1; })).toThrow(/Hay 2 problemas en el archivo:\n- FR-001: el precio no es un número\.\n- FR-001-02: la cantidad/);
  });
  it('si lo que quedó guardado no da igual, se deshace todo', async () => {
    const m = await mundoLocal();
    try {
      // La base cambia una cantidad por su cuenta: la comparación lo tiene que ver.
      await m.conexion.consultar(`create function pg_temp.cambia() returns trigger language plpgsql as $$ begin if new.codigo = 'FR-001-02' then new.unidades := 9; end if; return new; end $$`);
      await m.conexion.consultar('create trigger cambia before insert on tienda.talles for each row execute function pg_temp.cambia()');
      await expect(traerDelPanel(m.conexion, leerDelPanel(armar(PRODUCTOS, VARIANTES)))).rejects.toThrow(/No da igual y no se pasó nada: FR-001-02 · FR-001 · 2 .*; FR-001-02 · FR-001 · 9/);
      expect(await m.conexion.consultar('select (select count(*) from tienda.prendas) + (select count(*) from tienda.codigos) + (select count(*) from tienda.viajes) as n')).toEqual([{ n: 0 }]);
    } finally { await m.cerrar(); }
  });
});

/** El comando de verdad, como se escribe en la terminal. Llamar a la función no alcanza: una vez el comando se cortaba y la función andaba. */
const comando = (tienda: string, ...args: string[]) => new Promise<{ codigo: number; dice: string }>((listo) => { execFile(process.execPath, ['pase/correr.mjs', ...args], { env: { ...process.env, TIENDA_DATOS: tienda } }, (e, sale, error) => listo({ codigo: e ? Number(e.code) : 0, dice: sale + error })); });

it('R40 y R41 · el comando arma la tienda con las fotos que haya, y cuenta qué pasó en palabras', async () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'froda-panel-')), fotos = join(carpeta, 'suyas'), tienda = join(carpeta, 'tienda');
  try {
    mkdirSync(fotos);
    for (const [n, ancho] of [['FR-001.jpg', 900], ['rem-001.JPG', 400]] as const) await sharp({ create: { width: ancho, height: Math.round(ancho * 1.25), channels: 3, background: '#C9B394' } }).withExif({ IFD0: { Artist: 'Alguien' } }).jpeg().toFile(join(fotos, n));
    writeFileSync(join(fotos, 'CHA-002.jpg'), 'esto no es una foto');
    const archivo = join(carpeta, 'datos.md'); writeFileSync(archivo, armar(PRODUCTOS, VARIANTES));
    const roto = join(carpeta, 'roto.md'); writeFileSync(roto, armar(PRODUCTOS, VARIANTES, (a) => { a.dice.products = 99; }));
    const mal = await comando(tienda, roto);
    expect(mal.codigo).toBe(1); expect(mal.dice).toContain('products'); expect(existsSync(join(tienda, 'base'))).toBe(false);
    const { codigo, dice } = await comando(tienda, archivo, '--fotos', fotos);
    expect(codigo, dice).toBe(0);
    expect(dice).toContain('Pasó todo y da igual, etiqueta por etiqueta: 7 modelos, que con cada color son 9 prendas, 10 etiquetas y 14 unidades para vender.');
    expect(dice).toContain('Primer viaje: 2 modelos y 0 unidades. No dice la fecha');
    expect(dice).toContain('- Color, en 4: CHA-002, FR-002 a FR-003, REM-001');
    expect(dice).toContain('Fotos de referencia: 2 de 6. No están en la carpeta o no se pueden abrir: CHA-002, FR-003 a FR-005.');
    expect(existsSync(join(tienda, 'datos-reales'))).toBe(true);
    expect(await comando(tienda, archivo)).toMatchObject({ codigo: 1, dice: expect.stringContaining('Para armarla otra vez: --de-cero') });
    const guardadas = readdirSync(join(tienda, 'fotos'));
    expect(guardadas.map((n) => n.replace(/^[a-z0-9]{32}-/, '')).sort()).toEqual(['320.webp', '320.webp', '400.webp', '480.webp', '720.webp']);
    expect((await sharp(readFileSync(join(tienda, 'fotos', guardadas[0]!))).metadata()).exif).toBeUndefined();
    const { db, conexion } = await abrirPglite(join(tienda, 'base'));
    try { expect(await conexion.consultar('select g.codigo, count(*)::integer as n from tienda.referencias r join tienda.prendas g on g.id = r.prenda_id group by 1 order by 1')).toEqual([{ codigo: 'FR-001', n: 2 }, { codigo: 'REM-001', n: 1 }]); } finally { await db.close(); }
  } finally { rmSync(carpeta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}, 90_000); // Son tres programas enteros, uno detrás del otro.

it('R40 · dos prendas que se llaman igual no comparten la dirección', () => {
  const l = prendasDe(leerDelPanel(armar([producto('FR-001'), producto('FR-002'), producto('FR-003')], [variante('FR-001-01', 'Negro', 'M'), variante('FR-002-01', 'Negro', 'M'), variante('FR-002-02', '?', 'M'), variante('FR-003-01', 'Blanco', 'M')])));
  expect(l.map((p) => p.slug)).toEqual(['blusa-de-prueba', 'blusa-de-prueba-negro', 'blusa-de-prueba-2', 'blusa-de-prueba-3']);
});
