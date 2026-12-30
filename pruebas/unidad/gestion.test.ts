// Las cuentas, las lecturas y las búsquedas del panel. Los números y los nombres son inventados para probar.
import { describe, expect, it } from 'vitest';
import { leerClienta } from '../../app/aplicacion/leer-clienta.ts';
import { leerGasto, leerMovimiento } from '../../app/aplicacion/leer-plata.ts';
import { cambioEscrito, cuentaEscrita, leerCambio, leerCorreccion, leerDescuento, leerVenta, telefonoValido, usuarioDe, ventaEscrita, ventaVacia, type CorreccionEscrita, type VentaEscrita } from '../../app/aplicacion/leer-venta.ts';
import { escribirPrecio, leerPrecio, montoCorto, mostrarPlata } from '../../app/dominio/dinero.ts';
import { planilla, PLANILLAS } from '../../app/dominio/exportar.ts';
import { escala, porciento, recuperoDe, type Compra } from '../../app/dominio/finanzas.ts';
import { cualDia, dia, diasEntre, hasta, hoy, mes, sumarDias, sumarMeses } from '../../app/dominio/plazo.ts';
import { buscarPrendas, cuentaDe, cuentaDeCambio, plazoDeCambio } from '../../app/dominio/venta.ts';
import { buscarClientas } from '../../app/presentacion/componentes/elegir-clienta.tsx';

const HOY = '2026-12-24';
const claves = (r: object) => ('errores' in r ? Object.keys(r.errores as object) : []);

describe('R17 · la venta que se está cargando', () => {
  const venta = (c: Partial<VentaEscrita> = {}): VentaEscrita => ({ ...ventaVacia('i'), lineas: [{ talle: 'a', precio: '45.000' }, { talle: 'b', precio: '30.000' }], pagos: [{ medio: 'efectivo', monto: null }], ...c });
  const leida = (c: Partial<VentaEscrita> = {}) => { const r = leerVenta(venta(c), HOY); if ('errores' in r) throw new Error(JSON.stringify(r.errores)); return r.venta; };

  it('tocar el medio de pago alcanza: cobra todo, hoy y en el showroom', () => {
    expect(leida()).toMatchObject({ canal: 'showroom', entrega: 'llevada', fecha: null, descuento: 0, envio: 0, clienta: null, ficha: null, hasta: null, pagos: [{ medio: 'efectivo', monto: 7_500_000 }] });
  });

  it('el pago sin monto sigue al total: con descuento, con envío y con dos medios', () => {
    expect(cuentaEscrita(venta({ descuento: '10%' }))).toMatchObject({ descuento: 750_000, total: 6_750_000, pagos: [6_750_000], saldo: 0 });
    expect(cuentaEscrita(venta({ salida: 'envio', envio: '6.500' }))).toMatchObject({ total: 8_150_000, pagos: [8_150_000], saldo: 0 });
    expect(cuentaEscrita(venta({ envio: '6.500' }))).toMatchObject({ envio: 0, total: 7_500_000 }); // Si se la lleva, no hay envío aunque haya quedado escrito.
    expect(cuentaEscrita(venta({ pagos: [{ medio: 'efectivo', monto: '50.000' }, { medio: 'transferencia', monto: null }] }))).toMatchObject({ pagos: [5_000_000, 2_500_000], saldo: 0 });
    expect(cuentaEscrita(venta({ pagos: [] }))).toMatchObject({ cobrado: 0, saldo: 7_500_000 });
  });

  it('un descuento se escribe como monto o como porcentaje', () => {
    for (const [t, da] of [['', 0], ['5.000', 500_000], ['10%', 750_000], [' 7,5 % ', 562_500], ['100%', 7_500_000], ['101%', undefined], ['mitad', undefined]] as const) expect([t, leerDescuento(t, 7_500_000)]).toEqual([t, da]);
  });

  it('marca lo que no cierra, campo por campo', () => {
    const casos: [Partial<VentaEscrita>, string[]][] = [
      [{ lineas: [] }, ['lineas', 'monto-0']], [{ lineas: [{ talle: 'a', precio: '' }, { talle: 'b', precio: 'x' }] }, ['precio-0', 'precio-1', 'monto-0']],
      [{ descuento: 'mucho' }, ['descuento']], [{ descuento: '80.000' }, ['descuento', 'monto-0']], [{ salida: 'envio', envio: 'gratis' }, ['envio']],
      [{ pagos: [{ medio: 'efectivo', monto: '80.000' }] }, ['monto-0']], [{ pagos: [{ medio: 'efectivo', monto: 'x' }] }, ['monto-0']],
      [{ fecha: sumarDias(HOY, 1) }, ['fecha']], [{ fecha: 'ayer' }, ['fecha']], [{ hasta: sumarDias(HOY, -1) }, ['hasta']],
      [{ telefono: '3865687508' }, ['nombre']], [{ nombre: 'Ana', telefono: '123' }, ['telefono']],
      // Lo que queda debiendo siempre tiene nombre (R27).
      [{ pagos: [] }, ['nombre']], [{ pagos: [{ medio: 'efectivo', monto: '10.000' }] }, ['nombre']], [{ pagos: [], nombre: 'Ana' }, []], [{ pagos: [], ficha: 'f1' }, []],
    ];
    for (const [c, esperado] of casos) expect([c, claves(leerVenta(venta(c), HOY)).sort()]).toEqual([c, [...esperado].sort()]);
  });

  it('una reserva sin plata lleva el día hasta el que se guarda; con seña no vence', () => {
    const dia = sumarDias(HOY, 2);
    const reserva = (c: Partial<VentaEscrita>) => leida({ salida: 'retira', pagos: [], hasta: dia, nombre: 'Ana', ...c }).hasta;
    expect(reserva({})).toBe(dia);
    expect(reserva({ pagos: [{ medio: 'efectivo', monto: '10.000' }] })).toBeNull();
    expect(reserva({ ficha: 'f1', aFavor: 1_000_000 })).toBeNull(); // Lo que tenía a favor cuenta como seña.
    expect(reserva({ salida: 'llevada' })).toBeNull();
  });

  it('la clienta elegida va por su ficha; escrita, con su usuario limpio; sin nombre, no va', () => {
    expect(leida({ ficha: 'f1', nombre: 'Otra' })).toMatchObject({ ficha: 'f1', clienta: null });
    expect(leida({ nombre: ' Ana ', telefono: '3865 68-7508', instagram: 'https://www.instagram.com/ana.prueba/?hl=es' }).clienta).toEqual({ nombre: 'Ana', telefono: '3865 68-7508', instagram: 'ana.prueba', aceptaDatos: false });
    expect([usuarioDe('@froda'), usuarioDe('instagram.com/froda'), usuarioDe(' froda ')]).toEqual(['froda', 'froda', 'froda']);
    expect([telefonoValido(''), telefonoValido('3865687508'), telefonoValido('+54 9 3865 687508'), telefonoValido('12')]).toEqual([true, true, true, false]);
  });

  it('lo que llega roto o de más no rompe nada', () => {
    for (const x of [null, 3, 'x', [], {}, { lineas: 'x', pagos: 3, direccion: null, canal: 'web', salida: 'volando' }]) expect(ventaEscrita(x)).toMatchObject({ lineas: [], pagos: [], canal: 'showroom', salida: 'llevada' });
    const larga = ventaEscrita({ lineas: Array(80).fill({ talle: 'a', precio: '1' }), notas: 'x'.repeat(5000) });
    expect([larga.lineas.length, larga.notas.length]).toEqual([50, 1000]);
  });
});

