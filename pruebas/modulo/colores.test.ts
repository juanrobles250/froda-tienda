// Lo que se sumó del otro panel: el código de cada etiqueta, los colores de un modelo, los viajes, los precios desde el costo, lo que falta saber de una prenda y su foto de referencia (R30, R32 a R34, R38, R39 y R41).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Panel, PrendaEditada } from '../../app/aplicacion/puertos-panel.ts';
import type { Ficha } from '../../app/aplicacion/puertos.ts';
import { textoUnidades } from '../../app/dominio/prenda.ts';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { noCoinciden } from './controles.ts';
import { equipoDe, falla } from './equipo.ts';
import { motivo, mundoLocal, type Mundo } from './preparar.ts';

let m: Mundo, panel: Panel, formulario: Awaited<ReturnType<typeof equipoDe>>['formulario'], efectivo: string;
beforeAll(async () => { m = await mundoLocal(); ({ panel, formulario, efectivo } = await equipoDe(m)); await m.hora(new Date('2026-12-20T15:00:00-03:00')); });
afterAll(async () => { expect(await noCoinciden(m.conexion)).toEqual({}); await m.cerrar(); });

const nueva = (c: Partial<PrendaEditada> = {}): PrendaEditada => ({ id: null, slug: 'camisa-de-lino', nombre: 'Camisa de lino', descripcion: '', tipo: 'Camisas', color: 'Blanco', precio: 4_000_000, combina: [], talles: [{ id: null, nombre: 'M', medidas: '', libres: 1, libresVistas: 0 }], ...c });
const cargar = async (c: Partial<PrendaEditada> = {}, publicar = false) => {
  const { id, slug } = await panel.guardarPrenda(nueva(c));
  if (publicar) { await panel.sumarFoto(id, { clave: randomUUID().replaceAll('-', ''), formato: 'webp', ancho: 1080, alto: 1350, anchos: [320, 1080], alternativo: '', plano: null }); await panel.publicar(id); }
  return { id, slug };
};
const ver = async (id: string) => (await panel.prenda(id))!;
const enLaTienda = (slug: string) => m.base.llamar<Ficha>('ficha', { slug });
const guardar = async (id: string, c: Partial<PrendaEditada>) => panel.guardarPrenda(formulario(await ver(id), c));

const talles = (...nombres: (string | null)[]): PrendaEditada['talles'] => nombres.map((nombre) => ({ id: null, nombre, medidas: '', libres: 1, libresVistas: 0 }));
const etiquetas = async (id: string) => (await ver(id)).talles.map((t) => [t.nombre, t.codigo.slice(-2)]);

