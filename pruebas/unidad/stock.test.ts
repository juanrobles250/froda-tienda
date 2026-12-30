// Los códigos de las etiquetas, lo que se hace con uno al vender, lo que falta saber de una prenda, los precios desde el costo y el resumen del stock (R30, R31, R33 a R36, R38 y R39).
import { describe, expect, it } from 'vitest';
import { leerCierre, leerPrecios } from '../../app/aplicacion/leer-plata.ts';
import { leerPrenda, leerViaje, type FormularioPrenda } from '../../app/aplicacion/leer-prenda.ts';
import { contenidoDelQr, leerCodigo, numeroDe } from '../../app/dominio/codigo.ts';
import { leerMultiplicador, precioDesdeCosto } from '../../app/dominio/dinero.ts';
import { textoUnidades, type Prenda } from '../../app/dominio/prenda.ts';
import { resumenDeStock } from '../../app/dominio/stock.ts';
import { buscarPrendas, leida, porModelo, type PrendaParaVender } from '../../app/dominio/venta.ts';

describe('R30, R31 y R38 · el código de una etiqueta', () => {
  it('se lee como venga: solo, corto, con la dirección entera o de un lector con el teclado en otro idioma', () => {
    for (const [t, es] of [['FR-012-01', 'FR-012-01'], ['fr-012-01', 'FR-012-01'], ['FR-012', 'FR-012'], ['fr-0012-1', 'FR-012-01'], ['fr12-3', 'FR-012-03'], ['fr12', 'FR-012'], ['12-1', 'FR-012-01'], [' 0012-01 ', 'FR-012-01'], ['FR-1234-12', 'FR-1234-12'], ['FR-012-00', 'FR-012'],
      ['HTTPS://TIENDA.TEST/E/FR-012-01', 'FR-012-01'], ['https://tienda.test/e/fr-012-01', 'FR-012-01'], ["FR'012'01", 'FR-012-01'], ["httpsÑ--tienda.test-e-FR'012'01", 'FR-012-01'],
      // Los del panel anterior, que empiezan con el tipo de prenda.
      ['REM-014', 'REM-014'], ['rem-14', 'REM-014'], ['CHA-002-01', 'CHA-002-01'], ["httpsÑ--tienda.test-e-REM'014'02", 'REM-014-02'], ['https://tienda.test/e/pan-021', 'PAN-021']] as const) expect([t, leerCodigo(t)]).toEqual([t, es]);
  });
  it('un número suelto no es un código, porque puede ser un talle; un tipo con un número, tampoco', () => {
    for (const t of ['', '38', '0012', 'FR', 'FR-', 'FR-0', 'vestido', 'jean 42', 'top 38', 'blusa-12-1', 'https://otra.test/producto/7790001234567', '7790001234567', 'fr-012-01 negro', '3865-687508', '[COLOR]']) expect([t, leerCodigo(t)]).toEqual([t, null]);
  });
  it('siempre queda escrito igual: leer lo leído no lo cambia', () => {
    for (const t of ['fr12-3', 'REM-14', 'FR-1234', 'fr-000999-7', 'FR-012-100']) { const c = leerCodigo(t)!; expect([c, leerCodigo(c)]).toEqual([c, c]); expect(c).toMatch(/^[A-Z]{2,4}-([0-9]{3}|[1-9][0-9]{3,5})(-([0-9]{2}|[1-9][0-9]{2}))?$/); }
    expect(['FR-012-03', 'REM-014', 'FR-1234'].map(numeroDe)).toEqual([12, 14, 1234]);
  });
  it('el QR lleva la dirección en mayúsculas si la tienda está publicada, y si no, solo el código', () => {
    expect([contenidoDelQr('FR-012-01', 'https://tienda.test'), contenidoDelQr('REM-014-01', 'http://localhost:4180')]).toEqual(['HTTPS://TIENDA.TEST/E/FR-012-01', 'REM-014-01']);
    expect(contenidoDelQr('FR-012-01', 'https://tienda.test')).toMatch(/^[0-9A-Z $%*+\-./:]+$/); // Lo que entra en el modo más corto de un QR.
    for (const sitio of ['https://tienda.test', 'http://localhost:4180']) expect(leerCodigo(contenidoDelQr('REM-014-01', sitio))).toBe('REM-014-01');
  });
});

