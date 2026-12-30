-- Las cuentas de las clientas (R27): qué debe cada una, qué tiene a favor y de qué ventas sale. Y quiénes crearon su cuenta en la tienda (R28).
-- No hay un saldo guardado en ningún lado: siempre sale de las ventas y de los pagos, que son los mismos que mira Hoy.

---------------------------------------------------------------- Lo que se mueve

-- Pasa a esas ventas lo que la clienta tiene a favor en otras, de la más vieja a la más nueva. No mueve la caja: esa plata ya había entrado.
-- Deja un renglón en cada venta que da y uno en cada una que recibe, anotados juntos: se hizo de una vez y se deshace de una vez.
-- Las ventas ya tienen que estar trabadas. Si no alcanza, es que cambió mientras lo miraban.
create function tienda.pasar_a_favor(v_ficha uuid, recibe uuid[], v_monto bigint) returns void
language plpgsql set search_path = pg_catalog, pg_temp
as $$ declare x record; cuanto bigint; resta bigint := v_monto; v_junto uuid := gen_random_uuid(); begin
  for x in select v.id, -v.saldo as hay from tienda.v_pendientes v where v.ficha_id = v_ficha and v.saldo < 0 and v.id <> all (recibe) order by v.fecha, v.creado_en, v.id loop
    exit when resta = 0;
    cuanto := least(resta, x.hay); resta := resta - cuanto;
    insert into tienda.pagos (pedido_id, fecha, tipo, monto, junto, quien, creado_en) values (x.id, tienda.hoy(), 'usado', cuanto, v_junto, cuentas.yo(), tienda.ahora());
    update tienda.pedidos set cambiado_en = tienda.ahora() where id = x.id;
    perform tienda.anotar('saldo a favor usado en otra venta', x.id, jsonb_build_object('monto', cuanto, 'junto', v_junto));
  end loop;
  if resta > 0 then perform tienda.falla('cambio_en_el_medio'); end if;
  resta := v_monto;
  for x in select o.id, tienda.saldo(o) as falta from unnest(recibe) with ordinality as u (id, n) join tienda.pedidos o on o.id = u.id order by u.n loop
    exit when resta = 0;
    cuanto := least(resta, x.falta); resta := resta - cuanto;
    insert into tienda.pagos (pedido_id, fecha, tipo, monto, junto, quien, creado_en) values (x.id, tienda.hoy(), 'aplicado', cuanto, v_junto, cuentas.yo(), tienda.ahora());
    update tienda.pedidos set cambiado_en = tienda.ahora() where id = x.id;
    perform tienda.anotar('pago con saldo a favor', x.id, jsonb_build_object('monto', cuanto, 'junto', v_junto));
    perform tienda.poner_al_dia(x.id, tienda.hoy());
  end loop;
end $$;

-- Traba lo que se va a tocar, en el orden de siempre: los talles de las que pueden cambiar de estado y después las ventas.
create function tienda.trabar_ventas(deben uuid[], tienen uuid[]) returns void
language plpgsql set search_path = pg_catalog, pg_temp
as $$ begin
  perform 1 from tienda.talles t where t.id in (select l.talle_id from tienda.pedido_prendas l where l.pedido_id = any (deben) and l.devuelta_el is null) order by t.id for update;
  perform 1 from tienda.pedidos o where o.id = any (deben || tienen) order by o.id for update;
end $$;

-- Las ventas de una clienta que deben (`signo` 1) o tienen a favor (-1), de la más vieja a la más nueva.
create function tienda.pendientes_de(v_ficha uuid, signo integer) returns uuid[]
language sql stable set search_path = pg_catalog, pg_temp
as $$ select array(select v.id from tienda.v_pendientes v where v.ficha_id = v_ficha and sign(v.saldo) = signo order by v.fecha, v.creado_en, v.id) $$;