describe('R30 y R38 · el código que va en la etiqueta', () => {
  it('cada talle tiene el suyo, y el de uno que se borró no se vuelve a usar', async () => {
    const { id } = await cargar({ talles: talles('S', 'M', 'L') });
    const { codigo } = await ver(id);
    expect(codigo).toMatch(/^FR-\d{3}$/);
    expect((await ver(id)).talles.map((t) => [t.nombre, t.codigo])).toEqual([['S', `${codigo}-01`], ['M', `${codigo}-02`], ['L', `${codigo}-03`]]);
    const f = formulario(await ver(id));
    await panel.guardarPrenda({ ...f, talles: [f.talles[0]!, ...talles('XL'), f.talles[1]!] });
    // El XL no hereda el 03 de la L: una etiqueta ya impresa no puede llevar a otra cosa. Y cambiar el orden no cambia los códigos.
    expect(await etiquetas(id)).toEqual([['S', '01'], ['XL', '04'], ['M', '02']]);
    const enLaLista = (await panel.prendas()).find((p) => p.id === id)!, paraVender = (await panel.paraVender()).find((p) => p.id === id)!;
    expect([enLaLista.talles.map((t) => t.codigo), paraVender.talles.map((t) => t.codigo), paraVender.codigo]).toEqual([['01', '04', '02'].map((n) => `${codigo}-${n}`), ['01', '04', '02'].map((n) => `${codigo}-${n}`), enLaLista.codigo]);
  });

  it('otro color lleva el mismo código y sigue la numeración; uno que ya estaba cargado conserva el suyo', async () => {
    const blanca = await cargar({ nombre: 'Buzo', talles: talles('S', 'M') }), negra = await cargar({ nombre: 'Buzo', color: 'Negro', colorDe: blanca.id, talles: talles('S') }), suelta = await cargar({ nombre: 'Buzo', color: 'Gris' });
    const [b, n, s] = [await ver(blanca.id), await ver(negra.id), await ver(suelta.id)];
    expect([n.codigo, await etiquetas(negra.id)]).toEqual([b.codigo, [['S', '03']]]);
    expect(s.codigo).not.toBe(b.codigo);
    await panel.unirColor(suelta.id, blanca.id); await panel.separarColor(negra.id);
    expect([(await ver(suelta.id)).codigo, (await ver(negra.id)).codigo]).toEqual([s.codigo, b.codigo]);
    // Cada una sigue numerando con su código, estén juntas o separadas.
    await guardar(blanca.id, { talles: [...formulario(await ver(blanca.id)).talles, ...talles('L')] });
    expect(await etiquetas(blanca.id)).toEqual([['S', '01'], ['M', '02'], ['L', '04']]);
  });

  it('un código no se vuelve a dar aunque se borre la prenda, y si el que sigue ya está tomado, se saltea', async () => {
    const { id } = await cargar(), { codigo } = await ver(id), numero = Number(codigo.slice(3)), tras = (n: number) => `FR-${String(numero + n).padStart(3, '0')}`;
    await panel.borrarPrenda(id);
    await m.conexion.consultar('insert into tienda.codigos (codigo) values ($1)', [tras(1)]);
    expect((await ver((await cargar()).id)).codigo).toBe(tras(2));
  });

  it('el código lleva a la página de la prenda si está en la tienda, y a nada si todavía no se publicó', async () => {
    const { id, slug } = await cargar({ nombre: 'Con etiqueta', slug: 'con-etiqueta' }), { codigo, talles: [t] } = await ver(id), porCodigo = (c: unknown) => m.base.llamar<string | null>('por_codigo', { codigo: c });
    expect([await porCodigo(codigo), await porCodigo(t!.codigo), await porCodigo('FR-9999'), await porCodigo('cualquier cosa'), await porCodigo(null)]).toEqual([null, null, null, null, null]);
    await panel.sumarFoto(id, { clave: randomUUID().replaceAll('-', ''), formato: 'webp', ancho: 1080, alto: 1350, anchos: [320], alternativo: '', plano: null });
    await panel.publicar(id);
    expect([await porCodigo(codigo), await porCodigo(t!.codigo)]).toEqual([slug, slug]);
    // Una etiqueta de un talle que ya se borró lleva a la prenda igual.
    expect(await porCodigo(`${codigo}-09`)).toBe(slug);
    // Con otro color, cada etiqueta lleva al suyo. Si ese no está publicado, a ninguno: no es la misma prenda.
    const negra = await cargar({ nombre: 'Con etiqueta', slug: 'con-etiqueta-negro', color: 'Negro', colorDe: id }), suya = (await ver(negra.id)).talles[0]!.codigo;
    expect(await porCodigo(suya)).toBeNull();
    await panel.sumarFoto(negra.id, { clave: randomUUID().replaceAll('-', ''), formato: 'webp', ancho: 1080, alto: 1350, anchos: [320], alternativo: '', plano: null });
    await panel.publicar(negra.id);
    expect([await porCodigo(suya), await porCodigo(t!.codigo), await porCodigo(codigo)]).toEqual([negra.slug, slug, slug]);
    await panel.retirar(id);
    expect([await porCodigo(t!.codigo), await porCodigo(codigo)]).toEqual([slug, negra.slug]); // La página de la suya dice que ya no está. El código solo lleva a la que todavía se vende.
  });
});

