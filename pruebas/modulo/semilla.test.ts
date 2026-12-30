// La tienda de prueba llena (R29): que coincida todo, que haya de todo para mirar y que no se le pueda escribir a nadie de verdad.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Panel } from '../../app/aplicacion/puertos-panel.ts';
import { disponibilidad, type Prenda } from '../../app/dominio/prenda.ts';
import { porModelo } from '../../app/dominio/venta.ts';
import { avisosDeVoz } from '../../app/dominio/voz.ts';
import type { Base, Conexion } from '../../app/infraestructura/base.server.ts';
import { cargarPrendas, type PonerFotos, type PrendaSembrada } from '../../semilla/prendas.ts';
import inventado from '../../semilla/inventado.json';
import datos from '../../semilla/prendas.json';
import { llenar } from '../../semilla/llenar.ts';
import { empezar } from '../../semilla/sembrar.ts';
import { noCoinciden } from './controles.ts';
import { baseNueva } from './preparar.ts';

/** Sin achicar fotos: alcanza con que la prenda tenga las suyas. */
const conFotos = (panel: () => Panel): PonerFotos => async (id, p) => {
  for (const [, plano] of p.fotos) await panel().sumarFoto(id, { clave: randomUUID().replaceAll('-', ''), formato: 'webp', ancho: 1080, alto: 1440, anchos: [320, 1080], alternativo: '', plano });
};
const prendas = datos.prendas as PrendaSembrada[];

