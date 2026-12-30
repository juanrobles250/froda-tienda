// Dos personas del equipo con la misma pantalla abierta: la segunda se entera de lo que hizo la primera, y nada se pisa ni se cuenta dos veces.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { hoy } from '../../app/dominio/plazo.ts';
import { noCoinciden } from './controles.ts';
import { CUALQUIERA, equipoDe, falla, PRECIO } from './equipo.ts';
import { motivo, mundoLocal } from './preparar.ts';

const m = await mundoLocal();
const { panel, efectivo, transferencia, venta, vista, cambio, cobrar, enLaWeb, idWeb, libres, formulario, otraPersona, hayEn } = await equipoDe(m);
const otra = await otraPersona('Otra persona');
afterEach(async () => { await m.hora(null); expect(await noCoinciden(m.conexion)).toEqual({}); });
afterAll(() => m.cerrar());
const MES = hoy(Date.now()).slice(0, 7);

describe('R18 · la misma plata, anotada por las dos', () => {
  it('una seña que las dos vieron llegar por WhatsApp entra una vez', async () => {
    const { id } = await panel.registrar(venta((await m.prenda()).talles, { canal: 'whatsapp', entrega: 'retira', pagos: [] }));
    const antes = await hayEn(transferencia);
    const sena = () => ({ intento: randomUUID(), id, cobrado: 0, monto: 1_000_000, medio: transferencia, fecha: null });
    await panel.cobrar(sena());
    expect(await motivo(otra.cobrar(sena()))).toBe('cambio_en_el_medio');
    expect([(await vista(id)).cobrado, await hayEn(transferencia) - antes]).toEqual([1_000_000, 1_000_000]);
    // Si de verdad pagó otra parte, con la pantalla al día se anota.
    expect(await otra.cobrar({ ...sena(), cobrado: 1_000_000 })).toEqual({ saldo: PRECIO - 2_000_000 });
  });

  it('una devolución de plata, lo mismo', async () => {
    const [cara, barata] = [await m.prenda(), await m.prenda({ precio: 2_000_000 })];
    const { id } = await panel.registrar(venta(cara.talles, { clienta: CUALQUIERA }));
    await panel.cambiarPrendas(await cambio(id, { devueltas: [{ linea: (await vista(id)).lineas[0]!.id, como: 'vuelve' }], nuevas: [{ talle: barata.talles[0]!, precio: 2_000_000 }] }));
    const parte = () => ({ intento: randomUUID(), id, cobrado: PRECIO, monto: 1_000_000, medio: efectivo, fecha: null, reintegro: true });
    await panel.cobrar(parte());
    expect(await motivo(otra.cobrar(parte()))).toBe('cambio_en_el_medio');
    expect((await vista(id)).saldo).toBe(-1_500_000);
  });

  it('un gasto corregido por una no vuelve al monto viejo cuando la otra le cambia la categoría, ni se borra sin avisar', async () => {
    const gasto = { fecha: null, categoria: 'Envíos', detalle: 'Correo', monto: 100_000, medio: efectivo };
    const { id } = await panel.guardarGasto({ ...gasto, intento: randomUUID(), id: null, version: null });
    const suyo = async () => (await panel.finanzas(MES)).movimientos.find((x) => x.id === id)!;
    const { version } = await suyo();
    await panel.guardarGasto({ ...gasto, intento: randomUUID(), id, version: version!, monto: 1_000_000 });
    expect(await motivo(otra.guardarGasto({ ...gasto, intento: randomUUID(), id, version: version!, categoria: 'Packaging' }))).toBe('cambio_en_el_medio');
    expect(await motivo(otra.borrarGasto(id, version!))).toBe('cambio_en_el_medio');
    expect(await suyo()).toMatchObject({ monto: -1_000_000, categoria: 'Envíos' });
  });

  it('contar la caja mientras la otra vende: no se anota una diferencia que no existe, y dice cuánto tendría que haber', async () => {
    const habia = await hayEn(efectivo);
    const contar = (hay: number, vista: number) => panel.moverCaja({ intento: randomUUID(), tipo: 'ajuste', hay, habia: vista, medio: efectivo, nota: 'Conteo', fecha: null });
    await otra.registrar(venta((await m.prenda()).talles));
    expect(await falla(contar(habia, habia))).toMatchObject({ motivo: 'caja_cambio', detalle: habia + PRECIO });
    expect(await hayEn(efectivo)).toBe(habia + PRECIO);
    expect(await contar(habia + PRECIO - 5000, habia + PRECIO)).toEqual({ monto: -5000 });
  });
});