describe('R39 · lo que todavía no se sabe', () => {
  it('sin nombre, color ni talles se guarda, y no se publica hasta completarla', async () => {
    const { id } = await cargar({ slug: 'rem-014', nombre: '[NOMBRE]', color: '[COLOR]', precio: null, talles: [] });
    expect(await falla(panel.publicar(id))).toMatchObject({ motivo: 'falta', detalle: ['foto', 'nombre', 'color', 'precio', 'unidades'] });
    await panel.sumarFoto(id, { clave: randomUUID().replaceAll('-', ''), formato: 'webp', ancho: 1080, alto: 1350, anchos: [320], alternativo: '', plano: null });
    await guardar(id, { nombre: 'Remera con pinzas', slug: 'remera-con-pinzas', color: '[COLOR] Rayado', precio: 100, talles: talles('M') });
    expect(await falla(panel.publicar(id))).toMatchObject({ detalle: ['color'] });
    await guardar(id, { color: 'Azul', slug: 'remera-con-pinzas' });
    expect(await motivo(panel.publicar(id))).toBe('ok');
    // Publicada, ya no puede volver a quedar sin saberse.
    expect(await falla(guardar(id, { color: '[COLOR]' }))).toMatchObject({ motivo: 'falta', detalle: ['color'] });
  });

  it('la dirección sigue al nombre mientras no se publicó; después no cambia más', async () => {
    const [a, b] = [await cargar({ nombre: '[NOMBRE]', slug: 'rem-020' }), await cargar({ nombre: 'Remera lisa', slug: 'remera-lisa' })];
    await guardar(a.id, { nombre: 'Remera lisa', slug: 'remera-lisa' });
    expect([(await ver(a.id)).slug, (await ver(b.id)).slug]).toEqual(['remera-lisa-2', 'remera-lisa']);
    await guardar(b.id, { precio: 100, slug: 'otra-cosa' }); // Si no cambió el nombre, no hay por qué cambiarla.
    expect((await ver(b.id)).slug).toBe('remera-lisa');
    await panel.sumarFoto(b.id, { clave: randomUUID().replaceAll('-', ''), formato: 'webp', ancho: 1080, alto: 1350, anchos: [320], alternativo: '', plano: null });
    await panel.publicar(b.id); await panel.retirar(b.id);
    await guardar(b.id, { nombre: 'Remera básica', slug: 'remera-basica' });
    expect(await ver(b.id)).toMatchObject({ nombre: 'Remera básica', slug: 'remera-lisa' }); // Ya la pudieron compartir.
  });

  it('un viaje sin fecha queda en la lista, después de los que la tienen', async () => {
    const { id } = await panel.guardarViaje({ id: null, version: null, nombre: 'Sin fecha', fecha: null }), p = await cargar({ viaje: id });
    expect([(await panel.viajes()).at(-1), (await ver(p.id)).viaje]).toMatchObject([{ nombre: 'Sin fecha', fecha: null, prendas: 1 }, { nombre: 'Sin fecha', fecha: null }]);
    expect((await panel.inversion()).find((x) => x.viaje?.id === id)).toMatchObject({ viaje: { fecha: null }, unidades: 1 });
    await panel.guardarViaje({ id, version: (await panel.viajes()).at(-1)!.version, nombre: 'Sin fecha', fecha: '2026-11-20' });
    expect((await ver(p.id)).viaje?.fecha).toBe('2026-11-20');
  });
});

describe('R41 · la foto de referencia', () => {
  const conReferencia = async (id: string, clave = randomUUID().replaceAll('-', '')) => { await m.conexion.consultar(`insert into tienda.referencias (prenda_id, clave, formato, ancho, alto, anchos) values ($1, $2, 'webp', 720, 960, '{320,480,720}')`, [id, clave]); return clave; };
  it('la ve el equipo hasta que la prenda tiene las suyas; no sirve para publicarla y no sale nunca en la tienda', async () => {
    const { id, slug } = await cargar({ nombre: 'Del otro panel', slug: 'del-otro-panel' }, true), otra = await cargar({ nombre: 'Del otro panel', slug: 'del-otro-panel-negro', color: 'Negro', colorDe: id });
    const [suya, deOtra] = [await conReferencia(id), await conReferencia(otra.id)], enLaLista = async (x: string) => (await panel.prendas()).find((p) => p.id === x)!, enVender = async (x: string) => (await panel.paraVender()).find((p) => p.id === x)!.foto?.clave;
    expect(await enLaLista(otra.id)).toMatchObject({ foto: null, referencia: { clave: deOtra, anchos: [320, 480, 720] } });
    expect([await enVender(otra.id), (await ver(id)).colores[0]!.foto?.clave, (await ver(otra.id)).referencia?.clave]).toEqual([deOtra, deOtra, deOtra]);
    expect(await falla(panel.publicar(otra.id))).toMatchObject({ motivo: 'falta', detalle: ['foto'] });
    // La que ya tiene fotos propias muestra esas.
    expect([(await enLaLista(id)).referencia, await enVender(id) === suya]).toEqual([null, false]);
    expect(JSON.stringify([await enLaTienda(slug), await m.base.llamar('catalogo')])).not.toMatch(new RegExp(`${suya}|${deOtra}|referencia`));
  });
  it('al borrar la prenda se borra, salvo que otro color use la misma', async () => {
    const a = await cargar({ nombre: 'Borrar', slug: 'borrar-a' }), b = await cargar({ nombre: 'Borrar', slug: 'borrar-b', color: 'Negro', colorDe: a.id });
    const clave = await conReferencia(a.id); await conReferencia(b.id, clave);
    expect(await panel.borrarPrenda(a.id)).toEqual([]);
    expect(await panel.borrarPrenda(b.id)).toMatchObject([{ clave, formato: 'webp', anchos: [320, 480, 720] }]);
  });
});

