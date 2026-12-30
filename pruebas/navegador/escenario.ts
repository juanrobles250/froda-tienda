// La tienda "difícil": nombres largos, precios de muchas cifras, fotos de toda proporción y pedidos vencidos.
// Los precios y los talles son inventados y viven solo en las pruebas.
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { recibirFoto } from '../../app/aplicacion/recibir-foto.ts';
import { anchoDePrevia, anchosPara } from '../../app/dominio/foto.ts';
import { slugDe } from '../../app/dominio/texto.ts';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { crearBase, type Conexion } from '../../app/infraestructura/base.server.ts';
import { abrirPglite } from '../../app/infraestructura/pglite.server.ts';
import { fotosEnDisco } from '../../app/infraestructura/disco.server.ts';
import { compra, type Creado } from '../modulo/preparar.ts';
import { CASOS, type Caso, type Escenario } from './casos.ts';

const hechas = new Map<string, Promise<{ archivos: Uint8Array[]; previa: Uint8Array }>>();
/** Una foto de prueba con un círculo: si se deforma, se nota. */
export function foto([ancho, alto]: [number, number]) {
  const clave = `${ancho}x${alto}`;
  if (!hechas.has(clave)) hechas.set(clave, (async () => {
    const r = Math.min(ancho, alto) * 0.3;
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}"><rect width="100%" height="100%" fill="#EDE4D3"/><circle cx="${ancho / 2}" cy="${alto / 2}" r="${r}" fill="#6E1F36"/></svg>`);
    const base = await sharp(svg).png().toBuffer();
    const anchos = anchosPara(ancho);
    return { archivos: await Promise.all(anchos.map(async (a) => new Uint8Array(await sharp(base).resize({ width: a }).webp().toBuffer()))), previa: new Uint8Array(await sharp(base).resize({ width: anchoDePrevia(anchos) }).jpeg().toBuffer()) };
  })());
  return hechas.get(clave)!;
}

/** Todas las pruebas entran desde la misma computadora: el tope por conexión se prueba aparte, en la base. */
export async function aflojarTopes(carpeta: string): Promise<void> {
  const { db, conexion } = await abrirPglite(join(carpeta, 'base'));
  await conexion.consultar('update tienda.ajustes set max_sin_pagar_conexion = 500');
  await db.close();
}

/** Los datos se arman una vez por día. Una reserva dura una hora: si venciera en el medio, la misma prueba daría distinto según cuándo se corre. */
export const TODO_EL_DIA = 1440;
export async function queNadaVenzaHoy(conexion: Conexion): Promise<void> {
  const cortas = await conexion.consultar<{ numero: number }>(`select numero from tienda.pedidos where estado = 'reservado' and vence_en between now() and now() + interval '1 day'`);
  if (cortas.length) throw new Error(`Reservas de prueba que vencen antes de mañana: ${cortas.map((c) => c.numero).join(', ')}. Les falta panel.extender.`);
}

export async function armar(carpeta: string): Promise<void> {
  const { db, conexion } = await abrirPglite(join(carpeta, 'base'));
  const base = crearBase(conexion);
  const [equipo] = await conexion.consultar<{ id: string }>('select id from tienda.equipo limit 1');
  const panel = panelDe(base, equipo!.id);
  const fotos = fotosEnDisco(join(carpeta, 'fotos'));
  const casos: Escenario['casos'] = {};
  const cargar = async (c: Caso) => {
    const p = await panel.guardarPrenda({ id: null, ...(c.colorDe ? { colorDe: casos[c.colorDe]!.id } : {}), slug: slugDe(c.color ? `${c.nombre} ${c.color}` : c.nombre), nombre: c.nombre, descripcion: c.descripcion ?? '', tipo: c.tipo ?? 'Pruebas', color: c.color ?? 'Rosa', precio: c.precio ?? null, combina: [],
      talles: (c.talles ?? [null]).map((n) => ({ id: null, nombre: n, medidas: '', libres: 1, libresVistas: 0 })) });
    for (const medida of c.fotos ?? [[1080, 1350]] as [number, number][]) await recibirFoto({ panel, fotos }, p.id, randomUUID().replaceAll('-', ''), ...Object.values(await foto(medida)) as [Uint8Array[], Uint8Array], { alternativo: '', plano: null });
    await panel.publicar(p.id);
    return { ...p, nombre: c.nombre, talles: (await panel.prenda(p.id))!.talles.map((t) => t.id) };
  };
  const reloj = (cuando: Date | null) => conexion.consultar(`select set_config('tienda.ahora', $1, false)`, [cuando?.toISOString() ?? '']);
  const pedir = async (talles: string[], nombre: string, totalVisto: number | null = null) => {
    const { codigo } = await base.llamar<Creado>('crear_pedido', compra(talles, { nombre, totalVisto }), 'servidor');
    return (await conexion.consultar<{ id: string }>('select id from tienda.pedidos where codigo = $1', [codigo]))[0]!.id;
  };

  for (const [clave, c] of Object.entries(CASOS)) casos[clave] = await cargar(c);
  const [libre, ocupada, reservada, conPrecio] = [await cargar({ nombre: 'Blusa vencida libre' }), await cargar({ nombre: 'Blusa vencida ocupada', precio: 1_800_000 }), await cargar({ nombre: 'Blusa reservada' }), await cargar({ nombre: 'Blusa vencida con precio', precio: 2_100_000 })];
  await reloj(new Date(Date.now() - 3 * 3_600_000));
  const vencidoLibre = await pedir(libre.talles, 'Clienta Libre');
  const vencidoOcupado = await pedir(ocupada.talles, 'Clienta Tarde', 1_800_000);
  const vencidoConPrecio = await pedir(conPrecio.talles, 'Clienta que Pagó Tarde', 2_100_000);
  await reloj(null);
  for (const id of [await pedir(ocupada.talles, 'Clienta Nueva', 1_800_000), await pedir(reservada.talles, 'Clienta Reserva')]) await panel.extender({ intento: randomUUID(), id, minutos: TODO_EL_DIA });
  const [{ numero }] = await conexion.consultar<{ numero: number }>('select numero from tienda.pedidos where id = $1', [vencidoLibre]) as [{ numero: number }];
  for (const r of [{ nombre: 'Clienta con otros datos', pedido: `Pedido ${numero}`, detalle: 'Me quedó grande y no la puedo cambiar.\nLa compré la semana pasada.' }, { nombre: 'Clienta sin número', pedido: '', detalle: '' }, { nombre: 'Clienta con un número que no existe', pedido: '1234567890', detalle: 'x'.repeat(120) }]) {
    await base.llamar('pedir_arrepentimiento', { ...r, mail: 'una-persona-con-un-mail-bastante-largo@prueba.test', telefono: '381 555 0000' }, 'servidor');
  }
  writeFileSync(join(carpeta, 'escenario.json'), JSON.stringify({ casos, vencidoLibre, vencidoOcupado, vencidoConPrecio, reservada: reservada.slug } satisfies Escenario));
  await queNadaVenzaHoy(conexion);
  await db.close();
}