const talle = (id: string, codigo: string, nombre: string | null, libres: number) => ({ id, codigo, nombre, libres, reservas: [] });
const prenda = (codigo: string, color: string, talles: PrendaParaVender['talles'], modelo = codigo): PrendaParaVender => ({ id: `${codigo} ${color}`, codigo, modelo, nombre: 'Pantalón ancho', color, tipo: 'Pantalones', precio: 100, foto: null, talles });
// FR-012 vino en dos colores que se cargaron juntos: comparten el código, y cada etiqueta es de uno.
const PRENDAS = [prenda('FR-012', 'Negro', [talle('a', 'FR-012-01', 'S', 1), talle('b', 'FR-012-03', 'M', 0)], 'x'), prenda('FR-040', 'Azul', [talle('c', 'FR-040-01', '38', 2)]), prenda('FR-012', 'Blanco', [talle('d', 'FR-012-02', 'S', 1)], 'x'),
  prenda('REM-013', 'Gris', [talle('e', 'REM-013-01', 'S', 1), talle('f', 'REM-013-02', 'M', 1)])];

describe('R31 y R38 · vender con la etiqueta', () => {
  const que = (t: string, puestas: string[] = []) => { const r = leida(PRENDAS, leerCodigo(t)!, puestas); return 'talle' in r ? [r.que, r.talle.id] : r.que === 'elegir' ? [r.que, r.prenda.color, r.colores] : [r.que]; };
  it('suma la que se leyó, y otra unidad si hay', () => {
    expect([que('FR-012-01'), que('FR-012-02'), que('FR-040-01', ['c']), que('rem-13-2')]).toEqual([['suma', 'a'], ['suma', 'd'], ['suma', 'c'], ['suma', 'f']]);
  });
  it('dice qué pasa si no se puede: ya está en la cuenta, está reservada o no está para vender', () => {
    expect([que('FR-012-01', ['a']), que('FR-040-01', ['c', 'c']), que('FR-012-03'), que('FR-012-09'), que('FR-099-01'), que('FR-099')]).toEqual([['puesta', 'a'], ['puesta', 'c'], ['reservada', 'b'], ['no-esta'], ['no-esta'], ['no-esta']]);
  });
  it('con el código solo, la suma si queda una sola para vender; si hay más, se elige el talle o el color', () => {
    expect([que('FR-012'), que('FR-012', ['d']), que('FR-012', ['a']), que('FR-040'), que('REM-013'), que('REM-013', ['e'])]).toEqual([['elegir', 'Negro', true], ['suma', 'a'], ['suma', 'd'], ['suma', 'c'], ['elegir', 'Gris', false], ['suma', 'f']]);
  });
  it('se encuentra escribiendo el código de la etiqueta, y el número suelto también sirve para el talle', () => {
    const c = (t: string) => buscarPrendas(PRENDAS, t).map((p) => `${p.codigo} ${p.color}`);
    expect([c('fr-012-01'), c('12-2'), c('fr 12'), c('12'), c('38'), c('HTTPS://TIENDA.TEST/E/FR-040-01'), c('rem-013 gris')]).toEqual([['FR-012 Negro'], ['FR-012 Blanco'], ['FR-012 Negro', 'FR-012 Blanco'], ['FR-012 Negro', 'FR-012 Blanco'], ['FR-040 Azul'], ['FR-040 Azul'], ['REM-013 Gris']]);
  });
  it('los colores de un modelo van juntos, en el lugar del primero', () => {
    expect(porModelo(PRENDAS).map((g) => g.map((p) => p.color))).toEqual([['Negro', 'Blanco'], ['Azul'], ['Gris']]);
  });
});

describe('R32 · cuántas hay', () => {
  it('"Pieza única" solo si es una en todos los colores', () => {
    const p = (c: Partial<Prenda>) => textoUnidades({ id: 'a', slug: 'a', nombre: '', descripcion: '', tipo: '', color: '', precio: null, estado: 'publicada', publicadaEn: null, fotos: [], talles: [{ id: '1', nombre: 'M', medidas: '', libres: 1, reservada: false }], unica: false, unicaEnSuColor: false, ...c });
    expect([p({ unica: true, unicaEnSuColor: true }), p({ unicaEnSuColor: true }), p({})]).toEqual(['Pieza única', 'Única en este color', 'Queda una']);
  });
});