describe('R32 · los colores de un modelo', () => {
  it('otro color es otra prenda del mismo modelo, con su stock, su precio y sus fotos', async () => {
    const blanca = await cargar({ nombre: 'Blusa con lazo', slug: 'blusa-con-lazo' }), negra = await cargar({ nombre: 'Blusa con lazo', slug: 'blusa-con-lazo-negro', color: 'Negro', precio: 4_500_000, colorDe: blanca.id });
    const [b, n] = [await ver(blanca.id), await ver(negra.id)];
    expect([b.modelo === n.modelo, b.codigo === n.codigo]).toEqual([true, true]);
    expect(b.colores).toMatchObject([{ id: negra.id, color: 'Negro', precio: 4_500_000, libres: 1, estado: 'borrador' }]);
    expect(n.colores.map((c) => c.color)).toEqual(['Blanco']);
    expect((await panel.paraVender()).filter((p) => p.modelo === b.modelo).map((p) => p.color).sort()).toEqual(['Blanco', 'Negro']);
  });

  it('no hay dos del mismo color en un modelo: ni al cargarla, ni al cambiarle el color, ni al unirlas', async () => {
    const a = await cargar({ nombre: 'Top cruzado', slug: 'top-cruzado' });
    expect(await falla(cargar({ nombre: 'Top cruzado', color: '  blanco ', colorDe: a.id }))).toMatchObject({ motivo: 'color_repetido', detalle: 'blanco' });
    const b = await cargar({ nombre: 'Top cruzado', color: 'Verde', colorDe: a.id }), suelta = await cargar({ nombre: 'Top cruzado', color: 'Verde' });
    expect(await motivo(guardar(b.id, { color: 'BLANCO' }))).toBe('color_repetido');
    expect(await motivo(panel.unirColor(suelta.id, a.id))).toBe('color_repetido');
    expect(await motivo(guardar(b.id, { color: 'verde' }))).toBe('ok'); // El mismo, escrito distinto.
    await guardar(suelta.id, { color: 'Rosa' });
    await panel.unirColor(suelta.id, a.id); await panel.unirColor(suelta.id, a.id);
    expect((await ver(a.id)).colores.map((c) => c.color).sort()).toEqual(['Rosa', 'verde']);
    expect(await motivo(panel.unirColor(suelta.id, randomUUID()))).toBe('no_existe');
    expect(await motivo(cargar({ colorDe: randomUUID() }))).toBe('no_existe');
  });

  it('al unir dos modelos quedan todos sus colores juntos, y al separar una sale solo esa', async () => {
    const [a, c] = [await cargar({ nombre: 'Falda A' }), await cargar({ nombre: 'Falda C', color: 'Azul' })];
    const [b, d] = [await cargar({ nombre: 'Falda B', color: 'Negro', colorDe: a.id }), await cargar({ nombre: 'Falda D', color: 'Gris', colorDe: c.id })];
    await panel.unirColor(d.id, b.id);
    const de = async (id: string) => (await ver(id)).colores.map((x) => x.color).sort();
    expect(await de(a.id)).toEqual(['Azul', 'Gris', 'Negro']);
    await panel.separarColor(b.id);
    expect([await de(a.id), await de(b.id)]).toEqual([['Azul', 'Gris'], []]);
    // Unir no toca lo que otra persona tiene abierto en otro teléfono: se sigue pudiendo guardar.
    const abierto = formulario(await ver(a.id)); await panel.unirColor(b.id, a.id);
    expect(await motivo(panel.guardarPrenda({ ...abierto, precio: 3_900_000 }))).toBe('ok');
  });

  it('"Pieza única" cuenta todos los colores: con dos es "Única en este color", y sola vuelve a ser única', async () => {
    const roja = await cargar({ nombre: 'Vestido lencero', slug: 'vestido-lencero', color: 'Rojo' }, true), dice = async () => textoUnidades(await enLaTienda('vestido-lencero'));
    expect(await dice()).toBe('Pieza única');
    const negra = await cargar({ nombre: 'Vestido lencero', slug: 'vestido-lencero-negro', color: 'Negro', colorDe: roja.id }); // Sin publicar también cuenta: existe.
    expect([await dice(), (await enLaTienda('vestido-lencero')).unica]).toEqual(['Única en este color', false]);
    await panel.separarColor(negra.id);
    expect(await dice()).toBe('Pieza única');
  });

  it('la página de una prenda muestra los otros colores que se pueden comprar: ni los que no se publicaron ni los que se vendieron', async () => {
    const base = await cargar({ nombre: 'Pantalón palazzo', slug: 'palazzo', color: 'Beige' }, true);
    const [negro, , vendido] = [await cargar({ nombre: 'Pantalón palazzo', slug: 'palazzo-negro', color: 'Negro', colorDe: base.id }, true), await cargar({ nombre: 'Pantalón palazzo', slug: 'palazzo-azul', color: 'Azul', colorDe: base.id }), await cargar({ nombre: 'Pantalón palazzo', slug: 'palazzo-verde', color: 'Verde', colorDe: base.id }, true)];
    const talle = (await ver(vendido!.id)).talles[0]!.id;
    await panel.registrar({ intento: randomUUID(), canal: 'showroom', fecha: null, lineas: [{ talle, precio: 100 }], descuento: 0, entrega: 'llevada', envio: null, envioForma: '', direccion: null, notas: '', ficha: null, clienta: null, pagos: [{ monto: 100, medio: efectivo }], hasta: null });
    expect((await enLaTienda('palazzo')).colores.map((c) => c.slug)).toEqual([negro.slug]);
    expect(JSON.stringify(await enLaTienda('palazzo'))).not.toMatch(/modelo|viaje|costo/);
  });
});