describe('R23 · los ajustes, desde dos pantallas', () => {
  it('guardar el horario de retiro no vuelve atrás la cuenta para transferir ni borra la zona nueva', async () => {
    const { modoPrueba: _, abierta: __, ...vistos } = await panel.ajustes();
    await otra.guardarAjustes({ ...vistos, transferenciaDatos: 'Alias NUEVO', zonas: [...vistos.zonas, { id: null, nombre: 'Zona nueva', precio: 300_000, plazo: '', activa: true }] });
    expect(await motivo(panel.guardarAjustes({ ...vistos, retiroHorario: 'De 17 a 20' }))).toBe('cambio_en_el_medio');
    const ahora = await panel.ajustes();
    expect([ahora.transferenciaDatos, ahora.zonas.some((z) => z.nombre === 'Zona nueva'), ahora.retiroHorario]).toEqual(['Alias NUEVO', true, vistos.retiroHorario]);
  });

  it('cambiar un nombre no apaga el medio de pago que la otra acaba de sumar', async () => {
    const abierta = await panel.medios();
    const lista = abierta.map(({ id, nombre, activo }) => ({ id, nombre, activo }));
    await otra.guardarMedios([...lista, { id: null, nombre: 'Mercado Pago', activo: true }], abierta);
    expect(await motivo(panel.guardarMedios(lista.map((x) => (x.id === efectivo ? { ...x, nombre: 'Efectivo en pesos' } : x)), abierta))).toBe('cambio_en_el_medio');
    expect((await panel.medios()).filter((x) => x.activo).map((x) => x.nombre)).toEqual(['Efectivo', 'Transferencia', 'Mercado Pago']);
  });
});

describe('R16 · editar una prenda mientras se vende', () => {
  const subirFoto = (id: string) => panel.sumarFoto(id, { clave: randomUUID().replaceAll('-', ''), formato: 'webp', ancho: 1080, alto: 1350, anchos: [320, 1080], alternativo: '', plano: null });

  it('se compra por la web mientras sube una foto: al guardar la descripción sigue habiendo una sola unidad, y vendida', async () => {
    const p = await m.prenda();
    const abierta = formulario((await panel.prenda(p.id))!, { descripcion: 'Entallado.' });
    await enLaWeb(p.talles);
    await subirFoto(p.id);
    await panel.guardarPrenda(abierta); // Sumar una foto no es un cambio de lo escrito: se puede guardar.
    expect([(await panel.prenda(p.id))!.talles[0], (await panel.prenda(p.id))!.descripcion]).toMatchObject([{ unidades: 1, reservadas: 1 }, 'Entallado.']);
    expect(await motivo(enLaWeb(p.talles))).toBe('agotada');
  });

  it('se abre reservada, la reserva vence y se guarda: la unidad no se pierde', async () => {
    const p = await m.prenda();
    await enLaWeb(p.talles);
    const abierta = formulario((await panel.prenda(p.id))!);
    await m.hora(new Date(Date.now() + 2 * 3_600_000));
    await m.base.llamar('liberar_vencidas', {}, 'servidor');
    await panel.guardarPrenda(abierta);
    expect(await libres(p.id)).toEqual([1]);
  });

  it('una reserva que recién venció no impide bajar las unidades, aunque la limpieza no haya pasado', async () => {
    const p = await m.prenda();
    const id = await idWeb((await enLaWeb(p.talles)).numero);
    await m.hora(new Date(Date.now() + 2 * 3_600_000));
    const abierta = formulario((await panel.prenda(p.id))!);
    expect(abierta.talles[0]).toMatchObject({ libres: 1 });
    await panel.guardarPrenda({ ...abierta, talles: abierta.talles.map((t) => ({ ...t, libres: 0 })) });
    expect([await libres(p.id), (await vista(id)).estado]).toEqual([[0], 'vencido']);
  });

  it('el precio que cambió la otra no se pisa', async () => {
    const p = await m.prenda();
    const abierta = formulario((await panel.prenda(p.id))!, { descripcion: 'Con bolsillos.' });
    await otra.guardarPrenda(formulario((await otra.prenda(p.id))!, { precio: 5_200_000 }));
    await subirFoto(p.id);
    expect(await motivo(panel.guardarPrenda(abierta))).toBe('cambio_en_el_medio');
    expect((await panel.prenda(p.id))!.precio).toBe(5_200_000);
  });

  it('un cambio de prendas sobre una venta que la otra ya tocó no se hace', async () => {
    const { id } = await panel.registrar(venta((await m.prenda()).talles, { entrega: 'retira', pagos: [] }));
    const abierto = await cambio(id, { devueltas: [{ linea: (await vista(id)).lineas[0]!.id, como: 'vuelve' }], nuevas: [{ talle: (await m.prenda()).talles[0]!, precio: PRECIO }] });
    await cobrar(id, PRECIO);
    expect(await motivo(panel.cambiarPrendas(abierto))).toBe('cambio_en_el_medio');
  });
});