describe('R19 · cambios', () => {
  it('si lo que queda vale menos, el descuento baja igual: se devuelve lo que pagó por esa prenda', () => {
    const v = { subtotal: 100_000, descuento: 10_000, envio: 0, cobrado: 90_000 };
    expect(cuentaDeCambio(v, [40_000], [])).toEqual({ subtotal: 60_000, descuento: 6_000, total: 54_000, saldo: -36_000 });
    expect(cuentaDeCambio(v, [40_000], [40_000])).toMatchObject({ descuento: 10_000, saldo: 0 });
    expect(cuentaDeCambio(v, [40_000], [70_000])).toMatchObject({ descuento: 10_000, saldo: 30_000 }); // Lo que se suma va a su precio.
    expect(cuentaDe([60_000, 40_000], 10_000, 5_000, 0)).toEqual({ subtotal: 100_000, descuento: 10_000, total: 95_000, saldo: 95_000 });
  });

  it('la diferencia se cobra o se devuelve según para qué lado da, y nunca de más', () => {
    const c = (x: object) => cambioEscrito({ intento: 'i', devueltas: [{ linea: 'l', como: 'falla' }], nuevas: [{ talle: 't', precio: '10.000' }], sale: 'llevada', saldo: 0, medio: '', monto: null, ...x });
    const plata = (x: object) => { const r = leerCambio(c(x), 'v'); return 'errores' in r ? Object.keys(r.errores) : [r.cambio.cobro, r.cambio.reintegro]; };
    expect(plata({ saldo: 500, medio: 'm' })).toEqual([{ monto: 500, medio: 'm' }, null]);
    expect(plata({ saldo: -500, medio: 'm' })).toEqual([null, { monto: 500, medio: 'm' }]);
    expect(plata({ saldo: -500, medio: 'm', monto: '3' })).toEqual([null, { monto: 300, medio: 'm' }]);
    expect(plata({ saldo: -500 })).toEqual([null, null]); // Le queda a favor.
    expect(plata({ saldo: 500, medio: 'm', monto: '6' })).toEqual(['monto']); expect(plata({ saldo: 500, medio: 'm', monto: 'x' })).toEqual(['monto']);
    expect(plata({ devueltas: [], nuevas: [] })).toEqual(['lineas']); expect(plata({ nuevas: [{ talle: 't', precio: '' }] })).toEqual(['precio-0']);
    expect(cambioEscrito({ saldo: '500' }).saldo).toBe(0);
  });

  it('el plazo para cambiar cuenta días corridos', () => {
    expect([10, 1, 0, -1].map((n) => plazoDeCambio(sumarDias(HOY, n), HOY))).toEqual(['Quedan 10 días', 'Queda un día', 'Vence hoy', null]);
    expect(plazoDeCambio(null, HOY)).toBeNull();
  });
});

