// Una tienda con movimiento: ventas por todos los canales, reservas, deudas, cambios, gastos y caja.
// Los precios, los costos, los talles y las personas son inventados y viven solo en las pruebas.
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ClientaNueva, PrendaEditada, VentaNueva } from '../../app/aplicacion/puertos-panel.ts';
import { momento, type DiaLibre } from '../../app/dominio/cita.ts';
import { anchosPara, archivoDe } from '../../app/dominio/foto.ts';
import { hoy, sumarDias } from '../../app/dominio/plazo.ts';
import { SIN_COLOR, SIN_NOMBRE } from '../../app/dominio/prenda.ts';
import { slugDe } from '../../app/dominio/texto.ts';
import { crearBase } from '../../app/infraestructura/base.server.ts';
import { abrirPglite } from '../../app/infraestructura/pglite.server.ts';
import { fotosEnDisco } from '../../app/infraestructura/disco.server.ts';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { compra, type Creado } from '../modulo/preparar.ts';
import type { Movida } from './casos.ts';
import { foto, queNadaVenzaHoy, TODO_EL_DIA } from './escenario.ts';

const PRECIOS = [48_000, 96_500, 39_900, 52_000, 45_000, 21_000, 34_500, 110_000, 36_000, 54_000, 42_000, 47_500, 88_000, 74_000, 1_250_000];
const TALLES = [['S', 'M'], ['M'], ['S', 'M', 'L'], ['M', 'L'], ['Único'], ['S'], ['M', 'L'], ['M'], ['S', 'M'], ['M'], ['L'], ['S', 'M'], ['M'], ['M'], ['S', 'M', 'L']];
const LARGA = 'María de los Ángeles Fernández de la Vega';
const MAIL_LARGO = 'maria.de.los.angeles.fernandez.de.la.vega@correo-de-prueba.test';

