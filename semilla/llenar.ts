// Seis meses de movimiento inventado, para ver cada pantalla como va a estar en uso (R29): ventas por todos los canales, reservas, deudas, plata a favor,
// cambios, una falla, cancelaciones, pedidos de la web, gastos, caja, citas, cuentas y arrepentimientos.
// Todo pasa por las operaciones de la tienda y del panel, en orden y con el reloj de la base corrido: por eso el stock y la plata coinciden.
import { randomUUID } from 'node:crypto';
import type { Direccion } from '../app/dominio/contacto.ts';
import type { Panel, VentaNueva } from '../app/aplicacion/puertos-panel.ts';
import { momento, type DiaLibre } from '../app/dominio/cita.ts';
import { hoy, sumarDias } from '../app/dominio/plazo.ts';
import type { Base, Conexion } from '../app/infraestructura/base.server.ts';
import cuentas from './cuentas.json';
import datos from './inventado.json';
import { cargarPrenda, cargarPrendas, type PonerFotos, type PrendaSembrada } from './prendas.ts';

type Medio = 'efectivo' | 'transferencia' | 'debito';
interface Persona { nombre: string; instagram?: string; localidad?: string; talles?: string; notas?: string; web?: number }
interface EnVenta { id: string; precio: number; talles: Map<string, string> }
/** Los importes, en pesos. Sin `pagos`, paga todo con ese medio. */
interface Trato { canal?: VentaNueva['canal']; con?: Medio; pagos?: [Medio, number][]; entrega?: VentaNueva['entrega']; envio?: number; descuento?: number; hasta?: number; notas?: string; aFavor?: number }

const PERSONAS = datos.clientas as Persona[];
const DE_ANTES = datos.deAntes as unknown as (PrendaSembrada & { compra: number })[];
const PRECIOS = datos.precios as unknown as Record<string, Pick<PrendaSembrada, 'precio' | 'costo' | 'talles' | 'colorDe'>>;
const PROVEEDORES = ['Mayorista de prueba', 'Taller de prueba', 'Showroom de prueba'];
/** Cada viaje de compra: cómo se llama y hace cuántos días fue. */
const COMPRAS = [['Primera compra', 168], ['Segunda compra', 96], ['Compra de verano', 25]] as const;
const DIRECCION: Direccion = { calle: 'Calle de prueba 742', piso: 'Piso 3, B', localidad: 'Localidad de prueba', provincia: 'Tucumán', codigoPostal: 'T4000', indicaciones: 'El timbre no anda: avisar por teléfono' };

const buscar = (quien: string): number => {
  const i = PERSONAS.findIndex((p) => p.nombre.startsWith(quien));
  if (i < 0) throw new Error(`No hay ninguna clienta de prueba que se llame ${quien}`);
  return i;
};
/** Ningún número de Tucumán empieza con cero, y `.test` no existe en internet: no se le puede escribir a nadie por error. */
export const telefonoDe = (quien: string): string => `38100001${String(buscar(quien) + 1).padStart(2, '0')}`;
export const mailDe = (quien: string): string => `${quien.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}@prueba.test`;