-- Un pago a cuenta: cubre lo que debe desde la compra más vieja. `debe` es lo que mostraba la pantalla.
-- La misma cuenta está en app/dominio/cuenta.ts, para mostrar a qué va antes de guardar (una prueba las compara).
create function tienda.cobrar_cuenta(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare hecho jsonb; f uuid := (p ->> 'ficha')::uuid; resta bigint := (p ->> 'monto')::bigint; deben uuid[]; debe bigint; v uuid; cuanto bigint; v_junto uuid; v_fecha date;
begin
  perform tienda.exigir_equipo();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;
  v_fecha := tienda.fecha_de(p);
  if coalesce(resta, 0) <= 0 then perform tienda.falla('datos_incompletos'); end if;
  deben := tienda.pendientes_de(f, 1);
  perform tienda.trabar_ventas(deben, '{}');
  select coalesce(sum(x.saldo), 0) into debe from tienda.v_pendientes x where x.ficha_id = f and x.saldo > 0;
  if deben <> tienda.pendientes_de(f, 1) or debe is distinct from (p ->> 'debe')::bigint then perform tienda.falla('cambio_en_el_medio'); end if;
  if resta > debe then perform tienda.falla('cobro_de_mas', to_jsonb(debe)); end if;
  foreach v in array deben loop
    exit when resta = 0;
    cuanto := least(resta, (select tienda.saldo(o) from tienda.pedidos o where o.id = v));
    -- Si va a más de una, queda anotado que es un solo pago.
    if v_junto is null and cuanto < resta then v_junto := gen_random_uuid(); end if;
    perform tienda.cobrar(v, cuanto, (p ->> 'medio')::uuid, v_fecha, p ->> 'detalle', false, false, null, v_junto);
    resta := resta - cuanto;
  end loop;
  return tienda.hecha(p, to_jsonb(true));
end $$;

-- Lo que tiene a favor se usa en lo que debe: en una venta (`venta`) o en toda su cuenta (`ficha`), desde la más vieja. `debe` y `aFavor` son lo que mostraba la pantalla.
create function tienda.usar_a_favor(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare hecho jsonb; una uuid := (p ->> 'venta')::uuid; f uuid := (p ->> 'ficha')::uuid; deben uuid[]; tienen uuid[]; debe bigint; hay bigint;
begin
  perform tienda.exigir_equipo();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;
  if una is not null then select tienda.ficha_de(o) into f from tienda.pedidos o where o.id = una; end if;
  deben := case when una is null then tienda.pendientes_de(f, 1) else array[una] end;
  tienen := tienda.pendientes_de(f, -1);
  perform tienda.trabar_ventas(deben, tienen);
  -- Ya trabadas, se mira de nuevo: tiene que ser lo mismo que mostraba la pantalla.
  select coalesce(sum(tienda.saldo(o)), 0) into debe from tienda.pedidos o where o.id = any (deben) and tienda.estado_de(o) not in ('vencido', 'cancelado');
  select coalesce(-sum(x.saldo), 0) into hay from tienda.v_pendientes x where x.ficha_id = f and x.saldo < 0;
  if (una is null and deben <> tienda.pendientes_de(f, 1)) or tienen <> tienda.pendientes_de(f, -1) or debe <= 0 or hay <= 0
     or debe is distinct from (p ->> 'debe')::bigint or hay is distinct from (p ->> 'aFavor')::bigint then perform tienda.falla('cambio_en_el_medio'); end if;
  -- Una compra de la web sin pagar todavía no estaba en su ficha.
  update tienda.pedidos set ficha_id = f where id = una and ficha_id is null;
  perform tienda.pasar_a_favor(f, deben, least(debe, hay));
  return tienda.hecha(p, to_jsonb(true));
end $$;

---------------------------------------------------------------- Lo que se mira

-- Las clientas que deben y las que tienen algo a favor. Quien tiene de las dos cosas está en las dos listas. `sinClienta`: ventas viejas sin nombre.
create function tienda.panel_cuentas(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (with a as materialized (select * from tienda.v_pendientes),
    c as (select sign(a.saldo) as signo, f.nombre, min(a.fecha) as desde, jsonb_build_object('id', f.id, 'nombre', f.nombre, 'monto', abs(sum(a.saldo)), 'compras', count(*), 'desde', min(a.fecha)) as j
      from a join tienda.fichas f on f.id = a.ficha_id group by f.id, sign(a.saldo))
    select jsonb_build_object(
      'deben', (select coalesce(jsonb_agg(c.j order by c.desde, c.nombre), '[]') from c where c.signo > 0),
      'aFavor', (select coalesce(jsonb_agg(c.j order by c.desde, c.nombre), '[]') from c where c.signo < 0),
      'sinClienta', (select coalesce(jsonb_agg(tienda.venta_json(o) order by o.fecha, o.creado_en), '[]') from a join tienda.pedidos o on o.id = a.id where a.ficha_id is null)));
end $$;

-- Todo lo que pasó en la cuenta de una clienta, de lo último a lo primero. `mueve`: cuánto más debe (o menos, si resta). `queda`: cómo estaba la cuenta después de eso.
-- El total de una venta cambia con un cambio de prendas o una corrección. Cada vez se anota lo que valía antes: de ahí sale la diferencia de cada una, y la suma da siempre lo que vale ahora.
create function tienda.movimientos_de(v_ficha uuid) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$
with suyas as (
  select o.id, o.numero, o.creado_en, o.fecha, o.total, tienda.estado_de(o) as estado, coalesce((select max(r.cuando) from tienda.registro r where r.sobre = o.id and r.que = 'pedido cancelado'),
      case when o.estado <> 'cancelado' then nullif(o.vence_en, 'infinity') end, o.cambiado_en) as baja,
    (select count(*) from tienda.pedido_prendas l where l.pedido_id = o.id) - (select coalesce(sum((r.datos ->> 'salen')::integer), 0) from tienda.registro r where r.sobre = o.id and r.datos ? 'salen') as al_principio
  from tienda.pedidos o where o.ficha_id = v_ficha and o.total is not null
    and (o.id in (select s.id from tienda.v_pendientes s) or exists (select 1 from tienda.pagos x where x.pedido_id = o.id))),
cambios as (
  select s.id, r.id as cual, r.cuando, r.que, (r.datos -> 'antes' ->> 'total')::bigint as antes, lead((r.datos -> 'antes' ->> 'total')::bigint, 1, s.total) over (partition by s.id order by r.id) as despues,
    row_number() over (partition by s.id order by r.id) as n
  from suyas s join tienda.registro r on r.sobre = s.id where r.datos -> 'antes' ->> 'total' is not null),
todo as (
  select 'c' || s.id as id, least(tienda.dia(s.creado_en), s.fecha) as fecha, s.creado_en as cuando, 0 as orden,
    -- La fecha de una venta es la del día en que se concretó: si es otro, lo que hizo primero fue reservar.
    case when s.estado in ('reservado', 'vencido') or s.fecha > tienda.dia(s.creado_en) then 'reserva' else 'compra' end as tipo, coalesce(c.antes, s.total) as mueve, coalesce(c.antes, s.total) as importe,
    jsonb_build_array(jsonb_build_object('id', s.id, 'numero', s.numero)) as ventas,
    (select string_agg(l.nombre, ', ' order by l.orden) from (select y.nombre, y.orden from tienda.pedido_prendas y where y.pedido_id = s.id order by y.orden limit greatest(1, s.al_principio)) l) as detalle, null as medio, null::uuid as quien, s.numero
  from suyas s left join cambios c on c.id = s.id and c.n = 1
  union all
  select 'r' || c.cual, tienda.dia(c.cuando), c.cuando, 1, case c.que when 'venta corregida' then 'correccion' else 'cambio' end, c.despues - c.antes, abs(c.despues - c.antes),
    jsonb_build_array(jsonb_build_object('id', s.id, 'numero', s.numero)), null, null, null, s.numero
  from cambios c join suyas s on s.id = c.id where c.despues <> c.antes
  union all
  select 'b' || s.id, tienda.dia(s.baja), s.baja, 1, s.estado, -s.total, s.total, jsonb_build_array(jsonb_build_object('id', s.id, 'numero', s.numero)), null, null, null, s.numero
  from suyas s where s.estado in ('vencido', 'cancelado')
  union all
  select 'p' || coalesce(x.junto, x.id), max(x.fecha), max(x.creado_en), 2, case when min(x.tipo) in ('usado', 'aplicado') then 'uso' when min(x.tipo) = 'reintegro' then 'devolucion' else 'pago' end, -sum(x.neto)::bigint,
    sum(x.monto) filter (where x.tipo <> 'usado')::bigint,
    -- En lo que pasó de unas ventas a otras, primero las que dieron.
    jsonb_agg(jsonb_build_object('id', s.id, 'numero', s.numero, 'monto', x.monto, 'dio', x.tipo = 'usado') order by x.tipo <> 'usado', s.fecha, s.numero), max(x.detalle), max(m.nombre), (array_agg(x.quien))[1],
    max(s.numero) filter (where x.tipo <> 'usado')
  from tienda.pagos x join suyas s on s.id = x.pedido_id left join tienda.medios m on m.id = x.medio_id group by coalesce(x.junto, x.id))
select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'fecha', t.fecha, 'tipo', t.tipo, 'mueve', t.mueve, 'importe', t.importe, 'queda', t.queda, 'ventas', t.ventas, 'detalle', coalesce(t.detalle, ''), 'medio', t.medio, 'quien', e.nombre)
    order by t.fecha desc, t.cuando desc, t.orden desc, t.numero desc, t.id desc), '[]')