describe('la tienda de prueba llena (R29)', () => {
  let [base, panel, conexion, cerrar] = [null as unknown as Base, null as unknown as Panel, null as unknown as Conexion, async () => {}];
  beforeAll(async () => {
    ({ conexion, cerrar } = await baseNueva());
    ({ base, panel } = await empezar(conexion));
    await llenar(base, conexion, panel, prendas, conFotos(() => panel));
  }, 60_000);
  afterAll(() => cerrar());

  it('el stock y la plata coinciden, como en cualquier tienda', async () => {
    expect(await noCoinciden(conexion)).toEqual({});
    const { medios } = await panel.caja();
    expect(medios.filter((m) => m.hay < 0), 'ningún medio queda en negativo').toEqual([]);
  });

  it('hay de todo para mirar: cada estado, cada canal, cada forma de pagar y cada situación', async () => {
    const [h, ventas] = [await panel.hoy(), await panel.ventas({})];
    const distintos = async (que: string, de: string) => (await conexion.consultar<{ x: string }>(`select distinct ${que} as x from ${de} order by 1`)).map((f) => f.x);
    expect(await distintos('estado', 'tienda.pedidos')).toEqual(['cancelado', 'entregado', 'enviado', 'listo', 'pagado', 'reservado', 'vencido']);
    expect(await distintos('canal', 'tienda.pedidos')).toEqual(['instagram', 'otro', 'showroom', 'web', 'whatsapp']);
    expect(await distintos('tipo', 'tienda.pagos')).toEqual(['aplicado', 'otro', 'reintegro', 'saldo', 'sena', 'total', 'usado']);
    expect(await distintos('tipo', 'tienda.caja')).toEqual(['ajuste', 'aporte', 'retiro']);
    expect(ventas.length).toBeGreaterThan(50);
    // Hoy tiene algo en cada bloque.
    expect(h).toMatchObject({ pagado: 1, reservado: 4, enCamino: 3, borradores: 5, publicadas: 30, arrepentimientos: 1 });
    for (const [que, n] of [['ventas', h.ventas.length], ['por cobrar', h.porCobrar.length], ['a favor', h.aFavor.length], ['cambios', h.cambios.length], ['citas de hoy', h.citas.length], ['citas que vienen', h.citasPorVenir]] as const) expect(n, que).toBeGreaterThan(1);
    // Una prenda que se puede comprar, una apartada y una vendida; con un talle y con varios.
    const catalogo = await base.llamar<Prenda[]>('catalogo');
    expect(new Set(catalogo.map(disponibilidad))).toEqual(new Set(['disponible', 'reservada']));
    expect([catalogo.some((p) => p.talles.length === 1), catalogo.some((p) => p.talles.length > 1), catalogo.every((p) => p.precio && p.talles.every((t) => t.nombre))]).toEqual([true, true, true]);
    expect((await panel.prendas()).filter((p) => p.estado === 'publicada').length).toBeGreaterThan(catalogo.length); // Las vendidas ya no se muestran.
    expect((await panel.inversion()).map((c) => [c.viaje?.nombre, c.recuperado > c.invertido])).toEqual([['Compra de verano', false], ['Segunda compra', true], ['Primera compra', true]]);
    // Un modelo en tres colores a la venta, uno en dos sin precio todavía, y la caja cerrada con y sin diferencia.
    const modelos = porModelo(await panel.prendas()).filter((l) => l.length > 1);
    expect(modelos.map((l) => [l.map((p) => p.color).sort(), l.every((p) => p.precio)])).toEqual([[['Beige', 'Blanco', 'Negro'], true], [['Bordó', 'Marfil'], false]]);
    expect((await panel.caja()).cierres.map((c) => [c.contado - c.esperado, c.retirado > 0])).toEqual([[0, false], [-1_500_00, true]]);
  });

  it('las cuentas tienen todos los casos: debe de una y de dos compras, tiene a favor, las dos cosas, pagó todo junto y usó lo que tenía', async () => {
    const { deben, aFavor, sinClienta } = await panel.cuentas();
    const nombres = (l: { nombre: string }[]) => l.map((c) => c.nombre.split(' ')[0]);
    expect(deben.map((c) => c.compras)).toContain(2);
    expect([nombres(deben).filter((n) => nombres(aFavor).includes(n)), aFavor.length, sinClienta]).toEqual([['Valentina'], 4, []]);
    const de = async (nombre: string) => (await panel.cuenta((await panel.clientas()).find((c) => c.nombre.startsWith(nombre))!.id))!;
    const camila = (await de('Camila')).movimientos.find((x) => x.tipo === 'pago' && x.ventas.length === 2)!;
    expect(camila.ventas.reduce((n, v) => n + v.monto!, 0)).toBe(camila.importe);
    expect((await de('Laura')).movimientos.some((x) => x.tipo === 'uso')).toBe(true);
    // Milagros empezó a crear su cuenta en la web y no la confirmó: no figura.
    expect((await panel.cuentasWeb()).map((c) => c.nombre.split(' ')[0]).sort()).toEqual(['Agustina', 'Belén', 'Carla', 'Carolina', 'Florencia', 'Julieta', 'Nadia', 'Valentina']);
    // Ninguna compró con su cuenta antes de crearla.
    expect(await conexion.consultar('select o.numero, o.nombre from tienda.pedidos o join cuentas.personas u on u.id = o.clienta_id where o.creado_en < u.confirmada_en')).toEqual([]);
  });

  it('no se le puede escribir a nadie de verdad', async () => {
    const [tel, mail, ig] = ['telefono', 'mail', 'instagram'].map((que) => (que === 'instagram' ? 'select instagram as x from tienda.fichas' : ['fichas', 'pedidos', ...(que === 'telefono' ? ['clientas', 'citas'] : [])].map((t) => `select ${que} as x from tienda.${t}`).join(' union ')));
    const todos = async (sql: string) => (await conexion.consultar<{ x: string | null }>(sql)).map((f) => f.x).filter((x): x is string => !!x);
    const [telefonos, mails, usuarios, cuentas] = [await todos(tel!), await todos(mail!), await todos(ig!), await todos('select mail as x from cuentas.personas')];
    expect([telefonos.length > 20, mails.length > 3, usuarios.length > 10], JSON.stringify([telefonos.length, mails.length, usuarios.length])).toEqual([true, true, true]);
    expect(telefonos.filter((x) => !/^381000\d{4}$/.test(x)), 'ningún número de Tucumán empieza con cero').toEqual([]);
    expect([...mails, ...cuentas].filter((x) => !x.endsWith('.test')), '.test no existe en internet').toEqual([]);
    expect(usuarios.filter((x) => !x.includes('-')), 'Instagram no deja usar guiones').toEqual([]);
  });

  it('los textos hablan como FRODA', async () => {
    const textos = [...inventado.prendas, ...inventado.deAntes].flatMap((p) => [p.nombre, 'descripcion' in p ? p.descripcion : '']);
    expect(textos.filter((t) => t && avisosDeVoz(t).length > 0)).toEqual([]);
    const notas = await conexion.consultar<{ x: string }>("select notas as x from tienda.pedidos where notas <> '' union select notas from tienda.fichas where notas <> '' union select notas from tienda.citas where notas <> ''");
    expect(notas.filter(({ x }) => /[!¡]|\p{Extended_Pictographic}/u.test(x))).toEqual([]);
  });
});

describe('la de siempre', () => {
  it('sigue sin precios ni talles', async () => {
    const { conexion, cerrar } = await baseNueva();
    const { panel } = await empezar(conexion);
    await cargarPrendas(panel, conexion, prendas, conFotos(() => panel));
    const todas = await panel.prendas();
    expect(todas).toHaveLength(prendas.length);
    expect(todas.filter((p) => p.precio !== null || p.talles.some((t) => t.nombre !== null))).toEqual([]);
    expect((await panel.ventas({})).length + (await panel.clientas()).length).toBe(0);
    await cerrar();
  });
});