describe('R33 · los viajes de compra', () => {
  it('un viaje nuevo se crea con la prenda, una sola vez aunque se guarde dos', async () => {
    const viajeNuevo = { nombre: 'Buenos Aires, octubre', fecha: '2026-10-05' }, id = randomUUID();
    await panel.guardarPrenda(nueva({ nueva: id, viajeNuevo })); await panel.guardarPrenda(nueva({ nueva: id, viajeNuevo }));
    const otra = await cargar({ viajeNuevo: { ...viajeNuevo, nombre: ' buenos aires, OCTUBRE ' }, talles: [{ id: null, nombre: 'M', medidas: '', libres: 3, libresVistas: 0 }] });
    expect((await panel.viajes()).filter((v) => v.fecha === '2026-10-05')).toMatchObject([{ nombre: 'Buenos Aires, octubre', prendas: 2, unidades: 4, libres: 4 }]);
    expect((await ver(otra.id)).viaje).toMatchObject(viajeNuevo);
    // El mismo nombre con otra fecha es otro viaje: se avisa en vez de sumarla al que no era.
    expect(await motivo(cargar({ viajeNuevo: { ...viajeNuevo, fecha: '2026-11-08' } }))).toBe('viaje_repetido');
    expect(await motivo(cargar({ viajeNuevo: { nombre: 'Mañana', fecha: '2026-12-21' } }))).toBe('fecha_invalida');
    expect(await motivo(cargar({ viaje: randomUUID() }))).toBe('no_esta_el_viaje');
  });

  it('sin decir nada del viaje queda el que tenía, y se le puede sacar', async () => {
    const { id } = await cargar({ viajeNuevo: { nombre: 'Para sacar', fecha: '2026-12-01' } });
    const { viaje: _, ...sinViaje } = formulario(await ver(id));
    await panel.guardarPrenda(sinViaje);
    expect((await ver(id)).viaje?.nombre).toBe('Para sacar');
    await guardar(id, { viaje: null });
    expect((await ver(id)).viaje).toBeNull();
  });

  it('se corrige y se borra desde su página, y uno con prendas no se borra', async () => {
    const { id } = await panel.guardarViaje({ id: null, version: null, nombre: 'Once', fecha: '2026-11-08' });
    const v = async () => (await panel.viajes()).find((x) => x.id === id)!;
    expect(await motivo(panel.guardarViaje({ id: null, version: null, nombre: 'ONCE', fecha: '2026-11-09' }))).toBe('viaje_repetido');
    const antes = (await v()).version;
    await m.hora(new Date('2026-12-20T15:01:00-03:00'));
    await panel.guardarViaje({ id, version: antes, nombre: 'Once, noviembre', fecha: '2026-11-09' });
    expect(await v()).toMatchObject({ nombre: 'Once, noviembre', fecha: '2026-11-09', prendas: 0 });
    expect(await motivo(panel.guardarViaje({ id, version: antes, nombre: 'De una pantalla vieja', fecha: '2026-11-08' }))).toBe('cambio_en_el_medio');
    const p = await cargar({ viaje: id });
    expect(await motivo(panel.borrarViaje(id))).toBe('viaje_con_prendas');
    await guardar(p.id, { viaje: null });
    await panel.borrarViaje(id);
    expect([await v(), await motivo(panel.borrarViaje(id))]).toEqual([undefined, 'no_existe']);
  });
});