describe('R33 · el viaje de una prenda', () => {
  const internos = { proveedor: '', viaje: '', viajeNombre: '', viajeFecha: '', costo: '', notas: '' };
  const leer = (c: Partial<FormularioPrenda>) => leerPrenda({ id: null, nueva: null, version: null, nombre: 'Blusa', tipo: 'Blusas', color: 'Negro', precio: '', descripcion: '', talles: [{ id: '', nombre: 'M', medidas: '', libres: '1', vistas: '0' }], combina: [], ...c });
  it('es uno de los que hay, ninguno, o uno nuevo con su nombre y su fecha', () => {
    expect(leer({ internos: { ...internos, viaje: 'v1' } })).toMatchObject({ prenda: { viaje: 'v1' } });
    expect(leer({ internos })).toMatchObject({ prenda: { viaje: null } });
    const nuevo = leer({ internos: { ...internos, viaje: 'nuevo', viajeNombre: ' Buenos  Aires ', viajeFecha: '2026-10-05' } });
    expect(nuevo).toMatchObject({ prenda: { viajeNuevo: { nombre: 'Buenos Aires', fecha: '2026-10-05' } } }); expect(nuevo).not.toHaveProperty('prenda.viaje');
    expect(leer({ internos: { ...internos, viaje: 'nuevo' } })).toEqual({ errores: { viajeNombre: 'Ponele un nombre al viaje.', viajeFecha: 'Poné la fecha del viaje.' } });
    expect(leer({})).not.toHaveProperty('prenda.viaje'); // Si no se mandó, queda el que tenía.
  });
  it('la fecha existe y ya pasó', () => {
    const e = (fecha: string) => { const r = leerViaje({ nombre: 'x', fecha }, '2026-12-24'); return 'errores' in r ? r.errores.fecha : null; };
    expect([e('2026-12-24'), e('2026-12-25'), e('2026-13-40'), e('ayer')]).toEqual([null, 'Esa fecha todavía no llegó.', 'Poné la fecha del viaje.', 'Poné la fecha del viaje.']);
  });
  it('otro color lleva el color en su dirección', () => {
    expect(leer({ colorDe: 'p1' })).toMatchObject({ prenda: { colorDe: 'p1', slug: 'blusa-negro' } }); expect(leer({})).toMatchObject({ prenda: { slug: 'blusa' } });
  });
});

describe('R39 · lo que todavía no se sabe', () => {
  const internos = { proveedor: '', viaje: '', viajeNombre: '', viajeFecha: '', costo: '', notas: '' };
  const leer = (c: Partial<FormularioPrenda>) => leerPrenda({ id: 'p1', nueva: null, version: 'v', nombre: '', tipo: 'Remeras', color: '', precio: '', descripcion: '', talles: [], combina: [], internos, ...c });
  it('una que ya está en el stock se guarda sin el nombre, el color ni los talles, y queda entre corchetes', () => {
    expect(leer({ borrador: true })).toMatchObject({ prenda: { nombre: '[NOMBRE]', color: '[COLOR]', precio: null, talles: [] } });
    expect(leer({ borrador: true, nombre: 'Remera', color: '[COLOR] Rayado', conColores: true })).toMatchObject({ prenda: { nombre: 'Remera', color: '[COLOR] Rayado', slug: 'remera-rayado' } });
  });
  it('una nueva, o una publicada, sí los pide', () => {
    for (const c of [{}, { id: null }]) { const r = leer(c); expect('errores' in r && Object.keys(r.errores)).toEqual(['nombre', 'color', 'talles']); }
  });
  it('un viaje que ya está puede seguir sin fecha; uno nuevo, no', () => {
    expect(leerViaje({ nombre: 'Primer viaje', fecha: '' }, '2026-12-24', true)).toEqual({ viaje: { nombre: 'Primer viaje', fecha: null } });
    expect([leerViaje({ nombre: 'Uno', fecha: '' }, '2026-12-24'), leerViaje({ nombre: 'Uno', fecha: '2027-01-01' }, '2026-12-24', true)]).toEqual([{ errores: { fecha: 'Poné la fecha del viaje.' } }, { errores: { fecha: 'Esa fecha todavía no llegó.' } }]);
  });
});

describe('R34 · el precio desde el costo', () => {
  it('multiplica y sube hasta el número redondo', () => {
    for (const [costo, por, a, da] of [[1_825_050, 2, 0, 3_650_100], [1_825_050, 2, 100_00, 3_660_000], [1_800_000, 2, 1000_00, 3_600_000], [1_800_100, 2, 1000_00, 3_700_000], [1_000_000, 2.2, 500_00, 2_200_000], [333_333, 1.15, 0, 383_333]] as const) expect([costo, por, a, precioDesdeCosto(costo, por, a)]).toEqual([costo, por, a, da]);
  });
  it('entiende el multiplicador con coma o con punto, y no acepta vender a pérdida', () => {
    expect(['2', '2,2', ' 2.25 ', '1', '20'].map(leerMultiplicador)).toEqual([2, 2.2, 2.25, 1, 20]);
    expect(['', '0', '0,5', '-2', '21', 'doble', '2,255', '1e1'].map(leerMultiplicador)).toEqual(Array(8).fill(undefined));
  });
  it('guarda los que tienen precio, deja las vacías como estaban y marca lo que no se entiende', () => {
    expect(leerPrecios(['a', 'b'], ['45.000', ''])).toEqual({ precios: [{ id: 'a', precio: 4_500_000 }] });
    expect(leerPrecios(['a', 'b'], ['mil', '0'])).toMatchObject({ errores: { 'precio-a': expect.any(String), 'precio-b': expect.any(String) } });
    expect(leerPrecios(['a'], [' '])).toEqual({ errores: { precios: 'No hay ningún precio para guardar.' } });
  });
});