export async function llenar(base: Base, conexion: Conexion, panel: Panel, deLaTienda: PrendaSembrada[], ponerFotos: PonerFotos, ahora = Date.now()): Promise<void> {
  const actual = hoy(ahora);
  const reloj = (iso: string | null) => conexion.consultar(`select set_config('tienda.ahora', $1, false)`, [iso ?? '']);
  /** Lo que sigue pasó ese día. Cero es ahora mismo. */
  const hace = (dias: number, hora = '18:00') => reloj(dias ? momento(sumarDias(actual, -dias), hora) : null);

  // Medios de pago. Los dos primeros ya vienen con la tienda.
  const vistos = await panel.medios();
  await panel.guardarMedios([...vistos.map(({ id, nombre, activo }) => ({ id, nombre, activo })), { id: null, nombre: 'Tarjeta de débito', activo: true }], vistos);
  const lista = await panel.medios();
  const medio: Record<Medio, string> = { efectivo: lista.find((m) => m.web === 'efectivo')!.id, transferencia: lista.find((m) => m.web === 'transferencia')!.id, debito: lista.find((m) => !m.web)!.id };

  // Prendas ---------------------------------------------------------------
  const prendas = new Map<string, EnVenta>();
  const anotar = async (clave: string, id: string) => { const p = (await panel.prenda(id))!; prendas.set(clave, { id, precio: p.precio ?? 0, talles: new Map(p.talles.map((t) => [t.nombre ?? '', t.id])) }); };
  /** 'camisa/M' */
  const cual = (que: string): { talle: string; precio: number } => {
    const [clave, talle] = que.split('/') as [string, string?];
    const p = prendas.get(clave);
    const id = talle ? p?.talles.get(talle) : [...(p?.talles.values() ?? [])][0];
    if (!p || !id) throw new Error(`No hay ${que}`);
    return { talle: id, precio: p.precio };
  };
  const cuestan = (lista: PrendaSembrada[]) => lista.reduce((n, p) => n + (p.costo ?? 0) * (p.talles ?? []).reduce((m, [, u]) => m + u, 0), 0);

  // Plata -----------------------------------------------------------------
  const gastar = (pesos: number, categoria: string, detalle: string, con: Medio = 'efectivo') => panel.guardarGasto({ intento: randomUUID(), id: null, version: null, fecha: null, categoria, detalle, monto: pesos * 100, medio: medio[con] });
  const caja = (tipo: 'retiro' | 'aporte', pesos: number, con: Medio, nota: string) => panel.moverCaja({ intento: randomUUID(), tipo, monto: pesos * 100, medio: medio[con], nota, fecha: null });

  /** Al terminar el día se cuenta el efectivo. `sobran`, si contaron de más o de menos. */
  const cerrarCaja = async (sobran: number, retiro: number, nota: string) => {
    const c = await panel.caja(), hay = c.medios.find((m) => m.id === c.efectivo)!.hay;
    await panel.cerrarCaja({ intento: randomUUID(), habia: hay, hay: hay + sobran * 100, retiro: retiro * 100, nota });
  };

  // Personas --------------------------------------------------------------
  const fichas = new Map<string, string>();
  const fichaDe = async (quien: string): Promise<string> => {
    const ya = fichas.get(quien);
    if (ya) return ya;
    const p = PERSONAS[buscar(quien)]!;
    const { id } = await panel.guardarClienta({ id: null, nueva: randomUUID(), version: null, nombre: p.nombre, telefono: telefonoDe(quien), instagram: p.instagram ?? '', mail: p.web ? mailDe(quien) : '', localidad: p.localidad ?? '', talles: p.talles ?? '', notas: p.notas ?? '', aceptaDatos: true });
    fichas.set(quien, id);
    return id;
  };
  const enLaWeb = new Map<string, string>();
  const crearCuenta = async (quien: string, dias: number, confirmada = true) => {
    const cuando = momento(sumarDias(actual, -dias), '21:30');
    const [u] = await conexion.consultar<{ id: string }>('insert into cuentas.personas (mail, confirmada_en, creada_en) values ($1, $2, $3) returning id', [mailDe(quien), confirmada ? cuando : null, cuando]);
    await conexion.consultar('insert into tienda.clientas (id, nombre, telefono, creada_en) values ($1, $2, $3, $4)', [u!.id, PERSONAS[buscar(quien)]!.nombre, telefonoDe(quien), cuando]);
    if (confirmada) enLaWeb.set(quien, u!.id);
  };

  // Ventas ----------------------------------------------------------------
  const vender = async (quien: string | null, que: string, { canal = 'instagram', con = 'transferencia', pagos, entrega = 'llevada', envio = 0, descuento = 0, hasta, notas = '', aFavor = 0 }: Trato = {}) => {
    const lineas = que.split(' ').map(cual);
    const total = lineas.reduce((n, l) => n + l.precio, 0) + (envio - descuento) * 100;
    return (await panel.registrar({
      intento: randomUUID(), canal, fecha: null, lineas, descuento: descuento * 100, entrega, envio: entrega === 'envio' ? envio * 100 : null, envioForma: entrega === 'envio' ? 'Correo' : '', direccion: entrega === 'envio' ? DIRECCION : null,
      notas, ficha: quien ? await fichaDe(quien) : null, clienta: null, pagos: (pagos?.map(([m, pesos]) => ({ medio: medio[m], monto: pesos * 100 })) ?? [{ medio: medio[con], monto: total - aFavor * 100 }]), aFavor: aFavor * 100, hasta: hasta === undefined ? null : sumarDias(actual, hasta),
    })).id;
  };
  const entregar = async (id: string, dias: number, tarda = 3) => {
    await hace(dias, '19:00'); await panel.avanzar(id, 'preparado'); await panel.avanzar(id, 'enviado', true);
    await hace(Math.max(0, dias - tarda), '12:00'); await panel.avanzar(id, 'entregado', true);
  };
  const cobrar = async (id: string, pesos: number, con: Medio, c: { aFavor?: boolean } = {}) => panel.cobrar({ intento: randomUUID(), id, cobrado: (await panel.venta(id))!.cobrado, monto: pesos * 100, medio: medio[con], fecha: null, ...c });
  /** Un solo pago por todo lo que debe. */
  const pagarCuenta = async (quien: string, con: Medio) => { const ficha = await fichaDe(quien), { debe } = (await panel.clienta(ficha))!; await panel.cobrarCuenta({ intento: randomUUID(), ficha, debe, monto: debe, medio: medio[con], fecha: null }); };
  const cancelar = async (id: string, devuelve: [Medio, number] | null) => panel.cancelar({ intento: randomUUID(), id, cobrado: (await panel.venta(id))!.cobrado, fallas: [], reintegro: devuelve && { medio: medio[devuelve[0]], monto: devuelve[1] * 100 } });
  /** Trae todo lo que se había llevado y se lleva otra cosa. */
  const cambiar = async (id: string, que: string, c: { falla?: boolean; cobro?: [Medio, number]; reintegro?: [Medio, number] } = {}) => {
    const v = (await panel.venta(id))!;
    const plata = (p?: [Medio, number]) => (p ? { medio: medio[p[0]], monto: p[1] * 100 } : null);
    await panel.cambiarPrendas({ intento: randomUUID(), id, version: v.version, devueltas: v.lineas.filter((l) => !l.devueltaEl).map((l) => ({ linea: l.id, como: c.falla ? 'falla' : 'vuelve' })), nuevas: que.split(' ').map(cual), sale: 'llevada', cobro: plata(c.cobro), reintegro: plata(c.reintegro) });
  };
  /** Un pedido hecho por la clienta en la tienda. */
  const pedir = async (quien: string, que: string, c: { pago?: 'transferencia' | 'efectivo'; envio?: boolean; persona?: { nombre: string; mail: string; telefono: string; clienta: string } } = {}) => {
    const lineas = que.split(' ').map(cual);
    const yo = c.persona ?? { nombre: PERSONAS[buscar(quien)]!.nombre, mail: mailDe(quien), telefono: telefonoDe(quien), clienta: enLaWeb.get(quien) ?? null };
    const { numero, codigo } = await base.llamar<{ numero: number; codigo: string }>('crear_pedido', {
      intento: randomUUID(), talles: lineas.map((l) => l.talle), ...yo, entrega: c.envio ? 'coordinar' : 'retiro', direccion: c.envio ? DIRECCION : null, pago: c.pago ?? 'transferencia', totalVisto: lineas.reduce((n, l) => n + l.precio, 0), conexion: null,
    }, 'servidor');
    const [{ id }] = await conexion.consultar<{ id: string }>('select id from tienda.pedidos where codigo = $1', [codigo]) as [{ id: string }];
    return { id, numero };
  };

  // Citas -----------------------------------------------------------------
  const cita = async (dias: number, hora: string, quien: string, notas = '', canal: 'whatsapp' | 'instagram' = 'whatsapp') => {
    await reloj(momento(sumarDias(actual, -Math.max(dias, 0)), '00:01'));
    return (await panel.guardarCita({ intento: randomUUID(), id: null, version: null, inicio: momento(sumarDias(actual, -dias), hora)!, nombre: PERSONAS[buscar(quien)]!.nombre, telefono: telefonoDe(quien), canal, notas, igual: true })).id;
  };

  //////////////////////////////////////////////////////////////// La historia

  const compraDe = (n: 0 | 1 | 2, proveedor = 0) => ({ viaje: { nombre: COMPRAS[n][0], fecha: sumarDias(actual, -COMPRAS[n][1]) }, proveedor: PROVEEDORES[proveedor % 3]! });
  await hace(COMPRAS[0][1] + 1); await caja('aporte', 600_000, 'transferencia', 'Para empezar');
  for (const n of [0, 1] as const) {
    await hace(COMPRAS[n][1]);
    const suyas = DE_ANTES.filter((p) => p.compra === n + 1);
    for (const [i, p] of suyas.entries()) await anotar(p.clave, await cargarPrenda(panel, { ...p, combina: [], descripcion: '', fotos: [] }, compraDe(n, i), p.colorDe && prendas.get(p.colorDe)?.id));
    if (n) break;
    await gastar(cuestan(suyas), 'Mercadería', 'Primera compra', 'transferencia'); await gastar(64_000, 'Viajes de compra', 'Pasajes', 'transferencia');

    await hace(162); await entregar(await vender('Julieta', 'sweater', { entrega: 'envio', envio: 5_500 }), 161);
    await hace(158); await vender('Graciela', 'tapado', { canal: 'whatsapp', pagos: [['transferencia', 85_000], ['efectivo', 50_000]] });
    await hace(151); await entregar(await vender('Florencia', 'camisa-celeste jean/M', { entrega: 'envio', envio: 5_500, descuento: 4_000 }), 150);
    await hace(149); await gastar(21_000, 'Packaging', 'Bolsas y papel de seda'); await gastar(11_000, 'Envíos', 'Correo', 'transferencia');
    await hace(147); await vender('Teresa', 'blazer-gris', { canal: 'otro', con: 'efectivo' });
    await crearCuenta('Julieta', 140);
    await hace(139); await vender('Agustina', 'body/M', { con: 'transferencia' });
    await hace(131); await vender('Elena', 'campera', { canal: 'whatsapp', con: 'debito' });
    await hace(128); await gastar(16_000, 'Publicidad', 'Anuncio en Instagram', 'transferencia');
    await hace(124); await vender('Julieta', 'pollera-larga', { con: 'transferencia' });
    await hace(118); await vender('Belén', 'cardigan', { canal: 'whatsapp', con: 'efectivo' });
    await hace(109); await entregar(await vender('Daniela', 'jean/S', { entrega: 'envio', envio: 6_000 }), 108);
    await hace(101); await vender('Marta', 'body/S', { canal: 'whatsapp', con: 'efectivo' });
    await hace(98); await caja('retiro', 120_000, 'efectivo', 'Para el banco');
  }
  await gastar(cuestan(DE_ANTES.filter((p) => p.compra === 2)), 'Mercadería', 'Segunda compra', 'transferencia'); await gastar(71_000, 'Viajes de compra', 'Pasajes', 'transferencia');
  await crearCuenta('Florencia', 95);
  await hace(92); await entregar(await vender('Florencia', 'vestido-estampado', { entrega: 'envio', envio: 6_500 }), 91);
  await hace(86); await vender('Camila', 'remera-rayas/S cargo', { canal: 'whatsapp', con: 'transferencia', descuento: 4_000 });
  await hace(80); await vender('Noelia', 'pantalon-azul', { con: 'debito' });
  await hace(74); await vender('Graciela', 'vestido-camisero', { canal: 'otro', con: 'efectivo' });
  await hace(72); await gastar(24_000, 'Publicidad', 'Anuncio en Instagram', 'transferencia');
  await hace(69); await vender('Inés', 'remera-rayas/M', { con: 'transferencia' });
  // Se la llevó y dejó una parte. Pasaron dos meses.
  await hace(63); await vender('Silvia', 'blusa-lazo', { canal: 'whatsapp', pagos: [['efectivo', 25_000]], notas: 'Quedó en pasar a pagar el resto.' });
  // Laura cambió por algo de menos valor, y lo que le quedó a favor lo usó en la compra siguiente. A Valentina también le quedó, y todavía no lo usó.
  await hace(58); const deLaura = await vender('Laura', 'sweater-rayas', { con: 'transferencia' });
  await hace(56); await cambiar(deLaura, 'remera-lisa');
  await hace(55); const deValentina = await vender('Valentina', 'pollera-cuadros', { con: 'transferencia' });
  await hace(53); await cambiar(deValentina, 'remera-rayas/L');
  await hace(52); await gastar(19_500, 'Packaging', 'Etiquetas y bolsas'); await gastar(12_500, 'Envíos', 'Correo', 'transferencia');
  // Camila debía de dos compras y pagó todo junto.
  await hace(50); await vender('Camila', 'sweater-rayas', { canal: 'whatsapp', pagos: [] });
  await hace(48); const deJosefina = await vender('Josefina', 'chaqueta', { canal: 'whatsapp', con: 'efectivo' });
  await hace(46); await cancelar(deJosefina, ['efectivo', 69_000]);
  await hace(44); await vender('Laura', 'chaqueta', { con: 'transferencia', aFavor: 26_000 });
  await hace(41); await vender('Camila', 'pantalon-lino', { canal: 'whatsapp', pagos: [['efectivo', 10_000]] });
  await hace(37); await vender('Julieta', 'buzo', { canal: 'whatsapp', con: 'efectivo' });
  await hace(34); await pagarCuenta('Camila', 'transferencia');
  await crearCuenta('Belén', 33);
  await hace(30); await vender('Belén', 'remera-rayas/L', { con: 'transferencia' });
  await hace(29); await caja('retiro', 150_000, 'efectivo', 'Para el banco');

  // La tercera compra: todo lo que se ve en la tienda.
  await hace(COMPRAS[2][1]);
  await caja('aporte', 900_000, 'transferencia', 'Para la compra de verano');
  const nuevas = [...deLaTienda.map((p) => ({ ...p, ...PRECIOS[p.clave]! })), ...(datos.prendas as unknown as PrendaSembrada[])];
  for (const [clave, id] of await cargarPrendas(panel, conexion, nuevas, ponerFotos, { compra: compraDe(2), horas: (i) => 20 * 24 + i * 3 })) await anotar(clave, id);
  await gastar(cuestan(nuevas), 'Mercadería', 'Compra de verano', 'transferencia'); await gastar(88_000, 'Viajes de compra', 'Pasajes y una noche', 'transferencia');

  await crearCuenta('Agustina', 21);
  const desde = momento(sumarDias(actual, -22), '20:15');
  const [carla] = await conexion.consultar<{ id: string }>('update cuentas.personas set confirmada_en = $2, creada_en = $2 where mail = $1 returning id', [cuentas.clienta.mail, desde]);
  const deCarla = { nombre: cuentas.clienta.nombre, mail: cuentas.clienta.mail, telefono: '3810000150', clienta: carla!.id };
  await conexion.consultar('insert into tienda.clientas (id, nombre, telefono, direccion, creada_en) values ($1, $2, $3, $4::text::jsonb, $5)', [carla!.id, deCarla.nombre, deCarla.telefono, JSON.stringify(DIRECCION), desde]);
  // Reservó y no pagó: venció sola.
  await hace(20); await pedir('', 'short/S', { persona: deCarla });
  await hace(18); await entregar(await vender('Camila', 'camisa-larga bermuda/S', { canal: 'whatsapp', entrega: 'envio', envio: 6_500 }), 17);
  await hace(16); const deClara = await vender('Clara', 'top-beige/S', { con: 'transferencia' });
  await hace(15); const dePaula = await vender('Paula', 'conjunto-rayas', { canal: 'whatsapp', con: 'efectivo' });
  await hace(14); await vender('Lucía', 'blusa-bordo', { con: 'debito' });
  const vieja = await pedir('', 'camisa/S', { persona: deCarla, envio: true }); await panel.marcarPagado(vieja.id, false); await entregar(vieja.id, 13, 2);
  await hace(12); const deMaria = await vender('María', 'vestido-marron short/M', { canal: 'whatsapp', entrega: 'envio', envio: 6_500, pagos: [['transferencia', 80_000]], notas: 'El resto, a principio de mes.' });
  await cambiar(deClara, 'top-verde/M', { reintegro: ['efectivo', 7_000] });
  await crearCuenta('Valentina', 12);
  // Emilia debe de dos compras.
  await hace(11); await vender('Emilia', 'pantalon-negro/S', { pagos: [['transferencia', 20_000]] });
  await hace(10); await panel.avanzar(deMaria, 'entregado', true);
  const deSol = await vender('Sol', 'chaleco-marron/M', { con: 'transferencia' });
  // Volvió con una costura abierta: la fallada no queda para vender.
  await hace(9); await cambiar(dePaula, 'vestido-botones/M', { falla: true, reintegro: ['efectivo', 20_000] });
  await vender('Emilia', 'camisa-negra/M', { canal: 'whatsapp', pagos: [], notas: 'Lo paga junto con el pantalón.' });
  await crearCuenta('Nadia', 9);
  // Reservó en la web y no pagó a tiempo. Se la llevó otra, y después llegó su transferencia.
  await hace(8); const { id: tarde } = await pedir('Nadia', 'musculosa/S');
  const deBelen = await pedir('Belén', 'top-animal/M', { envio: true }); await panel.marcarPagado(deBelen.id, false); await entregar(deBelen.id, 7, 3);
  await hace(7); await vender('Inés', 'musculosa/S', { con: 'efectivo' }); await cobrar(tarde, 22_000, 'transferencia', { aFavor: true });
  const deAna = await vender('Ana', 'short-engomado/S', { con: 'transferencia' });
  await gastar(9_800, 'Envíos', 'Correo', 'transferencia'); await gastar(27_000, 'Packaging', 'Cajas y papel de seda', 'transferencia');
  // Se llevó una y la cambió por otra más barata: le queda plata a favor.
  await hace(6); await cambiar(deSol, 'pollera/M');
  await vender('Rocío', 'conjunto-rosa', { entrega: 'envio', envio: 6_500 }).then(async (id) => { await hace(5); await panel.avanzar(id, 'preparado'); await panel.avanzar(id, 'enviado'); });
  // Canceló y la plata quedó para la próxima compra.
  await hace(5); await cancelar(deAna, null);
  await vender('Vera', 'conjunto-encaje', { canal: 'whatsapp', entrega: 'retira', pagos: [['transferencia', 40_000]], notas: 'Pasa con la hermana a buscarlo.' });
  await gastar(180_000, 'Alquiler', 'Alquiler del showroom', 'transferencia'); await gastar(22_500, 'Servicios', 'Luz e internet', 'transferencia'); await gastar(35_000, 'Publicidad', 'Anuncio de la inauguración', 'transferencia');

  // Las primeras noches con el showroom abierto.
  await hace(3, '21:10');
  await vender('Graciela', 'top-volados/M', { canal: 'showroom', con: 'efectivo' });
  await vender('Teresa', 'vestido-botones/L', { canal: 'showroom', con: 'debito' });
  await vender('Elena', 'pollera/S', { canal: 'showroom', con: 'efectivo' });
  await vender(null, 'blusa-zigzag', { canal: 'showroom', con: 'debito' });
  await vender('Agustina', 'conjunto/M', { canal: 'showroom', pagos: [['efectivo', 50_000], ['transferencia', 48_000]] });
  const enviada = await pedir('', 'pantalon-negro/M top-cruzado/S', { persona: deCarla, envio: true }); await panel.marcarPagado(enviada.id, false);
  await gastar(46_000, 'Otros', 'Copas y flores para la inauguración');
  await hace(3, '23:40'); await cerrarCaja(-1_500, 60_000, 'Para el banco');
  await hace(2, '19:20'); await vender('Marta', 'pantalon-brillos/M top-cruzado/M', { canal: 'showroom', pagos: [['efectivo', 50_000]] });
  await panel.avanzar(enviada.id, 'preparado'); await panel.avanzar(enviada.id, 'enviado');
  // Debe una parte de esta y tiene plata a favor de la otra.
  await hace(1, '18:40'); await vender('Valentina', 'blusa-encaje/M', { canal: 'showroom', pagos: [['efectivo', 28_000]] });
  const paraRetirar = await pedir('', 'bermuda/M', { persona: deCarla }); await panel.marcarPagado(paraRetirar.id, false); await panel.avanzar(paraRetirar.id, 'preparado'); await panel.avanzar(paraRetirar.id, 'listo');
  await hace(1, '21:15'); await cerrarCaja(0, 0, '');
  await crearCuenta('Carolina', 1); await crearCuenta('Milagros', 1, false);

  // Hoy.
  await hace(0);
  await vender(null, 'camisa/M', { canal: 'showroom', con: 'efectivo' });
  await vender('Daniela', 'pantalon-blanco/M', { canal: 'showroom', pagos: [['debito', 30_000], ['efectivo', 24_000]] });
  await vender('Noelia', 'vestido', { canal: 'whatsapp', entrega: 'retira', pagos: [], hasta: 2 });
  const paga = await pedir('Carolina', 'top-animal/S', { envio: true }); await panel.marcarPagado(paga.id, false);
  await pedir('Milagros', 'chaleco-volados/S', { pago: 'efectivo' });
  await pedir('', 'chaleco/S', { persona: deCarla, pago: 'efectivo' });
  await gastar(4_800, 'Envíos', 'Moto a una clienta');
  await panel.guardarIngreso({ intento: randomUUID(), fecha: null, detalle: 'Venta de perchas viejas', monto: 12_000_00, medio: medio.efectivo });
  await panel.retirar(prendas.get('camisa-negra')!.id);

  // Citas: las que ya pasaron, las de hoy y las que vienen.
  await panel.marcarCita(await cita(12, '18:00', 'Florencia', 'Busca algo para un cumpleaños.'), true);
  await panel.marcarCita(await cita(9, '17:45', 'Elena'), true);
  await panel.marcarCita(await cita(6, '18:30', 'Paula'), false);
  await panel.marcarCita(await cita(2, '19:15', 'Vera', 'Se prueba el conjunto de encaje.'), true);
  await cita(0, '10:30', 'Sol', '', 'instagram');
  await cita(0, '18:30', 'María', 'Viene con la hermana. Prepararle dos vestidos en S.');
  await hace(0);
  const { dias: libres } = await base.llamar<{ dias: DiaLibre[] }>('citas_libres');
  const deManana = libres.filter((d) => d.dia > actual);
  const reservar = (dia: number, hora: number, quien: string, prenda: string | null, mensaje: string) => base.llamar<{ codigo: string }>('pedir_cita', { intento: randomUUID(), inicio: deManana[dia]!.horas[hora]!, nombre: PERSONAS[buscar(quien)]!.nombre, telefono: telefonoDe(quien), mensaje, prenda, clienta: enLaWeb.get(quien) ?? null, conexion: null }, 'servidor');
  const slug = async (clave: string) => (await panel.prenda(prendas.get(clave)!.id))!.slug;
  await reservar(0, 1, 'Julieta', await slug('vestido-piedras'), 'Es para fin de año. Quiero ver el largo.');
  await reservar(1, 0, 'Laura', null, 'Busco un look completo en negro, para una cena.');
  await reservar(1, 2, 'Agustina', await slug('pantalon-beige'), '');
  await reservar(3, 1, 'Lucía', null, 'Voy con mi mamá, vemos cosas para las dos.');
  await base.llamar('pedir_cita', { intento: randomUUID(), inicio: deManana[4]!.horas[2]!, nombre: deCarla.nombre, telefono: deCarla.telefono, mensaje: 'Paso a buscar la bermuda y me pruebo el chaleco.', prenda: await slug('chaleco'), clienta: deCarla.clienta, conexion: null }, 'servidor');
  const { codigo: seCayo } = await reservar(2, 1, 'Camila', null, '');
  await base.llamar('cancelar_cita', { codigo: seCayo }, 'servidor');

  // Arrepentimientos: uno ya resuelto y uno para responder.
  const arrepentirse = (quien: string, pedido: number | string, detalle: string) => base.llamar('pedir_arrepentimiento', { intento: randomUUID(), pedido: String(pedido), nombre: PERSONAS[buscar(quien)]!.nombre, mail: mailDe(quien), telefono: telefonoDe(quien), detalle }, 'servidor');
  await hace(19); await arrepentirse('Florencia', '', 'Compré dos veces lo mismo sin querer.');
  await hace(18); await panel.resolverArrepentimiento((await panel.arrepentimientos())[0]!.id);
  await hace(1); await arrepentirse('Belén', deBelen.numero, 'Cambié de idea. Quiero devolverlo.');
  await hace(0);

  // Estos mails no salen: son de cosas que no pasaron.
  await conexion.consultar('update tienda.avisos set enviado_en = creado_en, intentos = 1 where enviado_en is null');
}