describe('R16 · corregir una venta', () => {
  const c = (x: Partial<CorreccionEscrita> = {}): CorreccionEscrita => ({ version: 'v', canal: 'whatsapp', fecha: HOY, descuento: '', envio: '', envioForma: '', notas: '', entregadaEl: '', ficha: '', nombre: '', telefono: '', instagram: '', aceptaDatos: false, ...x });
  const v = { id: 'x', canal: 'showroom' as const, fecha: '2026-12-20', entrega: 'coordinar' as const, estado: 'entregado' as const, subtotal: 100_000, cobrado: 100_000 };
  it('cambia lo escrito y deja quieto lo que no se tocó', () => {
    expect(leerCorreccion(c({ ficha: 'f1', descuento: '10%', envio: '50', entregadaEl: '2026-12-22' }), v, HOY)).toMatchObject({ venta: { canal: 'whatsapp', fecha: HOY, descuento: 10_000, envio: 5_000, entregadaEl: '2026-12-22' } });
    expect(leerCorreccion(c({ fecha: v.fecha, canal: 'inventado' }), v, HOY)).toMatchObject({ venta: { canal: 'showroom', fecha: null, envio: null } });
    expect(leerCorreccion(c({ envio: '50' }), { ...v, entrega: 'retiro' }, HOY)).toMatchObject({ venta: { envio: 0 } });
    // Si con la corrección queda plata pendiente, hay que decir de quién es. En una compra de la web ya se sabe.
    expect([claves(leerCorreccion(c({ descuento: '10%' }), v, HOY)), claves(leerCorreccion(c({ descuento: '10%', nombre: 'Ana' }), v, HOY)), claves(leerCorreccion(c({ descuento: '10%' }), { ...v, canal: 'web' }, HOY)), claves(leerCorreccion(c(), v, HOY))]).toEqual([['nombre'], [], [], []]);
    expect(claves(leerCorreccion(c({ descuento: '2.000', envio: 'x', fecha: '2027-01-01', entregadaEl: '2027-01-01', nombre: 'Ana', telefono: '1' }), v, HOY)).sort()).toEqual(['descuento', 'entregadaEl', 'envio', 'fecha', 'telefono']);
  });
});

describe('R17 · buscar', () => {
  const p = (codigo: string, nombre: string, color: string, tipo: string, ...talles: (string | null)[]) => ({ codigo, nombre, color, tipo, talles: talles.map((n) => ({ nombre: n })) });
  const prendas = [p('FR-012', 'Pantalón ancho', 'Negro', 'Pantalones', 'S', 'M'), p('FR-120', 'Vestido de satén', 'Negro', 'Vestidos', 'M'), p('REM-003', 'Musculosa', 'Blanco', 'Remeras', null), p('FR-040', 'Bermuda ancha', 'Azul marino', 'Shorts', '38')];
  const codigos = (t: string) => buscarPrendas(prendas, t).map((x) => x.codigo);
  it('una prenda, por cualquier dato, sin acentos y en cualquier orden', () => {
    expect(codigos('')).toHaveLength(4);
    for (const [t, dan] of [['pantalon', ['FR-012']], ['negro m', ['FR-012', 'FR-120']], ['m negro vest', ['FR-120']], ['12', ['FR-012']], ['3', ['REM-003']], ['fr-12', ['FR-012']], ['fr 12', ['FR-012']], ['FR-0012', ['FR-012']], ['rem-3', ['REM-003']], ['rem', ['REM-003']], ['12 negro', ['FR-012']], ['38', ['FR-040']], ['satén', ['FR-120']], ['marino anch', ['FR-040']], ['verde', []]] as const) expect([t, codigos(t)]).toEqual([t, dan]);
  });
  it('una clienta, por cualquiera de sus nombres, el teléfono o el Instagram', () => {
    const l = [{ id: '1', nombre: 'María de los Ángeles', telefono: '3865687508', instagram: 'mariangeles' }, { id: '2', nombre: 'Ana Pérez', telefono: '+54 9 381 555-0101', instagram: '', mail: 'perlita@prueba.test' }];
    const ids = (t: string) => buscarClientas(l, t).map((c) => c.id);
    for (const [t, dan] of [['a', []], ['an', ['1', '2']], ['ange', ['1']], ['perez', ['2']], ['@maria', ['1']], ['5550101', ['2']], ['381 555', ['2']], ['101', []], ['gel', []], ['perli', ['2']]] as const) expect([t, ids(t)]).toEqual([t, dan]);
  });
});