describe('R35 · el resumen del stock', () => {
  const de = (id: string, tipo: string, precio: number | null, estado: 'borrador' | 'publicada' | 'retirada', [unidades, vendidas = 0, reservadas = 0]: number[], c: { modelo?: string; nombre?: string; color?: string; foto?: boolean; talle?: string | null } = {}) =>
    ({ id, nombre: c.nombre ?? 'Una', color: c.color ?? 'Negro', tipo, precio, estado, modelo: c.modelo ?? id, foto: c.foto === false ? null : {}, talles: [{ nombre: c.talle === undefined ? 'M' : c.talle, unidades: unidades!, vendidas, reservadas }] });
  const r = resumenDeStock([de('a', 'Vestidos', 100, 'publicada', [3, 1, 1]), de('b', 'Pantalones', 50, 'publicada', [4], { modelo: 'x' }), de('c', 'Pantalones', null, 'borrador', [2], { modelo: 'x', foto: false }), de('d', 'Vestidos', 100, 'publicada', [1, 1]),
    de('e', 'Tops', 10, 'borrador', [1], { talle: null }), de('f', 'Tops', 10, 'borrador', [1]), de('g', 'Abrigos', 900, 'borrador', [1, 1])]);
  it('cuenta lo que se puede vender: lo vendido y lo reservado, no', () => {
    expect(r).toMatchObject({ prendas: 5, modelos: 4, unidades: 1 + 4 + 2 + 1 + 1, reservadas: 1, valen: 100 + 200 + 10 + 10, sinPrecio: 2 });
    expect(r.tipos).toEqual([{ tipo: 'Pantalones', unidades: 6 }, { tipo: 'Tops', unidades: 2 }, { tipo: 'Vestidos', unidades: 1 }]);
  });
  it('de cada una sin publicar dice qué le falta, y si no le falta nada también está', () => {
    expect(r.porCompletar.map((x) => [x.prenda.id, x.faltan])).toEqual([['c', ['foto', 'precio']], ['e', ['talle']], ['f', []]]);
  });
  it('también están las que no dicen cuántas hay; las que ya se vendieron, no', () => {
    const l = resumenDeStock([{ ...de('h', 'Remeras', null, 'borrador', [0], { nombre: '[NOMBRE]', color: '[COLOR]', foto: false }), talles: [] }, de('i', 'Remeras', 10, 'borrador', [0]), de('j', 'Remeras', 10, 'borrador', [1, 1])]);
    expect(l.porCompletar.map((x) => [x.prenda.id, x.faltan])).toEqual([['h', ['foto', 'nombre', 'color', 'precio', 'unidades']]]);
  });
  it('sin prendas da cero, no un error', () => { expect(resumenDeStock([])).toEqual({ prendas: 0, modelos: 0, unidades: 0, reservadas: 0, valen: 0, sinPrecio: 0, tipos: [], porCompletar: [] }); });
});

describe('R36 · cerrar la caja', () => {
  const leer = (c: Record<string, string>) => leerCierre((k) => ({ intento: 'i', habia: '500000', ...c })[k] ?? '');
  it('cero es una cuenta válida y vacío no; retirar es opcional y no pasa de lo contado', () => {
    expect(leer({ hay: '0' })).toEqual({ valor: { intento: 'i', hay: 0, habia: 500_000, retiro: 0, nota: '' } });
    expect(leer({ hay: '5.000,50', retiro: '1.000', nota: ' x ' })).toMatchObject({ valor: { hay: 500_050, retiro: 100_000, nota: 'x' } });
    for (const [c, campos] of [[{ hay: '' }, ['hay']], [{ hay: 'mucho', retiro: 'todo' }, ['hay', 'retiro']], [{ hay: '1.000', retiro: '1.001' }, ['retiro']]] as const) { const r = leer(c); expect('errores' in r && Object.keys(r.errores)).toEqual(campos); }
  });
});
