// Lo que tiene que ser verdad siempre, después de cualquier operación. Si algo de esto falla, el stock y la plata no coinciden.
import type { Conexion } from '../../app/infraestructura/base.server.ts';

const REGLAS: Record<string, string> = {
  'cada prenda que está en una venta en curso tiene su unidad tomada, y ninguna de más': `
    with lineas as (select o.id, l.talle_id, count(*) as n from tienda.pedidos o join tienda.pedido_prendas l on l.pedido_id = o.id and l.devuelta_el is null
        where o.estado not in ('cancelado', 'vencido') group by 1, 2),
      tomadas as (select r.pedido_id as id, r.talle_id, count(*) as n from tienda.reservas r where r.liberada_en is null group by 1, 2)
    select coalesce(a.id, b.id) as venta, a.n as prendas, b.n as tomadas from lineas a full join tomadas b on a.id = b.id and a.talle_id = b.talle_id where a.n is distinct from b.n`,
  'nadie tiene más unidades que las que hay': `
    select t.id from tienda.talles t join tienda.reservas r on r.talle_id = t.id and r.liberada_en is null group by t.id having count(*) > t.unidades`,
  'el total de cada venta es lo que se lleva, menos el descuento, más el envío': `
    select o.numero, o.total from tienda.pedidos o where o.subtotal is not null and o.estado not in ('cancelado', 'vencido')
      and (o.total is distinct from o.subtotal - o.descuento + coalesce(o.envio, 0) or o.subtotal is distinct from tienda.subtotal_de(o.id))`,
  'nunca se devuelve más de lo que se cobró': 'select o.numero from tienda.pedidos o where tienda.cobrado(o.id) < 0',
  'una reserva con plata no vence sola': `select o.numero from tienda.pedidos o where o.estado = 'reservado' and tienda.cobrado(o.id) > 0 and o.vence_en <> 'infinity'`,
  'una reserva de la web sin plata siempre tiene plazo': `select o.numero from tienda.pedidos o where o.canal = 'web' and o.estado = 'reservado' and tienda.cobrado(o.id) <= 0 and o.vence_en = 'infinity'`,
  'ninguna venta con algo por cobrar o por devolver queda fuera de la lista': `
    select o.numero, tienda.saldo(o) as saldo from tienda.pedidos o where tienda.saldo(o) <> 0 and o.id not in (select v.id from tienda.v_abiertas v)`,
  'lo que pasa de unas ventas a otras sale de unas y entra en las otras, por el mismo monto, y son todas de la misma clienta': `
    select x.junto from tienda.pagos x join tienda.pedidos o on o.id = x.pedido_id where x.tipo in ('usado', 'aplicado') group by x.junto
    having count(distinct x.tipo) <> 2 or count(distinct x.pedido_id) <> count(*) or sum(x.neto) <> 0 or count(distinct o.ficha_id) > 1 or count(o.ficha_id) not in (0, count(*))`,
  'un pago por varias compras es de una sola clienta, con un solo medio y una sola fecha': `
    select x.junto from tienda.pagos x join tienda.pedidos o on o.id = x.pedido_id where x.junto is not null and x.tipo not in ('usado', 'aplicado') group by x.junto
    having count(*) < 2 or count(distinct x.pedido_id) <> count(*) or count(distinct o.ficha_id) > 1 or count(distinct x.medio_id) <> 1 or count(distinct x.fecha) <> 1`,
  // Quitar un pago mal cargado es lo único que la puede dejar así, además de lo que vino del sistema anterior. Queda a la vista entre las cuentas sin clienta.
  'lo que queda debiendo o a favor tiene nombre': `
    select o.numero from tienda.pedidos o where o.canal <> 'web' and o.ficha_id is null and tienda.saldo(o) <> 0 and not exists (select 1 from tienda.registro r where r.sobre = o.id and r.que in ('pago borrado', 'vino del sistema anterior'))`,
  'cada cierre de caja movió la diferencia y lo que se retiró, y nada más': `
    select c.id from tienda.cierres c where c.contado - c.retirado - c.esperado <> (select coalesce(sum(x.monto), 0) from tienda.caja x where x.cierre_id = c.id and x.medio_id = c.medio_id and x.fecha = c.fecha)`,
  'cada etiqueta es de su prenda, y la próxima no repite ninguna': `
    select t.codigo from tienda.talles t join tienda.prendas g on g.id = t.prenda_id join tienda.codigos c on c.codigo = g.codigo where t.codigo not like g.codigo || '-%' or split_part(t.codigo, '-', 3)::integer not between 1 and c.etiquetas`,
  'lo que está pago no queda como reserva': `select o.numero from tienda.pedidos o where o.estado = 'reservado' and tienda.cobrado(o.id) > 0 and tienda.saldo(o) <= 0`,
};

/** Devuelve las reglas que no se cumplen. Vacío: todo coincide. */
export async function noCoinciden(conexion: Conexion): Promise<Record<string, unknown[]>> {
  const mal: Record<string, unknown[]> = {};
  for (const [regla, sql] of Object.entries(REGLAS)) {
    const filas = await conexion.consultar(sql);
    if (filas.length) mal[regla] = filas.slice(0, 5);
  }
  return mal;
}