describe('R20 · la ficha de una clienta', () => {
  const t = (c: Record<string, string>) => (k: string) => c[k] ?? '';
  it('guarda lo escrito y marca lo que está mal', () => {
    expect(leerClienta(t({ nombre: ' Ana   Pérez ', mail: 'Ana@Prueba.TEST', instagram: '@ana', aceptaDatos: 'si', nueva: 'n1' }), null)).toMatchObject({ clienta: { id: null, nueva: 'n1', version: null, nombre: 'Ana Pérez', mail: 'ana@prueba.test', instagram: 'ana', aceptaDatos: true } });
    expect(leerClienta(t({ nombre: 'Ana', version: 'v1', nueva: 'n1' }), 'c1')).toMatchObject({ clienta: { id: 'c1', nueva: null, version: 'v1', aceptaDatos: false } });
    expect(claves(leerClienta(t({ telefono: '12', mail: 'ana@' }), null)).sort()).toEqual(['mail', 'nombre', 'telefono']);
  });
});

describe('R21 y R22 · gastos, caja y cuentas', () => {
  const t = (c: Record<string, string>) => (k: string) => c[k] ?? '';
  it('un gasto pide qué fue, cuánto y con qué', () => {
    expect(leerGasto(t({ intento: 'i', detalle: ' Bolsas ', monto: '12.500', medio: 'm', categoria: 'Packaging', fecha: HOY }), HOY)).toEqual({ valor: { intento: 'i', id: null, version: null, detalle: 'Bolsas', monto: 1_250_000, medio: 'm', categoria: 'Packaging', fecha: null } });
    expect(claves(leerGasto(t({}), HOY)).sort()).toEqual(['detalle', 'medio', 'monto']);
    expect(claves(leerGasto(t({ detalle: 'x', medio: 'm', monto: '0', fecha: '2026-12-25' }), HOY)).sort()).toEqual(['fecha', 'monto']);
  });
  it('un ajuste manda lo que se contó, que puede ser cero; un retiro no', () => {
    expect(leerMovimiento(t({ intento: 'i', tipo: 'ajuste', medio: 'm', monto: '0', habia: '1500000', fecha: '2026-12-01' }), HOY)).toEqual({ valor: { intento: 'i', tipo: 'ajuste', medio: 'm', nota: '', fecha: null, hay: 0, habia: 1_500_000 } });
    expect(claves(leerMovimiento(t({ tipo: 'retiro', medio: 'm', monto: '0' }), HOY))).toEqual(['monto']);
    expect(claves(leerMovimiento(t({ tipo: 'robo', medio: 'm', monto: '10' }), HOY))).toEqual(['tipo']);
  });
  it('los montos se leen y se escriben igual', () => {
    for (const n of [0, 5, 99, 100, 123_456, 4_500_000, 99_999_999_999]) expect(leerPrecio(escribirPrecio(n))).toBe(n);
    expect([mostrarPlata(-120_000), mostrarPlata(120_000), mostrarPlata(0)]).toEqual(['−\u00A0$\u00A01.200', '$\u00A01.200', '$\u00A00']);
    expect([0, 50_000, 25_000_000, 125_000_000].map(montoCorto)).toEqual(['$\u00A00', '$\u00A0500', '$\u00A0250\u00A0mil', '$\u00A01,3\u00A0M']);
  });
  it('el gráfico llega a un número redondo por encima del máximo, con tres marcas como mucho', () => {
    for (const n of [1, 7, 12, 99, 100, 101, 3_333, 70_500_000, 123_456_789]) {
      const { tope, marcas } = escala(n);
      expect(tope).toBeGreaterThanOrEqual(n); expect(tope).toBeLessThan(n * 2.6); expect(marcas.length).toBeLessThanOrEqual(4); expect(marcas[0]).toBe(0); expect(marcas.at(-1)).toBe(tope);
    }
    expect(escala(0)).toEqual({ tope: 1, marcas: [0] });
  });
  it('cuánto falta recuperar, sin dividir por cero', () => {
    const nada: Compra = { viaje: null, prendas: 0, unidades: 0, libres: 0, reservadas: 0, vendidas: 0, invertido: 0, sinCosto: 0, aPrecio: 0, conPrecio: 0, stockACosto: 0, stockAPrecio: 0, libresConPrecio: 0, recuperado: 0, reservado: 0 };
    expect(recuperoDe(nada)).toEqual({ faltan: 0, faltanConReservas: 0, porcentaje: 0, puntoRecupero: 0, prendasParaRecuperar: 0, alcanza: true });
    expect(recuperoDe({ ...nada, invertido: 1000, recuperado: 250, reservado: 150, aPrecio: 3000, conPrecio: 6, stockAPrecio: 1500, libresConPrecio: 3 })).toEqual({ faltan: 750, faltanConReservas: 600, porcentaje: 25, puntoRecupero: 2, prendasParaRecuperar: 2, alcanza: true });
    expect(recuperoDe({ ...nada, invertido: 1000 })).toMatchObject({ puntoRecupero: null, prendasParaRecuperar: null, alcanza: false }); // Sin precios no se puede calcular.
    expect(porciento(1, 0)).toBe(0);
  });
});