describe('R34 · precios desde el costo', () => {
  it('se los pone juntos a las que no tienen, una sola vez, y avisa si una ya tenía', async () => {
    const [a, b, c] = [await cargar({ nombre: 'Sin precio 1', precio: null }), await cargar({ nombre: 'Sin precio 2', precio: null }), await cargar({ nombre: 'Con precio', precio: 100 })];
    const precios = async () => Promise.all([a, b, c].map(async (p) => (await ver(p.id)).precio));
    const intento = randomUUID(), abierta = formulario(await ver(a.id));
    expect(await motivo(panel.ponerPrecios({ intento, precios: [{ id: a.id, precio: 500 }, { id: c.id, precio: 500 }] }))).toBe('cambio_en_el_medio');
    expect(await precios()).toEqual([null, null, 100]); // O todas, o ninguna.
    await m.hora(new Date('2026-12-20T15:02:00-03:00'));
    const poner = () => panel.ponerPrecios({ intento, precios: [{ id: a.id, precio: 500 }, { id: b.id, precio: 700 }] });
    expect([await poner(), await poner()]).toEqual([2, 2]);
    expect(await precios()).toEqual([500, 700, 100]);
    // Quien tenía la ficha abierta sin precio no se lo borra al guardar.
    expect(await motivo(panel.guardarPrenda(abierta))).toBe('cambio_en_el_medio');
    for (const mal of [[], [{ id: a.id, precio: 0 }], [{ id: b.id, precio: 1 }, { id: b.id, precio: 2 }]]) expect(await motivo(panel.ponerPrecios({ intento: randomUUID(), precios: mal }))).toBe('datos_incompletos');
  });

  it('el costo llega a la lista solo para quien administra', async () => {
    const { id } = await cargar({ costo: 7_654_321 });
    const mail = `${randomUUID().slice(0, 8)}@prueba.test`, vende = await m.persona(mail);
    await panel.guardarPersona({ mail, nombre: 'Vende', rol: 'ventas' });
    const suya = panelDe(m.base, vende.id), en = async (p: Panel) => (await p.prendas()).find((x) => x.id === id)!.costo;
    expect([await en(panel), await en(suya)]).toEqual([7_654_321, null]);
    expect(JSON.stringify(await suya.viajes()) + JSON.stringify(await suya.prenda(id))).not.toContain('7654321');
    expect(await motivo(suya.guardarViaje({ id: null, version: null, nombre: 'Lo cargó ella', fecha: '2026-12-10' }))).toBe('ok');
  });
});