export async function armarGestion(carpeta: string): Promise<void> {
  const { db, conexion } = await abrirPglite(join(carpeta, 'base'));
  const base = crearBase(conexion);
  const [equipo] = await conexion.consultar<{ id: string }>('select id from tienda.equipo limit 1');
  const panel = panelDe(base, equipo!.id);
  const ahora = Date.now();
  const hace = async (dias: number, hora = '17:00') => { await conexion.consultar(`select set_config('tienda.ahora', $1, false)`, [dias ? new Date(`${sumarDias(hoy(ahora), -dias)}T${hora}:00-03:00`).toISOString() : '']); };

  // Se le ponen precio, costo, talles y compra a las prendas de la tienda de prueba.
  const prendas = (await panel.prendas()).sort((a, b) => a.codigo.localeCompare(b.codigo));
  const de: { id: string; slug: string; nombre: string; precio: number; talles: string[] }[] = [];
  await hace(75);
  for (const [i, p] of prendas.entries()) {
    const actual = (await panel.prenda(p.id))!;
    const [precio, talles] = [PRECIOS[i % PRECIOS.length]! * 100, TALLES[i % TALLES.length]!];
    await panel.guardarPrenda({
      id: p.id, version: actual.version, slug: actual.slug, nombre: p.nombre, descripcion: actual.descripcion, tipo: p.tipo, color: p.color, precio, combina: actual.combina,
      talles: talles.map((t, k) => ({ id: actual.talles[k]?.id ?? null, nombre: t, medidas: '', libres: i === 3 ? 2 : 1, libresVistas: actual.talles[k] ? actual.talles[k].unidades - actual.talles[k].vendidas - actual.talles[k].reservadas : 0 })),
      proveedor: i % 3 ? 'Proveedor de prueba' : 'Showroom de prueba, avenida larga', viajeNuevo: i < 8 ? { nombre: 'Primera compra', fecha: sumarDias(hoy(ahora), -80) } : { nombre: 'Compra de verano, con un nombre largo para ver dónde corta', fecha: sumarDias(hoy(ahora), -76) }, costo: i % 5 === 4 ? null : Math.round(precio * 0.42), notas: '',
    });
    de.push({ id: p.id, slug: actual.slug, nombre: p.nombre, precio, talles: (await panel.prenda(p.id))!.talles.map((t) => t.id) });
  }
  // Las que llegaron del panel anterior sin todos los datos. Son las más viejas, para quedar al final de las listas.
  await hace(300);
  const incompleta = async (nombre: string, c: Partial<PrendaEditada> = {}) => (await panel.guardarPrenda({ id: null, slug: slugDe(nombre), nombre, descripcion: '', tipo: 'Remeras', color: SIN_COLOR, precio: null, combina: [], talles: [], ...c })).id;
  const [viaje] = await conexion.consultar<{ id: string }>(`insert into tienda.viajes (nombre) values ('Primer viaje') returning id`);
  const sinDatos = await incompleta(SIN_NOMBRE, { viaje: viaje!.id });
  const [clave, ancho, alto] = [randomUUID().replaceAll('-', ''), 720, 960], anchos = anchosPara(ancho);
  await Promise.all((await foto([ancho, alto])).archivos.map((a, i) => fotosEnDisco(join(carpeta, 'fotos')).guardar(archivoDe({ clave, formato: 'webp' }, anchos[i]!), a)));
  await conexion.consultar(`insert into tienda.referencias (prenda_id, clave, formato, ancho, alto, anchos) values ($1, $2, 'webp', $3, $4, $5)`, [sinDatos, clave, ancho, alto, anchos]);
  const conTalles = (...l: (string | null)[]) => l.map((nombre) => ({ id: null, nombre, medidas: '', libres: 1, libresVistas: 0 }));
  await incompleta('Remera con costo y sin precio', { color: 'Blanco', costo: 18_350_00, talles: conTalles('S', 'M') });
  await incompleta('Remera con costo y sin precio, de las que llevan un título largo', { color: 'Verde agua con rayas finas', costo: 7_210_50, talles: conTalles(null) });
  await incompleta('Remera sin costo ni precio', { talles: conTalles('Único') });
  await hace(75);

  const medios = await panel.medios();
  await panel.guardarMedios([...medios.map(({ id, nombre, activo }) => ({ id, nombre, activo })), { id: null, nombre: 'Tarjeta de débito', activo: true }], medios);
  const hay = await panel.medios();
  const [efectivo, transferencia, debito] = [hay.find((m) => m.web === 'efectivo')!.id, hay.find((m) => m.web === 'transferencia')!.id, hay.find((m) => !m.web)!.id];

  const persona = (nombre: string, telefono = '', instagram = ''): ClientaNueva => ({ nombre, telefono, instagram, aceptaDatos: !!telefono });
  const vender = async (cuales: [prenda: number, talle: number][], c: Partial<VentaNueva> = {}) => {
    const lineas = cuales.map(([p, t]) => ({ talle: de[p]!.talles[t]!, precio: de[p]!.precio }));
    const total = lineas.reduce((n, l) => n + l.precio, 0) - (c.descuento ?? 0) + (c.envio ?? 0);
    return (await panel.registrar({ intento: randomUUID(), canal: 'showroom', fecha: null, lineas, descuento: 0, entrega: 'llevada', envio: null, envioForma: '', direccion: null, notas: '', ficha: null, clienta: null, pagos: [{ monto: total, medio: efectivo }], hasta: null, ...c })).id;
  };
  const pedir = async (cual: (typeof de)[number], nombre: string, mail: string, telefono = '3815550110') => {
    const { codigo } = await base.llamar<Creado>('crear_pedido', compra([cual.talles[0]!], { nombre, mail, telefono, totalVisto: cual.precio }), 'servidor');
    return { codigo, id: (await conexion.consultar<{ id: string }>('select id from tienda.pedidos where codigo = $1', [codigo]))[0]!.id };
  };
  const gastar = (monto: number, categoria: string, detalle: string, medio = efectivo) => panel.guardarGasto({ intento: randomUUID(), id: null, version: null, fecha: null, categoria, detalle, monto: monto * 100, medio });

  // La del nombre largo tiene su cuenta en la web, con un mail también largo. Otra persona creó la suya y no puso el nombre.
  await panel.guardarClienta({ id: null, nueva: randomUUID(), version: null, nombre: LARGA, telefono: '3815550102', instagram: '', mail: MAIL_LARGO, localidad: '', talles: '', notas: '', aceptaDatos: true });
  for (const [mail, nombre] of [[MAIL_LARGO, LARGA], ['sin.nombre@prueba.test', '']]) {
    const [u] = await conexion.consultar<{ id: string }>('insert into cuentas.personas (mail, confirmada_en) values ($1, now()) returning id', [mail]);
    if (nombre) await conexion.consultar('insert into tienda.clientas (id, nombre) values ($1, $2)', [u!.id, nombre]);
  }

  // Meses anteriores.
  await panel.moverCaja({ intento: randomUUID(), tipo: 'aporte', monto: 900_000_00, medio: efectivo, nota: 'Para empezar', fecha: null });
  await gastar(620_000, 'Mercadería', 'Primera compra'); await gastar(85_000, 'Viajes de compra', 'Pasajes');
  await vender([[0, 0]], { clienta: persona('Julieta Prueba', '3815550101', 'julieta.prueba') });
  await hace(45); await vender([[2, 0], [3, 0]], { canal: 'instagram', entrega: 'envio', envio: 6_500_00, envioForma: 'Correo', clienta: persona(LARGA, '3815550102'), pagos: [{ monto: de[2]!.precio + de[3]!.precio + 6_500_00, medio: transferencia }] });
  await gastar(32_000, 'Packaging', 'Bolsas y papel de seda');
  // Este mes.
  await hace(12); const entregada = await vender([[6, 0]], { clienta: persona('Clara Prueba', '3815550103'), pagos: [{ monto: de[6]!.precio, medio: debito }] });
  // La del nombre largo tiene a favor una compra que se canceló sin devolverle, y debe otras dos.
  const suya = { clienta: persona(LARGA, '3815550102') };
  await hace(10); const sinDevolver = await vender([[8, 1]], suya); await panel.cancelar({ intento: randomUUID(), id: sinDevolver, cobrado: de[8]!.precio, fallas: [], reintegro: null });
  await hace(9); await vender([[11, 1]], { ...suya, canal: 'whatsapp', pagos: [{ monto: 20_000_00, medio: transferencia }] });
  // Devolvió una con una falla y le mandan otra: la venta sigue abierta y la fallada no está para vender.
  await hace(8); const conFalla = await vender([[3, 1]], { clienta: persona('Paula Prueba', '3815550109') });
  await hace(7); const fallada = (await panel.venta(conFalla))!;
  await panel.cambiarPrendas({ intento: randomUUID(), id: conFalla, version: fallada.version, devueltas: [{ linea: fallada.lineas[0]!.id, como: 'falla' }], nuevas: [{ talle: de[13]!.talles[0]!, precio: de[13]!.precio }], sale: 'envio', cobro: null, reintegro: null });
  await hace(6); const cambiada = await vender([[8, 0]], { clienta: persona('Sol Prueba', '3815550104', 'sol.prueba') });
  await hace(5); await gastar(140_000, 'Alquiler', 'Alquiler del showroom', transferencia); await gastar(18_500, 'Publicidad', 'Anuncio en Instagram', transferencia);
  await hace(4); const cancelada = await vender([[11, 0]], { clienta: persona('Ana Prueba') });
  await panel.cancelar({ intento: randomUUID(), id: cancelada, cobrado: de[11]!.precio, fallas: [], reintegro: { monto: de[11]!.precio, medio: efectivo } });
  await hace(3); const enviada = await vender([[2, 1]], { canal: 'whatsapp', entrega: 'envio', envio: 4_000_00, envioForma: 'Moto', clienta: persona('Lucía Prueba', '3815550105'), direccion: { calle: 'Calle de prueba 742', piso: 'Piso 3, B', localidad: 'Localidad de prueba', provincia: 'Tucumán', codigoPostal: 'T4000', indicaciones: 'Timbre roto' }, pagos: [{ monto: de[2]!.precio + 4_000_00, medio: transferencia }] });
  await panel.avanzar(enviada, 'preparado'); await panel.avanzar(enviada, 'enviado');
  // Devuelve una y se lleva otra más barata: le queda plata a favor.
  await hace(2); const { version, lineas: [linea] } = (await panel.venta(cambiada))!;
  await panel.cambiarPrendas({ intento: randomUUID(), id: cambiada, version, devueltas: [{ linea: linea!.id, como: 'vuelve' }], nuevas: [{ talle: de[5]!.talles[0]!, precio: de[5]!.precio }], sale: 'llevada', cobro: null, reintegro: null });
  // Reservó en la web, no pagó a tiempo, se la llevó otra y después llegó su pago: queda a su favor.
  const { id: tarde, codigo: codigoTarde } = await pedir(de[11]!, 'Nadia Prueba', 'nadia@prueba.test', '3815550113');
  await hace(1); await vender([[11, 0]]); await panel.cobrar({ intento: randomUUID(), id: tarde, cobrado: 0, monto: de[11]!.precio, medio: transferencia, fecha: null, aFavor: true });
  const sena = await vender([[7, 0]], { entrega: 'retira', clienta: persona('Vera Prueba', '3815550106'), pagos: [{ monto: 30_000_00, medio: efectivo }], notas: 'Pasa el sábado con la hermana.' });
  await vender([[6, 1]], { ...suya, entrega: 'retira', pagos: [{ monto: 1_500_00, medio: efectivo }] });
  // A una venta sin nombre le quitaron un pago que estaba mal cargado: queda debiendo sin decir quién.
  await panel.quitarPago((await panel.venta(await vender([[0, 1]])))!.pagos[0]!.id);
  // Hoy.
  await hace(0);
  const reservada = await vender([[9, 0]], { canal: 'whatsapp', entrega: 'retira', clienta: persona('Rocío Prueba', '3815550107'), pagos: [], hasta: sumarDias(hoy(ahora), 2) });
  const debe = await vender([[3, 0]], { clienta: persona('Emilia Prueba', '3815550108'), pagos: [{ monto: 20_000_00, medio: efectivo }] });
  await vender([[3, 1], [10, 0]], { descuento: 9_400_00, clienta: null, pagos: [{ monto: 50_000_00, medio: efectivo }, { monto: de[3]!.precio + de[10]!.precio - 9_400_00 - 50_000_00, medio: transferencia }] });
  await gastar(6_200, 'Envíos', 'Moto a una clienta');
  await panel.guardarIngreso({ intento: randomUUID(), fecha: null, detalle: 'Venta de perchas viejas', monto: 12_000_00, medio: efectivo });
  await panel.moverCaja({ intento: randomUUID(), tipo: 'retiro', monto: 40_000_00, medio: efectivo, nota: 'Para el banco', fecha: null });
  const { id: web } = await pedir(de[1]!, 'Carolina Prueba', 'carolina@prueba.test');
  await panel.marcarPagado(web, false);
  const { id: webReservada } = await pedir(de[12]!, 'Milagros Prueba', 'milagros@prueba.test');
  await panel.extender({ intento: randomUUID(), id: webReservada, minutos: TODO_EL_DIA });
  const deNombre = async (nombre: string) => (await panel.clientas()).find((c) => c.nombre === nombre)!.id;
  const clientas = { clienta: await deNombre(LARGA), cuentaDebe: await deNombre('Emilia Prueba'), cuentaAFavor: await deNombre('Sol Prueba'), cuentaAlDia: await deNombre('Clara Prueba') };

  // Citas: una que ya pasó, dos de hoy (una sin anotar si vino), una de la web con prenda y mensaje, y una cancelada.
  const enLaAgenda = async (dias: number, hora: string, nombre: string, telefono: string, notas = '') => {
    await conexion.consultar(`select set_config('tienda.ahora', $1, false)`, [momento(sumarDias(hoy(ahora), Math.min(dias, 0)), '00:01')]);
    return (await panel.guardarCita({ intento: randomUUID(), id: null, version: null, inicio: momento(sumarDias(hoy(ahora), dias), hora)!, nombre, telefono, canal: 'whatsapp', notas, igual: false })).id;
  };
  await panel.marcarCita(await enLaAgenda(-3, '18:00', 'Julieta Prueba', '3815550101'), true);
  const citaSinAnotar = await enLaAgenda(0, '00:05', 'Sol Prueba', '3815550104');
  const citaDeHoy = await enLaAgenda(0, '23:10', LARGA, '3815550102', 'Viene con la hermana. Prepararle los dos conjuntos en M.');
  await hace(0);
  const { dias: libres } = await base.llamar<{ dias: DiaLibre[] }>('citas_libres');
  const reservar = (inicio: string, nombre: string, telefono: string, prenda: string | null, mensaje = '') =>
    base.llamar<{ codigo: string }>('pedir_cita', { intento: randomUUID(), inicio, nombre, telefono, mensaje, prenda, clienta: null, conexion: 'prueba' }, 'servidor');
  const manana = libres.filter((d) => d.dia > hoy(ahora));
  const { codigo: codigoDeCita } = await reservar(manana[1]!.horas[0]!, 'Carla Prueba', '3815550111', de[4]!.slug, 'Busco algo para una cena de fin de año, en tonos claros, y un par de prendas para combinar.');
  const { codigo: codigoCancelada } = await reservar(manana[1]!.horas[1]!, 'Paula Prueba', '3815550112', null);
  await base.llamar('cancelar_cita', { codigo: codigoCancelada }, 'servidor');
  const deCodigo = async (codigo: string) => (await conexion.consultar<{ id: string }>('select id from tienda.citas where codigo = $1', [codigo]))[0]!.id;
  const citas = { cita: await deCodigo(codigoDeCita), citaDeHoy, citaSinAnotar, citaCancelada: await deCodigo(codigoCancelada), codigoDeCita, codigoCancelada };
  writeFileSync(join(carpeta, 'escenario.json'), JSON.stringify({ casos: {}, vencidoLibre: '', vencidoOcupado: '', reservada: '', movida: { entregada, cambiada, cancelada, enviada, sena, reservada, debe, conFalla, tarde, codigoTarde, web, webReservada, ...clientas, prenda: de[3]!.id, sinDatos, etiquetaReservada: (await panel.prenda(de[12]!.id))!.talles[0]!.codigo, ...citas } satisfies Movida }));
  await queNadaVenzaHoy(conexion);
  await db.close();
}