describe('R21 · planillas', () => {
  it('se abre bien en Excel en español, y un texto que parece una cuenta queda como texto', () => {
    const [titulos, fila] = planilla('gastos', [['2026-12-24', 'Envíos', '=1+1;"x"', 125_050, 'Efectivo']]).split('\r\n');
    expect(titulos).toBe('\uFEFFFecha;Categoría;Detalle;Monto;Medio');
    expect(fila).toBe(`2026-12-24;Envíos;"'=1+1;""x""";1250,50;Efectivo`);
    expect(planilla('ventas', [[1001, HOY, 'web', 'entregado', '', '+543815550101', 100, 0, null, 100, 100, 0, '', null, '-']]).split('\r\n')[1]).toBe(`1001;2026-12-24;Web;Entregada;;'+543815550101;1,00;0,00;;1,00;1,00;0,00;;;'-`);
    // Tampoco si empieza con un salto de renglón, o con los signos anchos que Excel toma como los comunes.
    for (const x of ['=1', '+1', '-1', '@SUM(1)', '\n=1', '\r=1', '\t=1', '＝1', '＋1', '－1', '＠1']) expect(planilla('gastos', [['2026-12-24', '', x, 1, '']])).toContain(`'${x}`);
    for (const { columnas } of Object.values(PLANILLAS)) expect(new Set(columnas.map(([x]) => x)).size).toBe(columnas.length);
  });
});

describe('los días', () => {
  it('el día es el de Argentina, también a la noche', () => {
    expect(hoy(Date.parse('2026-12-25T01:30:00Z'))).toBe(HOY); expect(hoy(Date.parse('2026-12-25T03:00:00Z'))).toBe('2026-12-25');
    expect([sumarDias('2026-12-31', 1), sumarDias('2028-02-28', 1), diasEntre('2026-12-24', '2027-01-03')]).toEqual(['2027-01-01', '2028-02-29', 10]);
    expect([sumarMeses('2026-12', 1), sumarMeses('2026-01', -1), sumarMeses('2026-12', -12), mes('2026-12')]).toEqual(['2027-01', '2025-12', '2025-12', 'diciembre de 2026']);
  });
  it('se nombra como lo diría una persona, y con el año si es otro', () => {
    expect([0, -1, -5, -400].map((n) => cualDia(sumarDias(HOY, n), HOY))).toEqual(['Hoy', 'Ayer', 'Sábado 19 de diciembre', 'Miércoles 19 de noviembre de 2025']);
    expect([dia('2026-12-24'), dia('2026-12-24', '2027-01-02')]).toEqual(['24 de diciembre', '24 de diciembre de 2026']);
    const ahora = Date.parse('2026-12-24T12:00:00-03:00');
    expect(['2026-12-25', '2026-12-26', '2026-12-27'].map((d) => hasta(`${d}T00:00:00-03:00`, ahora))).toEqual(['hoy', 'mañana', 'el sábado 26']);
  });
});