from (select y.*, sum(y.mueve) over (order by y.fecha, y.cuando, y.orden, y.numero, y.id rows unbounded preceding)::bigint as queda from todo y) t left join tienda.equipo e on e.id = t.quien $$;

create function tienda.panel_cuenta(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (select jsonb_build_object('id', f.id, 'nombre', f.nombre, 'telefono', f.telefono,
      'ventas', (select coalesce(jsonb_agg(tienda.venta_json(o) order by v.fecha, v.creado_en, v.id), '[]') from tienda.v_pendientes v join tienda.pedidos o on o.id = v.id where v.ficha_id = f.id),
      'movimientos', tienda.movimientos_de(f.id))
    from tienda.fichas f where f.id = (p ->> 'id')::uuid);
end $$;

------------------------------------------------------- Las cuentas de la tienda

-- Solo las que confirmaron su mail: sin confirmar, esa dirección puede ser de otra persona. Las del equipo no son clientas.
create view tienda.v_cuentas_web as
select u.id, lower(u.mail) as mail, u.confirmada_en as desde from cuentas.personas u
where u.confirmada_en is not null and not exists (select 1 from tienda.equipo e where e.id = u.id);
revoke all on tienda.v_cuentas_web from public, tienda_publica, tienda_persona;

-- La cuenta con la que entra a la tienda la clienta de una ficha, si tiene.
create function tienda.cuenta_web_de(f tienda.fichas) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('mail', w.mail, 'desde', tienda.dia(w.desde)) from tienda.v_cuentas_web w
where (w.mail = f.mail or exists (select 1 from tienda.pedidos o where o.ficha_id = f.id and (o.clienta_id = w.id or o.mail = w.mail))) and f.id = any (tienda.fichas_de_cuenta(w.id, w.mail))
order by w.mail = f.mail desc, w.desde limit 1 $$;

-- Quiénes tienen cuenta, la más nueva primero. La contraseña no está acá ni la puede ver nadie: se guarda de una forma que no se puede leer.
create function tienda.panel_cuentas_web(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'mail', w.mail, 'nombre', coalesce(nullif(c.nombre, ''), ''), 'telefono', coalesce(c.telefono, ''), 'desde', tienda.dia(w.desde),
      'pedidos', (select count(*) from tienda.pedidos o where o.clienta_id = w.id), 'ficha', coalesce((select f.id from tienda.fichas f where f.mail = w.mail and f.mail <> '' limit 1), (tienda.fichas_de_cuenta(w.id, w.mail))[1])) order by w.desde desc, w.id), '[]')
    from tienda.v_cuentas_web w left join tienda.clientas c on c.id = w.id);
end $$;
