-- La gestión: ventas de todos los canales, cobros, cambios, clientas, finanzas y caja.
-- Una venta mueve el stock, la plata y las finanzas en una sola operación: o se guarda todo o no se guarda nada.
-- Los candados van en el orden de siempre: intento, talles (por id), pedidos (por id).

------------------------------------------------------------ Sin hacerlo dos veces
-- La pantalla manda un `intento` distinto para cada operación. Si se corta internet y lo repite, contesta lo mismo que la primera vez.
-- Si al repetirlo dice otra cosa, no lo hace ni lo da por hecho: avisa que la anterior ya había entrado y cuál es.

create function tienda.ya_hecha(p jsonb) returns jsonb
language plpgsql set search_path = pg_catalog, pg_temp
as $$ declare h tienda.hechas; begin
  if p ->> 'intento' is null then perform tienda.falla('datos_incompletos'); end if;
  perform tienda.candado('intento:' || (p ->> 'intento'));
  select * into h from tienda.hechas x where x.intento = (p ->> 'intento')::uuid;
  if h.huella <> md5((p - 'intento')::text) then perform tienda.falla('ya_habia_entrado', h.resultado); end if;
  return h.resultado;
end $$;

create function tienda.hecha(p jsonb, v jsonb) returns jsonb
language sql set search_path = pg_catalog, pg_temp
as $$ insert into tienda.hechas (intento, huella, resultado, cuando) values ((p ->> 'intento')::uuid, md5((p - 'intento')::text), v, tienda.ahora()) returning resultado $$;

-- La fecha que eligió el equipo; hoy, si no eligió. Nunca una que todavía no llegó.
create function tienda.fecha_de(p jsonb) returns date
language plpgsql stable set search_path = pg_catalog, pg_temp
as $$ declare f date := coalesce(nullif(p ->> 'fecha', '')::date, tienda.hoy()); begin
  if f > tienda.hoy() or f < tienda.hoy() - 366 then perform tienda.falla('fecha_invalida'); end if;
  return f;
end $$;

-- El momento en que termina un día en Argentina.
create function tienda.fin_de(v_dia date) returns timestamptz
language sql immutable set search_path = pg_catalog, pg_temp
as $$ select (v_dia + 1)::timestamp at time zone interval '-03:00' $$;

----------------------------------------------------------------------- Clientas

create function tienda.ficha_clienta(f tienda.fichas) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('id', f.id, 'nombre', f.nombre, 'telefono', f.telefono, 'instagram', f.instagram, 'mail', f.mail, 'localidad', f.localidad,
  'talles', f.talles, 'notas', f.notas, 'aceptaDatos', f.acepta_datos,
  'compras', c.cuantas, 'comprado', c.comprado, 'ultima', c.ultima)
from (select count(*) as cuantas, coalesce(sum(o.subtotal - o.descuento), 0)::bigint as comprado, max(o.fecha) as ultima from tienda.pedidos o
  where o.ficha_id = f.id and o.estado in ('pagado', 'preparado', 'enviado', 'listo', 'entregado')) c $$;

create function tienda.panel_clientas(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  -- Va entera al teléfono: solo lo que hace falta para encontrarla. Lo demás está en su ficha.
  return (select coalesce(jsonb_agg(tienda.ficha_clienta(f) - '{mail,localidad,talles,notas,aceptaDatos}'::text[] || jsonb_build_object('debe', coalesce(s.debe, 0), 'aFavor', coalesce(s.a_favor, 0))
      order by lower(f.nombre), f.id), '[]')
    from tienda.fichas f left join tienda.v_saldos s on s.ficha_id = f.id);
end $$;

create function tienda.panel_clienta(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (select tienda.ficha_clienta(f) || jsonb_build_object('version', f.cambiada_en,
      'debe', coalesce(s.debe, 0), 'aFavor', coalesce(s.a_favor, 0),
      'web', tienda.cuenta_web_de(f),
      'ventas', (select coalesce(jsonb_agg(tienda.venta_json(o) order by o.creado_en desc), '[]') from tienda.pedidos o where o.ficha_id = f.id),
      'citas', (select coalesce(jsonb_agg(tienda.cita_interna(c) order by c.inicio), '[]') from tienda.citas c
        where f.telefono_corto <> '' and c.telefono_corto = f.telefono_corto and c.cancelada_en is null and tienda.dia(c.inicio) >= tienda.hoy()))
    from tienda.fichas f left join tienda.v_saldos s on s.ficha_id = f.id where f.id = (p ->> 'id')::uuid);
end $$;

create function tienda.guardar_clienta(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v uuid := (p ->> 'id')::uuid; otra tienda.fichas; f tienda.fichas;
  una_vez jsonb := p || jsonb_build_object('intento', p -> 'nueva'); hecho jsonb;
  v_telefono text := regexp_replace(coalesce(p ->> 'telefono', ''), '[^0-9]', '', 'g');
  v_mail text := lower(btrim(coalesce(p ->> 'mail', '')));
begin
  perform tienda.exigir_equipo();
  if btrim(coalesce(p ->> 'nombre', '')) = '' or length(v_telefono) > 15 then perform tienda.falla('datos_incompletos'); end if;
  if v is null and p ->> 'nueva' is not null then
    -- Si la respuesta se perdió y se manda de nuevo, es la misma clienta y no otra.
    hecho := tienda.ya_hecha(una_vez);
    if hecho is not null then return hecho; end if;
  end if;
  perform tienda.candado('fichas');
  select * into otra from tienda.fichas x where x.id is distinct from v
    and ((v_mail <> '' and x.mail = v_mail) or (x.telefono_corto <> '' and x.telefono_corto = tienda.telefono_corto(v_telefono))) limit 1;
  if found then perform tienda.falla('clienta_repetida', jsonb_build_object('id', otra.id, 'nombre', otra.nombre)); end if;
  if v is null then
    insert into tienda.fichas (id, nombre, telefono, instagram, mail, localidad, talles, notas, acepta_datos, creada_en, cambiada_en)
    values (coalesce((p ->> 'nueva')::uuid, gen_random_uuid()), btrim(p ->> 'nombre'), v_telefono, btrim(coalesce(p ->> 'instagram', '')), v_mail, btrim(coalesce(p ->> 'localidad', '')),
      btrim(coalesce(p ->> 'talles', '')), btrim(coalesce(p ->> 'notas', '')), coalesce((p ->> 'aceptaDatos')::boolean, false), tienda.ahora(), tienda.ahora()) returning * into f;
    perform tienda.anotar('clienta cargada', f.id);
  else
    select * into f from tienda.fichas x where x.id = v for update;
    if not found then perform tienda.falla('no_existe'); end if;
    if f.cambiada_en <> (p ->> 'version')::timestamptz then perform tienda.falla('cambio_en_el_medio'); end if;
    update tienda.fichas x set nombre = btrim(p ->> 'nombre'), telefono = v_telefono, instagram = btrim(coalesce(p ->> 'instagram', '')), mail = v_mail,
      localidad = btrim(coalesce(p ->> 'localidad', '')), talles = btrim(coalesce(p ->> 'talles', '')), notas = btrim(coalesce(p ->> 'notas', '')),
      acepta_datos = coalesce((p ->> 'aceptaDatos')::boolean, false), cambiada_en = tienda.ahora() where x.id = v;
    perform tienda.anotar('clienta cambiada', v);
  end if;
  hecho := jsonb_build_object('id', f.id);
  return case when v is null and p ->> 'nueva' is not null then tienda.hecha(una_vez, hecho) else hecho end;
end $$;

-- Si lo que vino de la web con este mail y este teléfono es de la clienta de esta ficha. Con otro mail es otra persona, aunque compartan el teléfono.
create function tienda.es_de(f tienda.fichas, v_mail text, v_telefono text) returns boolean
language sql immutable set search_path = pg_catalog, pg_temp
as $$ select case when f.mail <> '' and v_mail <> '' then f.mail = v_mail else f.telefono_corto <> '' and f.telefono_corto = tienda.telefono_corto(v_telefono) end $$;

-- Las ventas de una clienta: las de su ficha, y lo que hizo en la web con su mail o su teléfono y no llegó a ninguna ficha.
create function tienda.ventas_de(f tienda.fichas) returns uuid[]
language sql stable set search_path = pg_catalog, pg_temp
as $$ select array(select o.id from tienda.pedidos o where o.ficha_id = f.id or (o.ficha_id is null and tienda.es_de(f, o.mail, o.telefono))) $$;

-- Borra sus datos y deja las ventas, sin nombre. Con algo pendiente, primero hay que terminarlo.
-- También lo que no está en su ficha: lo que reservó en la web y no pagó, y sus arrepentimientos.
create function tienda.borrar_clienta(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare f tienda.fichas; suyos uuid[]; begin
  perform tienda.exigir_administradora();
  -- Las ventas se traban antes que las fichas, igual que al cobrar.
  select * into f from tienda.fichas x where x.id = (p ->> 'id')::uuid;
  if not found then perform tienda.falla('no_existe'); end if;
  suyos := tienda.ventas_de(f);
  perform 1 from tienda.pedidos o where o.id = any (suyos) order by o.id for update;
  perform tienda.candado('fichas');
  select * into f from tienda.fichas x where x.id = f.id for update;
  if not found then perform tienda.falla('no_existe'); end if;
  if exists (select 1 from tienda.citas c where f.telefono_corto <> '' and c.telefono_corto = f.telefono_corto and c.cancelada_en is null and c.inicio > tienda.ahora()) then
    perform tienda.falla('cita_pendiente');
  end if;
  suyos := tienda.ventas_de(f);
  if exists (select 1 from tienda.pedidos o where o.id = any (suyos) and (tienda.estado_de(o) in ('reservado', 'pagado', 'preparado', 'enviado', 'listo') or tienda.saldo(o) <> 0)) then
    perform tienda.falla('pedido_en_curso');
  end if;
  if exists (select 1 from tienda.arrepentimientos r where r.resuelto_en is null and tienda.es_de(f, r.mail, r.telefono)) then perform tienda.falla('arrepentimiento_pendiente'); end if;
  update tienda.pedidos set clienta_id = null, ficha_id = null, nombre = 'Clienta', mail = '', telefono = '', direccion = null, conexion = null, notas = '' where id = any (suyos);
  update tienda.arrepentimientos r set olvidar = true where tienda.es_de(f, r.mail, r.telefono);
  perform tienda.olvidar_arrepentimientos();
  update tienda.citas set nombre = 'Clienta', telefono = '', mensaje = '', notas = '', clienta_id = null, conexion = null where f.telefono_corto <> '' and telefono_corto = f.telefono_corto;
  delete from tienda.fichas where id = f.id;
  perform tienda.anotar('clienta borrada', f.id);
  return to_jsonb(true);
end $$;

-- La ficha de una venta que se está cargando: la que se eligió, la que ya tiene ese teléfono, o una nueva.
create function tienda.ficha_para(v uuid, datos jsonb) returns tienda.fichas
language plpgsql set search_path = pg_catalog, pg_temp
as $$ declare f tienda.fichas; v_telefono text := left(regexp_replace(coalesce(datos ->> 'telefono', ''), '[^0-9]', '', 'g'), 15); begin
  if v is not null then
    select * into f from tienda.fichas x where x.id = v;
    if not found then perform tienda.falla('no_existe'); end if;
  elsif btrim(coalesce(datos ->> 'nombre', '')) <> '' then
    perform tienda.candado('fichas');
    select * into f from tienda.fichas x where x.telefono_corto <> '' and x.telefono_corto = tienda.telefono_corto(v_telefono) limit 1;
    if not found then
      insert into tienda.fichas (nombre, telefono, instagram, acepta_datos, creada_en, cambiada_en)
      values (left(btrim(datos ->> 'nombre'), 120), v_telefono, left(btrim(coalesce(datos ->> 'instagram', '')), 40), coalesce((datos ->> 'aceptaDatos')::boolean, false), tienda.ahora(), tienda.ahora())
      returning * into f;
    end if;
  end if;
  return f;
end $$;

-- La ficha de una venta. Una compra de la web que todavía no se pagó no tiene: es la que coincide en el mail o en el teléfono, si hay.
create function tienda.ficha_de(o tienda.pedidos) returns uuid
language sql stable set search_path = pg_catalog, pg_temp
as $$ select coalesce(o.ficha_id, case when o.canal = 'web' and o.nombre <> '' then (
    select x.id from tienda.fichas x where (x.telefono_corto <> '' and x.telefono_corto = tienda.telefono_corto(o.telefono)) or (x.mail <> '' and x.mail = o.mail)
    order by (x.mail = o.mail) desc, x.creada_en limit 1) end) $$;

-- Una compra web, cuando se paga, va a la ficha de quien compró. A una ficha que ya existe no se le cambia nada: el mail y el teléfono de una compra no están verificados.
create function tienda.vincular_ficha(o tienda.pedidos) returns void
language plpgsql set search_path = pg_catalog, pg_temp
as $$ declare f uuid; begin
  if o.ficha_id is not null or o.canal <> 'web' or o.nombre = '' then return; end if;
  perform tienda.candado('fichas');
  f := tienda.ficha_de(o);
  if f is null then
    insert into tienda.fichas (nombre, telefono, mail, localidad, creada_en, cambiada_en)
    values (o.nombre, o.telefono, o.mail, left(coalesce(o.direccion ->> 'localidad', ''), 80), tienda.ahora(), tienda.ahora()) returning id into f;
  end if;
  update tienda.pedidos set ficha_id = f where id = o.id;
end $$;

------------------------------------------------------------------------- Ventas

-- Quién más tiene una prenda que esta venta no pudo tomar. Solo para el equipo.
create function tienda.quien_la_tiene(ids uuid[], esta uuid) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select coalesce(jsonb_agg(jsonb_build_object('prenda', g.nombre, 'talle', t.nombre,
    'ventas', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'numero', o.numero, 'nombre', o.nombre, 'canal', o.canal, 'estado', o.estado,
        'hasta', nullif(o.vence_en, 'infinity')) order by o.creado_en), '[]')
      from tienda.reservas r join tienda.pedidos o on o.id = r.pedido_id where r.talle_id = t.id and r.liberada_en is null and o.id <> esta)) order by g.nombre, t.orden), '[]')
from tienda.talles t join tienda.prendas g on g.id = t.prenda_id where t.id = any (ids) $$;

-- Suma de lo que se lleva. Vacía si alguna prenda todavía no tiene precio.
create function tienda.subtotal_de(pedido uuid) returns bigint
language sql stable set search_path = pg_catalog, pg_temp
as $$ select case when bool_or(l.precio is null) then null else coalesce(sum(l.precio), 0)::bigint end
from tienda.pedido_prendas l where l.pedido_id = pedido and l.devuelta_el is null $$;

create function tienda.sumar_pago(pedido uuid, v_tipo text, v_monto bigint, v_medio uuid, v_fecha date, v_detalle text, v_junto uuid default null) returns void
language plpgsql set search_path = pg_catalog, pg_temp
as $$ begin
  if v_monto is null or v_monto <= 0 then perform tienda.falla('datos_incompletos'); end if;
  if v_medio is null or not exists (select 1 from tienda.medios where id = v_medio) then perform tienda.falla('medio_no_disponible'); end if;
  insert into tienda.pagos (pedido_id, fecha, tipo, monto, medio_id, junto, detalle, quien, creado_en)
  values (pedido, v_fecha, v_tipo, v_monto, v_medio, v_junto, left(btrim(coalesce(v_detalle, '')), 200), cuentas.yo(), tienda.ahora());
end $$;

-- Lo que queda debiendo o a favor tiene que tener nombre: si no, después no se sabe a quién cobrarle ni de quién es la plata.
create function tienda.con_nombre(v uuid) returns void
language plpgsql stable set search_path = pg_catalog, pg_temp
as $$ begin
  if exists (select 1 from tienda.pedidos o where o.id = v and o.canal <> 'web' and o.ficha_id is null and tienda.saldo(o) <> 0) then perform tienda.falla('falta_clienta'); end if;
end $$;

-- Con lo que se cobró hasta ahora: si está todo, pasa a pagada; si hay una parte, la reserva deja de vencer. Con plata de por medio, nada se suelta solo.
create function tienda.poner_al_dia(v uuid, v_fecha date) returns void
language plpgsql set search_path = pg_catalog, pg_temp
as $$ declare o tienda.pedidos; pagado bigint; begin
  select * into o from tienda.pedidos where id = v;
  if o.estado <> 'reservado' then return; end if;
  pagado := tienda.cobrado(v);
  if o.total is not null and pagado >= o.total and (pagado > 0 or o.total = 0) then
    update tienda.pedidos set estado = 'pagado', pagado_en = tienda.ahora(), fecha = v_fecha, cambiado_en = tienda.ahora() where id = v returning * into o;
    if o.canal = 'web' then insert into tienda.avisos (tipo, pedido_id, creado_en) values ('pagado', v, tienda.ahora()); end if;
    perform tienda.vincular_ficha(o);
  elsif pagado > 0 then
    update tienda.pedidos set vence_en = 'infinity', vencia_en = coalesce(nullif(vence_en, 'infinity'), vencia_en), cambiado_en = tienda.ahora() where id = v;
    perform tienda.vincular_ficha(o);
  end if;
end $$;

-- Una venta que carga el equipo. `entrega`: 'llevada' (ya la tiene), 'retira' o 'envio'.
-- Sin cobrar todo y sin llevársela, es una reserva: con seña no vence; sin seña, vence al terminar el día de `hasta`.
-- `aFavor`: cuánto se paga con lo que la clienta tenía a favor en otras compras.
create function tienda.registrar_venta(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  o tienda.pedidos; f tienda.fichas; hecho jsonb; x record; ids uuid[]; ocupados uuid[];
  v_fecha date; v_hasta date := nullif(p ->> 'hasta', '')::date; v_vence timestamptz := tienda.fin_de(v_hasta);
  v_entrega text := p ->> 'entrega';
  v_subtotal bigint; v_descuento bigint := coalesce((p ->> 'descuento')::bigint, 0); v_envio bigint := 0; v_total bigint; v_cobrado bigint; v_estado text;
  v_ficha uuid := (p ->> 'ficha')::uuid; v_a_favor bigint := coalesce((p ->> 'aFavor')::bigint, 0);
begin
  perform tienda.exigir_equipo();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;

  v_fecha := tienda.fecha_de(p);
  if coalesce(p ->> 'canal', '') not in ('showroom', 'whatsapp', 'instagram', 'otro') or coalesce(v_entrega, '') not in ('llevada', 'retira', 'envio')
     or (v_hasta is not null and v_hasta < tienda.hoy()) or v_a_favor < 0 or (v_a_favor > 0 and v_ficha is null) then perform tienda.falla('datos_incompletos'); end if;
  ids := array(select (e.v ->> 'talle')::uuid from jsonb_array_elements(p -> 'lineas') as e (v));
  if cardinality(ids) not between 1 and 50 then perform tienda.falla('bolsa_vacia'); end if;
  if exists (select 1 from unnest(ids) as i where not exists (select 1 from tienda.talles t where t.id = i)) then perform tienda.falla('no_existe'); end if;
  if exists (select 1 from jsonb_array_elements(p -> 'lineas') as e (v) where coalesce((e.v ->> 'precio')::bigint, 0) <= 0) then perform tienda.falla('sin_precio'); end if;

  if v_entrega = 'envio' then v_envio := (p ->> 'envio')::bigint; end if;
  select sum((e.v ->> 'precio')::bigint) into v_subtotal from jsonb_array_elements(p -> 'lineas') as e (v);
  if v_descuento not between 0 and v_subtotal or v_envio < 0 then perform tienda.falla('descuento_de_mas'); end if;
  v_total := v_subtotal - v_descuento + coalesce(v_envio, 0);
  select v_a_favor + coalesce(sum((e.v ->> 'monto')::bigint), 0) into v_cobrado from jsonb_array_elements(coalesce(p -> 'pagos', '[]')) as e (v);
  if v_cobrado > v_total then perform tienda.falla('cobro_de_mas', to_jsonb(v_total)); end if;

  perform 1 from tienda.talles t where t.id = any (ids) order by t.id for update;
  if v_a_favor > 0 then
    perform 1 from tienda.pedidos y where y.id in (select v.id from tienda.v_pendientes v where v.ficha_id = v_ficha and v.saldo < 0
      union select r.pedido_id from tienda.reservas r where r.talle_id = any (ids) and r.liberada_en is null) order by y.id for update;
  end if;
  perform tienda.vencer(array(select r.pedido_id from tienda.reservas r where r.talle_id = any (ids) and r.liberada_en is null));

  f := tienda.ficha_para(v_ficha, nullif(p -> 'clienta', 'null'));
  v_estado := case when v_entrega = 'llevada' then 'entregado' when v_cobrado >= v_total then 'pagado' else 'reservado' end;
  insert into tienda.pedidos (intento, canal, ficha_id, estado, nombre, mail, telefono, entrega, direccion, subtotal, descuento, envio, total, envio_forma,
      vence_en, vencia_en, creado_en, pagado_en, cambiado_en, fecha, entregada_el, hubo_entrega, notas, quien)
  values ((p ->> 'intento')::uuid, p ->> 'canal', f.id, v_estado, coalesce(f.nombre, ''), coalesce(f.mail, ''), coalesce(f.telefono, ''),
      case v_entrega when 'envio' then 'coordinar' else 'retiro' end, case v_entrega when 'envio' then nullif(p -> 'direccion', 'null') end,
      v_subtotal, v_descuento, v_envio, v_total, left(btrim(coalesce(p ->> 'envioForma', '')), 60),
      case when v_cobrado = 0 then coalesce(v_vence, 'infinity') else 'infinity' end, case when v_cobrado > 0 then v_vence end,
      tienda.ahora(), case when v_cobrado >= v_total then tienda.ahora() end, tienda.ahora(), v_fecha, case v_entrega when 'llevada' then v_fecha end, v_entrega = 'llevada',
      left(btrim(coalesce(p ->> 'notas', '')), 1000), cuentas.yo())
  returning * into o;

  ocupados := tienda.tomar(ids, o.id);
  if cardinality(ocupados) > 0 then perform tienda.falla('ocupada', tienda.quien_la_tiene(ocupados, o.id)); end if;
  for x in select (e.v ->> 'talle')::uuid as talle, (e.v ->> 'precio')::bigint as precio from jsonb_array_elements(p -> 'lineas') with ordinality as e (v, i) order by e.i loop
    perform tienda.sumar_linea(o.id, x.talle, x.precio);
  end loop;
  for x in select (e.v ->> 'monto')::bigint as monto, (e.v ->> 'medio')::uuid as medio from jsonb_array_elements(coalesce(p -> 'pagos', '[]')) with ordinality as e (v, i) order by e.i loop
    perform tienda.sumar_pago(o.id, case when v_cobrado = v_total then 'total' else 'sena' end, x.monto, x.medio, v_fecha, '');
  end loop;
  if v_a_favor > 0 then perform tienda.pasar_a_favor(f.id, array[o.id], v_a_favor); end if;
  perform tienda.con_nombre(o.id);
  perform tienda.anotar(case v_estado when 'reservado' then 'reserva cargada' else 'venta cargada' end, o.id, jsonb_build_object('numero', o.numero, 'canal', o.canal, 'total', o.total));
  return tienda.hecha(p, jsonb_build_object('id', o.id, 'numero', o.numero));
end $$;

------------------------------------------------------------------------- Cobros

-- Lo cobrado que mostraba la pantalla (`visto`) tiene que ser lo que hay ahora: si no, la otra ya anotó este mismo pago, o lo sacó.
create function tienda.como_se_veia(v uuid, visto bigint) returns void
language plpgsql stable set search_path = pg_catalog, pg_temp
as $$ begin
  if visto <> tienda.cobrado(v) then perform tienda.falla('cambio_en_el_medio'); end if;
end $$;

-- Cobra una parte o, sin monto, todo lo que falta. Si la reserva ya venció, primero dice si la prenda sigue libre
-- (`vencido_libre`, y ahí se puede insistir con `igual`) o si ya la tomó otra (`vencido_ocupado`, y ahí la plata se puede anotar a favor de la clienta, con `a_favor`).
create function tienda.cobrar(v uuid, v_monto bigint, v_medio uuid, v_fecha date, v_detalle text, igual boolean, a_favor boolean, visto bigint, v_junto uuid default null) returns void
language plpgsql set search_path = pg_catalog, pg_temp
as $$
declare o tienda.pedidos; ids uuid[]; ocupados uuid[]; falta bigint; antes bigint; queda_a_favor boolean := false;
begin
  ids := array(select l.talle_id from tienda.pedido_prendas l where l.pedido_id = v and l.devuelta_el is null);
  perform 1 from tienda.talles t where t.id = any (ids) order by t.id for update;
  select * into o from tienda.pedidos where id = v for update;
  if not found then perform tienda.falla('no_existe'); end if;
  if o.estado = 'cancelado' or (v_monto is null and o.estado not in ('reservado', 'vencido')) then perform tienda.falla('paso_no_permitido'); end if;
  perform tienda.como_se_veia(v, visto);
  if tienda.estado_de(o) = 'vencido' then
    perform tienda.vencer(array(select r.pedido_id from tienda.reservas r where r.talle_id = any (ids) and r.liberada_en is null));
    ocupados := tienda.tomar(ids, o.id);
    queda_a_favor := cardinality(ocupados) > 0 and coalesce(a_favor, false) and v_monto is not null;
    if queda_a_favor then
      -- La venta sigue vencida: no se queda con ninguna prenda.
      delete from tienda.reservas where pedido_id = v and liberada_en is null;
    elsif cardinality(ocupados) > 0 then
      perform tienda.falla('vencido_ocupado', (select jsonb_agg(l.nombre) from tienda.pedido_prendas l where l.pedido_id = v and l.talle_id = any (ocupados)));
    elsif not coalesce(igual, false) then
      perform tienda.falla('vencido_libre');
    else
      update tienda.pedidos set estado = 'reservado', vencia_en = vence_en, vence_en = 'infinity' where id = v returning * into o;
    end if;
  end if;

  if o.total is null then
    -- En modo de prueba puede no haber precios: se marca pagado y no hay plata que anotar.
    if v_monto is not null then perform tienda.falla('sin_precio'); end if;
    update tienda.pedidos set estado = 'pagado', pagado_en = tienda.ahora(), fecha = v_fecha, cambiado_en = tienda.ahora() where id = v returning * into o;
    if o.canal = 'web' then insert into tienda.avisos (tipo, pedido_id, creado_en) values ('pagado', v, tienda.ahora()); end if;
    perform tienda.vincular_ficha(o);
  else
    antes := tienda.cobrado(v); falta := o.total - antes;
    if coalesce(v_monto, falta) > falta then perform tienda.falla('cobro_de_mas', to_jsonb(falta)); end if;
    v_monto := coalesce(v_monto, falta);
    if v_monto > 0 then
      perform tienda.sumar_pago(v, case when v_monto < falta then 'sena' when antes > 0 then 'saldo' else 'total' end, v_monto,
        coalesce(v_medio, (select m.id from tienda.medios m where m.web = o.pago)), v_fecha, v_detalle, v_junto);
    end if;
    if queda_a_favor then
      update tienda.pedidos set cambiado_en = tienda.ahora() where id = v returning * into o;
      perform tienda.vincular_ficha(o);
    else
      perform tienda.poner_al_dia(v, v_fecha);
    end if;
  end if;
  perform tienda.anotar('pago recibido', v, case when v_monto is not null then jsonb_build_object('monto', v_monto) end);
end $$;

-- El caso de todos los días en un pedido web: llegó la transferencia entera.
create function tienda.marcar_pagado(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  perform tienda.cobrar((p ->> 'id')::uuid, null, (p ->> 'medio')::uuid, tienda.fecha_de(p), '', (p ->> 'igual')::boolean, false, null);
  return to_jsonb(true);
end $$;

-- Un cobro por el monto que sea, o la plata que se devuelve cuando hay saldo a favor (`reintegro`). `cobrado` es lo que la pantalla mostraba como cobrado.
create function tienda.anotar_pago(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare hecho jsonb; v uuid := (p ->> 'id')::uuid; o tienda.pedidos; v_monto bigint := (p ->> 'monto')::bigint; begin
  perform tienda.exigir_equipo();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;
  if coalesce(v_monto, 0) <= 0 then perform tienda.falla('datos_incompletos'); end if;
  if coalesce((p ->> 'reintegro')::boolean, false) then
    select * into o from tienda.pedidos where id = v for update;
    if not found then perform tienda.falla('no_existe'); end if;
    perform tienda.como_se_veia(v, (p ->> 'cobrado')::bigint);
    if v_monto > -coalesce(tienda.saldo(o), 0) then perform tienda.falla('reintegro_de_mas', to_jsonb(greatest(0, -coalesce(tienda.saldo(o), 0)))); end if;
    perform tienda.sumar_pago(v, 'reintegro', v_monto, (p ->> 'medio')::uuid, tienda.fecha_de(p), p ->> 'detalle');
    update tienda.pedidos set cambiado_en = tienda.ahora() where id = v;
    perform tienda.anotar('plata devuelta', v, jsonb_build_object('monto', v_monto));
  else
    perform tienda.cobrar(v, v_monto, (p ->> 'medio')::uuid, tienda.fecha_de(p), p ->> 'detalle', (p ->> 'igual')::boolean, (p ->> 'aFavor')::boolean, (p ->> 'cobrado')::bigint);
  end if;
  return tienda.hecha(p, jsonb_build_object('saldo', (select tienda.saldo(x) from tienda.pedidos x where x.id = v)));
end $$;

-- Hasta cuándo vale una reserva a la que se le sacó un cobro. Con otra parte cobrada, no vence. Sin plata, vuelve el plazo que tenía,
-- y nunca queda menos que lo que dura una nueva: la clienta no tiene la culpa de que se haya cargado mal.
create function tienda.plazo_sin_cobro(o tienda.pedidos) returns timestamptz
language sql stable set search_path = pg_catalog, pg_temp
as $$ select case when tienda.cobrado(o.id) > 0 then 'infinity'
  when o.canal = 'web' then greatest(d.tenia, tienda.ahora() + make_interval(mins => tienda.minutos_de_reserva(o.pago)))
  when d.tenia is null then 'infinity' else greatest(d.tenia, tienda.fin_de(tienda.hoy())) end
from (select coalesce(nullif(o.vence_en, 'infinity'), o.vencia_en) as tenia) d $$;

-- Un cobro mal cargado se saca, y queda anotado. Si la venta deja de estar paga y no salió nada, vuelve a ser una reserva.
-- Si la clienta ya tiene una parte, sigue como está y figura en lo que falta cobrar. Si lo que se saca es una devolución, puede quedar paga de nuevo.
-- Lo que se anotó junto en varias ventas se saca de todas: un pago entró entero o no entró.
create function tienda.quitar_pago(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare v uuid := (p ->> 'id')::uuid; v_junto uuid; x tienda.pagos; o tienda.pedidos; reserva boolean; begin
  perform tienda.exigir_administradora();
  -- `id` es un pago, o lo que se anotó junto en varias ventas.
  v_junto := coalesce((select y.junto from tienda.pagos y where y.id = v), v);
  perform 1 from tienda.pedidos y where y.id in (select z.pedido_id from tienda.pagos z where z.id = v or z.junto = v_junto) order by y.id for update;
  for x in delete from tienda.pagos y where y.id = v or y.junto = v_junto returning y.* loop
    if x.pedido_id is not null then
      select * into o from tienda.pedidos y where y.id = x.pedido_id;
      if tienda.cobrado(o.id) < 0 then perform tienda.falla('primero_el_reintegro'); end if;
      reserva := o.estado = 'reservado' or (o.estado = 'pagado' and tienda.saldo(o) > 0 and not o.hubo_entrega);
      update tienda.pedidos set cambiado_en = tienda.ahora(), estado = case when reserva then 'reservado' else estado end,
        pagado_en = case when reserva then null else pagado_en end, vence_en = case when reserva then tienda.plazo_sin_cobro(o) else vence_en end,
        vencia_en = case when reserva then coalesce(nullif(o.vence_en, 'infinity'), o.vencia_en) else vencia_en end where id = o.id;
      -- El mail que avisa que llegó el pago, si todavía no salió, ya no sale.
      if reserva then delete from tienda.avisos where pedido_id = o.id and tipo = 'pagado' and enviado_en is null; end if;
      perform tienda.poner_al_dia(o.id, tienda.hoy());
    end if;
    perform tienda.anotar('pago borrado', coalesce(x.pedido_id, x.id), jsonb_build_object('tipo', x.tipo, 'monto', x.monto, 'fecha', x.fecha, 'detalle', x.detalle));
  end loop;
  if not found then perform tienda.falla('no_existe'); end if;
  return to_jsonb(true);
end $$;

------------------------------------------------------- Entregas, cambios y bajas

-- Entregar o mandar algo que todavía se debe se puede, pero hay que decirlo (`igual`).
create function tienda.avanzar_pedido(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare o tienda.pedidos; v uuid := (p ->> 'id')::uuid; v_hacia text := p ->> 'hacia';
begin
  perform tienda.exigir_equipo();
  if coalesce(v_hacia, '') not in ('preparado', 'enviado', 'listo', 'entregado') then perform tienda.falla('paso_no_permitido'); end if;
  select * into o from tienda.pedidos where id = v for update;
  if not found then perform tienda.falla('no_existe'); end if;
  if tienda.estado_de(o) = 'vencido' or not exists (select 1 from tienda.pasos s where s.desde = o.estado and s.hacia = v_hacia and s.entrega = o.entrega) then
    perform tienda.falla('paso_no_permitido');
  end if;
  if v_hacia in ('enviado', 'entregado') and o.estado <> 'enviado' and tienda.saldo(o) > 0 and not coalesce((p ->> 'igual')::boolean, false) then
    perform tienda.falla('con_saldo', to_jsonb(tienda.saldo(o)));
  end if;
  update tienda.pedidos set estado = v_hacia, cambiado_en = tienda.ahora(), hubo_entrega = hubo_entrega or v_hacia in ('enviado', 'entregado'), entregada_el = case v_hacia when 'entregado' then tienda.hoy() else entregada_el end,
    fecha = case o.estado when 'reservado' then tienda.hoy() else fecha end where id = v returning * into o;
  if o.canal = 'web' then
    if v_hacia in ('enviado', 'listo') then insert into tienda.avisos (tipo, pedido_id, creado_en) values (v_hacia, v, tienda.ahora()); end if;
    if v_hacia = 'entregado' then perform tienda.vincular_ficha(o); end if;
  end if;
  perform tienda.anotar('pedido ' || v_hacia, v);
  return to_jsonb(true);
end $$;

-- Una prenda que vuelve: se libera una unidad, y si tenía una falla se da de baja. Los talles ya tienen que estar trabados.
create function tienda.recibir_de_vuelta(l tienda.pedido_prendas, como text) returns void
language plpgsql set search_path = pg_catalog, pg_temp
as $$ begin
  if l.devuelta_el is not null then perform tienda.falla('ya_devuelta', to_jsonb(l.nombre)); end if;
  if coalesce(como, '') not in ('vuelve', 'falla') then perform tienda.falla('datos_incompletos'); end if;
  update tienda.pedido_prendas set devuelta_el = tienda.hoy(), devolucion = como where id = l.id;
  update tienda.reservas set liberada_en = tienda.ahora() where id = (select r.id from tienda.reservas r
    where r.pedido_id = l.pedido_id and r.talle_id = l.talle_id and r.liberada_en is null order by r.cupo desc limit 1);
  if como = 'falla' then update tienda.talles set unidades = unidades - 1 where id = l.talle_id; end if;
end $$;

-- Una que había vuelto con una falla se arregló y se puede vender de nuevo. Es la misma unidad, no otra que se compró: por eso no se suma a mano en el talle.
create function tienda.arreglar_falla(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare l tienda.pedido_prendas; begin
  perform tienda.exigir_equipo();
  select * into l from tienda.pedido_prendas x where x.id = (p ->> 'linea')::uuid and x.devolucion is not null;
  if l.talle_id is null then perform tienda.falla('no_existe'); end if;
  perform 1 from tienda.talles t where t.id = l.talle_id for update;
  update tienda.pedido_prendas set devolucion = 'vuelve' where id = l.id and devolucion = 'falla';
  -- Si la otra ya lo había anotado, no hay nada más que hacer.
  if found then
    update tienda.talles set unidades = unidades + 1 where id = l.talle_id;
    perform tienda.anotar('falla arreglada', l.prenda_id, jsonb_build_object('talle', l.talle, 'venta', l.pedido_id));
  end if;
  return to_jsonb(true);
end $$;

-- Cambio o devolución, en una sola operación: vuelve lo que devuelve, sale lo que se lleva y se arregla la diferencia.
-- `sale`: 'llevada' si se la lleva en el momento, 'envio' si hay que mandársela. `version`: la venta tal como se veía al hacer la cuenta.
create function tienda.cambiar_prendas(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  o tienda.pedidos; hecho jsonb; l tienda.pedido_prendas; x record; v uuid := (p ->> 'id')::uuid;
  nuevos uuid[]; devueltas uuid[]; ocupados uuid[]; antes bigint; valia bigint; v_estado text; falta bigint; v_fecha date;
begin
  perform tienda.exigir_equipo();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;
  v_fecha := tienda.hoy();
  devueltas := array(select (e.v ->> 'linea')::uuid from jsonb_array_elements(coalesce(p -> 'devueltas', '[]')) as e (v));
  nuevos := array(select (e.v ->> 'talle')::uuid from jsonb_array_elements(coalesce(p -> 'nuevas', '[]')) as e (v));
  if cardinality(devueltas) + cardinality(nuevos) = 0 then perform tienda.falla('datos_incompletos'); end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p -> 'nuevas', '[]')) as e (v) where coalesce((e.v ->> 'precio')::bigint, 0) <= 0) then perform tienda.falla('sin_precio'); end if;
  if (select count(*) from tienda.pedido_prendas y where y.pedido_id = v and y.id = any (devueltas)) <> cardinality(devueltas)
     or exists (select 1 from unnest(nuevos) as i where not exists (select 1 from tienda.talles t where t.id = i)) then perform tienda.falla('no_existe'); end if;

  perform 1 from tienda.talles t where t.id = any (nuevos) or t.id in (select y.talle_id from tienda.pedido_prendas y where y.pedido_id = v) order by t.id for update;
  perform tienda.vencer(array(select r.pedido_id from tienda.reservas r where r.talle_id = any (nuevos) and r.liberada_en is null));
  select * into o from tienda.pedidos where id = v for update;
  if tienda.estado_de(o) not in ('reservado', 'pagado', 'preparado', 'listo', 'entregado') then perform tienda.falla('paso_no_permitido'); end if;
  if o.cambiado_en <> (p ->> 'version')::timestamptz then perform tienda.falla('cambio_en_el_medio'); end if;

  antes := tienda.subtotal_de(v); valia := o.total;
  for x in select (e.v ->> 'linea')::uuid as linea, e.v ->> 'como' as como from jsonb_array_elements(coalesce(p -> 'devueltas', '[]')) as e (v) loop
    select * into l from tienda.pedido_prendas y where y.id = x.linea;
    perform tienda.recibir_de_vuelta(l, x.como);
  end loop;
  -- Devolver todo sin llevarse nada es cancelar la venta, y va por ahí.
  if cardinality(nuevos) = 0 and not exists (select 1 from tienda.pedido_prendas y where y.pedido_id = v and y.devuelta_el is null) then perform tienda.falla('devuelve_todo'); end if;
  ocupados := tienda.tomar(nuevos, v);
  if cardinality(ocupados) > 0 then perform tienda.falla('ocupada', tienda.quien_la_tiene(ocupados, v)); end if;
  for x in select (e.v ->> 'talle')::uuid as talle, (e.v ->> 'precio')::bigint as precio from jsonb_array_elements(coalesce(p -> 'nuevas', '[]')) with ordinality as e (v, i) order by e.i loop
    perform tienda.sumar_linea(v, x.talle, x.precio);
  end loop;

  v_estado := case when o.estado = 'entregado' and cardinality(nuevos) > 0 and p ->> 'sale' = 'envio' then 'pagado' else o.estado end;
  update tienda.pedidos y set subtotal = s.nuevo,
    -- Si lo que queda vale menos, el descuento baja en la misma proporción: se devuelve lo que de verdad se pagó por esa prenda.
    -- La misma cuenta está en app/dominio/venta.ts, para mostrarla antes de guardar (una prueba las compara).
    descuento = case when s.nuevo is null then 0 when s.nuevo >= coalesce(antes, 0) then y.descuento else round(y.descuento * s.nuevo::numeric / antes)::bigint end,
    estado = v_estado, cambiado_en = tienda.ahora(),
    -- La había venido a buscar y lo nuevo se lo mandamos: pasa a ser un envío, con el costo a arreglar.
    entrega = case when v_estado <> o.estado and y.entrega = 'retiro' then 'coordinar' else y.entrega end, envio = case when v_estado <> o.estado and y.entrega = 'retiro' then null else y.envio end,
    entregada_el = case when v_estado = 'pagado' and o.estado = 'entregado' then null when o.estado = 'entregado' and cardinality(nuevos) > 0 then v_fecha else y.entregada_el end
  from (select tienda.subtotal_de(v) as nuevo) s where y.id = v;
  update tienda.pedidos set total = subtotal - descuento + coalesce(envio, 0) where id = v returning * into o;

  falta := tienda.saldo(o);
  if nullif(p -> 'cobro', 'null') is not null then
    if (p -> 'cobro' ->> 'monto')::bigint > greatest(0, falta) then perform tienda.falla('cobro_de_mas', to_jsonb(greatest(0, falta))); end if;
    perform tienda.sumar_pago(v, case when (p -> 'cobro' ->> 'monto')::bigint = falta then 'saldo' else 'sena' end, (p -> 'cobro' ->> 'monto')::bigint, (p -> 'cobro' ->> 'medio')::uuid, v_fecha, 'Diferencia por cambio');
  elsif nullif(p -> 'reintegro', 'null') is not null then
    if (p -> 'reintegro' ->> 'monto')::bigint > greatest(0, -falta) then perform tienda.falla('reintegro_de_mas', to_jsonb(greatest(0, -falta))); end if;
    perform tienda.sumar_pago(v, 'reintegro', (p -> 'reintegro' ->> 'monto')::bigint, (p -> 'reintegro' ->> 'medio')::uuid, v_fecha, case when cardinality(nuevos) > 0 then 'Diferencia por cambio' else 'Devolución' end);
  end if;
  perform tienda.con_nombre(v);
  perform tienda.poner_al_dia(v, v_fecha);
  perform tienda.anotar(case when cardinality(nuevos) = 0 then 'devolución' when cardinality(devueltas) = 0 then 'prenda sumada' else 'cambio de prenda' end, v,
    jsonb_build_object('vuelven', cardinality(devueltas), 'salen', cardinality(nuevos), 'total', o.total, 'antes', jsonb_build_object('total', valia)));
  return tienda.hecha(p, jsonb_build_object('saldo', (select tienda.saldo(y) from tienda.pedidos y where y.id = v)));
end $$;

-- Se cancela la venta entera y las prendas vuelven una sola vez. Lo cobrado se devuelve (`reintegro`) o queda a favor de la clienta.
-- `fallas`: las que volvieron con una falla y no se pueden vender. `cobrado`: lo que la pantalla mostraba como cobrado.
create function tienda.cancelar_pedido(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare o tienda.pedidos; hecho jsonb; v uuid := (p ->> 'id')::uuid; l tienda.pedido_prendas; v_cobrado bigint;
begin
  perform tienda.exigir_equipo();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;
  perform 1 from tienda.talles t where t.id in (select x.talle_id from tienda.pedido_prendas x where x.pedido_id = v) order by t.id for update;
  select * into o from tienda.pedidos where id = v for update;
  if not found then perform tienda.falla('no_existe'); end if;
  if not exists (select 1 from tienda.pasos s where s.desde = o.estado and s.hacia = 'cancelado' and s.entrega = o.entrega) then perform tienda.falla('paso_no_permitido'); end if;
  perform tienda.como_se_veia(v, (p ->> 'cobrado')::bigint);
  for l in select x.* from tienda.pedido_prendas x where x.pedido_id = v and x.id in (select (e.v #>> '{}')::uuid from jsonb_array_elements(coalesce(p -> 'fallas', '[]')) as e (v)) loop
    perform tienda.recibir_de_vuelta(l, 'falla');
  end loop;
  update tienda.reservas set liberada_en = tienda.ahora() where pedido_id = v and liberada_en is null;
  update tienda.pedidos set estado = 'cancelado', cambiado_en = tienda.ahora() where id = v;
  v_cobrado := tienda.cobrado(v);
  if nullif(p -> 'reintegro', 'null') is not null then
    if (p -> 'reintegro' ->> 'monto')::bigint > v_cobrado then perform tienda.falla('reintegro_de_mas', to_jsonb(v_cobrado)); end if;
    perform tienda.sumar_pago(v, 'reintegro', (p -> 'reintegro' ->> 'monto')::bigint, (p -> 'reintegro' ->> 'medio')::uuid, tienda.hoy(), 'Venta cancelada');
  end if;
  perform tienda.con_nombre(v);
  perform tienda.anotar('pedido cancelado', v, case when v_cobrado > 0 then jsonb_build_object('cobrado', v_cobrado, 'devuelto', (p -> 'reintegro' ->> 'monto')::bigint) end);
  return tienda.hecha(p, jsonb_build_object('saldo', (select tienda.saldo(y) from tienda.pedidos y where y.id = v)));
end $$;

create function tienda.extender_reserva(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare hasta timestamptz; hecho jsonb; begin
  perform tienda.exigir_equipo();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;
  if (p ->> 'minutos')::integer not between 5 and 10080 then perform tienda.falla('datos_incompletos'); end if;
  update tienda.pedidos set vence_en = vence_en + make_interval(mins => (p ->> 'minutos')::integer), cambiado_en = tienda.ahora()
  where id = (p ->> 'id')::uuid and estado = 'reservado' and vence_en > tienda.ahora() returning vence_en into hasta;
  if hasta is null then perform tienda.falla('paso_no_permitido'); end if;
  perform tienda.anotar('reserva extendida', (p ->> 'id')::uuid, jsonb_build_object('hasta', nullif(hasta, 'infinity')));
  return tienda.hecha(p, jsonb_build_object('hasta', nullif(hasta, 'infinity')));
end $$;

-- Lo que se puede corregir de una venta sin tocar las prendas ni los cobros.
create function tienda.cambiar_venta(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare o tienda.pedidos; f tienda.fichas; v uuid := (p ->> 'id')::uuid; begin
  perform tienda.exigir_equipo();
  select * into o from tienda.pedidos where id = v for update;
  if not found then perform tienda.falla('no_existe'); end if;
  f := tienda.ficha_para((p ->> 'ficha')::uuid, nullif(p -> 'clienta', 'null'));
  if o.cambiado_en <> (p ->> 'version')::timestamptz then perform tienda.falla('cambio_en_el_medio'); end if;
  if tienda.estado_de(o) in ('vencido', 'cancelado') then perform tienda.falla('paso_no_permitido'); end if;
  -- Con un pago que la clienta hizo por varias ventas, o con lo que tenía a favor, la venta no pasa a otra: pagaría una por la otra.
  if f.id is distinct from o.ficha_id and exists (select 1 from tienda.pagos x where x.pedido_id = v and x.junto is not null) then perform tienda.falla('pago_compartido'); end if;
  if coalesce((p ->> 'descuento')::bigint, 0) not between 0 and coalesce(o.subtotal, 0) then perform tienda.falla('descuento_de_mas'); end if;
  if nullif(p ->> 'entregadaEl', '')::date > tienda.hoy() then perform tienda.falla('fecha_invalida'); end if;
  update tienda.pedidos set descuento = coalesce((p ->> 'descuento')::bigint, 0), envio = case entrega when 'retiro' then 0 else (p ->> 'envio')::bigint end, envio_forma = left(btrim(coalesce(p ->> 'envioForma', '')), 60),
    notas = left(btrim(coalesce(p ->> 'notas', '')), 1000), ficha_id = f.id,
    -- En una compra web, el nombre y el canal son los que puso la clienta.
    canal = case when canal = 'web' then canal else coalesce(p ->> 'canal', canal) end, fecha = case when canal = 'web' or p ->> 'fecha' is null then fecha else tienda.fecha_de(p) end,
    nombre = case when canal = 'web' then nombre else coalesce(f.nombre, '') end, telefono = case when canal = 'web' then telefono else coalesce(f.telefono, '') end,
    mail = case when canal = 'web' then mail else coalesce(f.mail, '') end,
    entregada_el = case when estado = 'entregado' then coalesce(nullif(p ->> 'entregadaEl', '')::date, entregada_el) else entregada_el end, cambiado_en = tienda.ahora()
  where id = v;
  update tienda.pedidos set total = subtotal - descuento + coalesce(envio, 0) where id = v;
  perform tienda.con_nombre(v);
  -- Si con esto quedó paga, la venta es de hoy, salvo que hayan escrito otra fecha.
  perform tienda.poner_al_dia(v, case when o.canal = 'web' then tienda.hoy() else tienda.fecha_de(p) end);
  perform tienda.anotar('venta corregida', v, jsonb_build_object('antes', jsonb_build_object('descuento', o.descuento, 'envio', o.envio, 'total', o.total)));
  return to_jsonb(true);
end $$;

--------------------------------------------------------- Lo que mira el equipo

-- Una venta en una lista.
create function tienda.venta_json(o tienda.pedidos) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select tienda.pedido_json(o) || jsonb_build_object('id', o.id, 'canal', o.canal, 'fecha', o.fecha, 'entregadaEl', o.entregada_el,
  'cambioHasta', case when o.estado = 'entregado' then o.entregada_el + a.cambio_dias end) from tienda.ajustes a $$;

-- Ventas en las que lo cobrado no es lo que valen. Sirve para no sacar la cuenta de todo el historial cada vez: la exacta la hace `saldo`.
create view tienda.v_abiertas as
select o.id from tienda.pedidos o
left join (select x.pedido_id, sum(x.neto) as cobrado from tienda.pagos x group by x.pedido_id) c on c.pedido_id = o.id
where case when o.estado in ('vencido', 'cancelado') then coalesce(c.cobrado, 0) <> 0 else o.estado = 'reservado' or o.total is distinct from coalesce(c.cobrado, 0) end;
revoke all on tienda.v_abiertas from public, tienda_publica, tienda_persona;

-- Lo que falta cobrar (más que cero) y lo que hay a favor de las clientas (menos que cero), venta por venta. De acá salen Hoy y las cuentas, para que digan lo mismo.
-- Una reserva de la web sin pagar no es una deuda: si no la paga, vence sola.
create view tienda.v_pendientes as
select o.id, o.ficha_id, o.fecha, o.creado_en, tienda.saldo(o) as saldo from tienda.v_abiertas v join tienda.pedidos o on o.id = v.id
where tienda.saldo(o) < 0 or (tienda.saldo(o) > 0 and (o.canal <> 'web' or o.estado <> 'reservado' or tienda.cobrado(o.id) > 0));
revoke all on tienda.v_pendientes from public, tienda_publica, tienda_persona;
-- Lo mismo, junto por clienta. Lo que debe y lo que tiene a favor van aparte: la plata no pasa sola de una venta a otra.
create view tienda.v_saldos as
select v.ficha_id, sum(greatest(v.saldo, 0))::bigint as debe, sum(greatest(-v.saldo, 0))::bigint as a_favor from tienda.v_pendientes v where v.ficha_id is not null group by v.ficha_id;
revoke all on tienda.v_saldos from public, tienda_publica, tienda_persona;

create function tienda.panel_pedidos(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ declare v_hoy date := tienda.hoy(); v_ver text := coalesce(p ->> 'ver', 'todas'); v_buscar text := replace(replace(btrim(coalesce(p ->> 'buscar', '')), '%', ''), '_', ''); begin
  perform tienda.exigir_equipo();
  return (select coalesce(jsonb_agg(x.j order by x.creado_en desc), '[]') from (
    select tienda.venta_json(o) as j, o.creado_en from tienda.pedidos o cross join tienda.ajustes a
    where case v_ver
        when 'reservas' then tienda.estado_de(o) = 'reservado'
        when 'preparar' then o.estado in ('pagado', 'preparado')
        when 'camino' then o.estado in ('enviado', 'listo')
        when 'deben' then o.id in (select v.id from tienda.v_abiertas v) and tienda.estado_de(o) not in ('vencido', 'cancelado') and tienda.saldo(o) > 0
        when 'cambio' then o.estado = 'entregado' and o.entregada_el + a.cambio_dias >= v_hoy
        when 'canceladas' then tienda.estado_de(o) in ('vencido', 'cancelado')
        else true end
      and (v_buscar = '' or o.numero::text = regexp_replace(v_buscar, '[^0-9]', '', 'g') or o.nombre ilike '%' || v_buscar || '%'
        or (length(regexp_replace(v_buscar, '[^0-9]', '', 'g')) >= 6 and o.telefono like '%' || regexp_replace(v_buscar, '[^0-9]', '', 'g') || '%')
        or exists (select 1 from tienda.pedido_prendas l where l.pedido_id = o.id and l.nombre ilike '%' || v_buscar || '%'))
      and (p ->> 'prenda' is null or exists (select 1 from tienda.pedido_prendas l where l.pedido_id = o.id and l.prenda_id = (p ->> 'prenda')::uuid))
    order by o.creado_en desc limit 200) x);
end $$;

create function tienda.panel_pedido(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (select tienda.venta_json(o) || jsonb_build_object('version', o.cambiado_en, 'mail', o.mail, 'telefono', o.telefono, 'direccion', o.direccion,
      'pagadoEn', o.pagado_en, 'envioForma', o.envio_forma, 'notas', o.notas, 'cobrado', tienda.cobrado(o.id), 'huboEntrega', o.hubo_entrega,
      'ficha', (select jsonb_build_object('id', f.id, 'nombre', f.nombre) from tienda.fichas f where f.id = o.ficha_id),
      'lineas', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'talleId', l.talle_id, 'prendaId', l.prenda_id, 'nombre', l.nombre, 'color', l.color, 'talle', l.talle,
          'precio', l.precio, 'foto', l.foto, 'devueltaEl', l.devuelta_el, 'devolucion', l.devolucion) order by l.orden), '[]') from tienda.pedido_prendas l where l.pedido_id = o.id),
      -- Lo que ella tiene a favor en sus otras compras.
      'aFavor', (select coalesce(-sum(s.saldo), 0) from tienda.v_pendientes s where s.ficha_id = tienda.ficha_de(o) and s.saldo < 0 and s.id <> o.id),
      'pagos', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'fecha', x.fecha, 'tipo', x.tipo, 'monto', x.monto, 'neto', x.neto, 'medio', m.nombre, 'detalle', x.detalle, 'quien', e.nombre,
          -- Las otras ventas en las que se anotó junto con esta.
          'con', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'numero', y.numero, 'monto', z.monto, 'dio', z.tipo = 'usado') order by y.fecha, y.numero), '[]') from tienda.pagos z join tienda.pedidos y on y.id = z.pedido_id where z.junto = x.junto and z.id <> x.id)
          ) order by x.creado_en, x.id), '[]')
        from tienda.pagos x left join tienda.medios m on m.id = x.medio_id left join tienda.equipo e on e.id = x.quien where x.pedido_id = o.id),
      'historia', (select coalesce(jsonb_agg(jsonb_build_object('cuando', r.cuando, 'que', r.que, 'quien', e.nombre) order by r.id desc), '[]')
        from tienda.registro r left join tienda.equipo e on e.id = r.quien where r.sobre = o.id))
    from tienda.pedidos o where o.id = (p ->> 'id')::uuid);
end $$;

-- Todo lo que se puede vender ahora, y quién tiene lo que está reservado. Va entero al teléfono, para buscar sin esperar.
create function tienda.panel_para_vender(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'codigo', g.codigo, 'modelo', g.modelo, 'nombre', g.nombre, 'color', g.color, 'tipo', g.tipo, 'precio', g.precio,
      'foto', coalesce((select tienda.foto_json(f) from tienda.fotos f where f.prenda_id = g.id order by f.orden, f.id limit 1), tienda.referencia_de(g.id)), 'talles', s.talles)
      order by g.creada_en desc, g.codigo desc, s.primero, g.id), '[]')
    from tienda.prendas g cross join lateral (
      select min(t.codigo) as primero, jsonb_agg(jsonb_build_object('id', t.id, 'codigo', t.codigo, 'nombre', t.nombre, 'libres', t.unidades - t.vendidas - t.reservadas,
          'reservas', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'numero', o.numero, 'nombre', o.nombre, 'canal', o.canal, 'estado', o.estado, 'hasta', nullif(o.vence_en, 'infinity')) order by o.creado_en), '[]')
            from tienda.reservas r join tienda.pedidos o on o.id = r.pedido_id where r.talle_id = t.id and r.liberada_en is null and tienda.estado_de(o) = 'reservado')) order by t.orden, t.id) as talles
      from tienda.v_talles t where t.prenda_id = g.id and t.unidades > t.vendidas) s
    where s.talles is not null);
end $$;

-- La pantalla de todos los días: qué hay que hacer y cómo viene el día.
create function tienda.panel_hoy(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ declare v_hoy date := tienda.hoy(); v_ahora timestamptz := tienda.ahora(); begin
  perform tienda.exigir_equipo();
  return (select jsonb_build_object(
      'reservado', count(*) filter (where o.estado = 'reservado' and o.vence_en > v_ahora),
      'pagado', count(*) filter (where o.estado = 'pagado'), 'preparado', count(*) filter (where o.estado = 'preparado'),
      'enCamino', count(*) filter (where o.estado in ('enviado', 'listo')),
      'vendido', coalesce(sum(o.subtotal - o.descuento) filter (where o.fecha = v_hoy and o.estado in ('pagado', 'preparado', 'enviado', 'listo', 'entregado')), 0)::bigint) from tienda.pedidos o)
    || jsonb_build_object('dia', v_hoy, 'ultimaCopia', (select a.ultima_copia from tienda.ajustes a), 'desde', tienda.desde(),
      'arrepentimientos', (select count(*) from tienda.arrepentimientos where resuelto_en is null),
      'publicadas', (select count(*) from tienda.prendas where estado = 'publicada'),
      -- Las que se vendieron sin haber pasado por la tienda ya no esperan nada.
      'borradores', (select count(*) from tienda.prendas g where g.estado = 'borrador' and not exists (
        select 1 from tienda.v_talles t where t.prenda_id = g.id having sum(t.vendidas) > 0 and sum(t.unidades - t.vendidas) = 0)),
      'ventas', (select coalesce(jsonb_agg(tienda.venta_json(o) order by o.cambiado_en desc), '[]') from tienda.pedidos o
        where o.fecha = v_hoy and o.estado in ('pagado', 'preparado', 'enviado', 'listo', 'entregado')),
      'porCobrar', (select coalesce(jsonb_agg(tienda.venta_json(o) order by o.fecha, o.creado_en), '[]') from tienda.v_pendientes v join tienda.pedidos o on o.id = v.id where v.saldo > 0),
      'citas', (select coalesce(jsonb_agg(tienda.cita_interna(c) order by c.inicio, c.lugar), '[]') from tienda.citas c where c.cancelada_en is null and tienda.dia(c.inicio) = v_hoy),
      'citasPorVenir', (select count(*) from tienda.citas c where c.cancelada_en is null and tienda.dia(c.inicio) > v_hoy),
      'aFavor', (select coalesce(jsonb_agg(tienda.venta_json(o) order by o.fecha, o.creado_en), '[]') from tienda.v_pendientes v join tienda.pedidos o on o.id = v.id where v.saldo < 0),
      'cambios', (select coalesce(jsonb_agg(tienda.venta_json(o) order by o.entregada_el, o.creado_en), '[]') from tienda.pedidos o, tienda.ajustes a
        where o.estado = 'entregado' and o.entregada_el + a.cambio_dias >= v_hoy));
end $$;

--------------------------------------------------------------- Finanzas y caja

-- Todo lo que mueve plata, en una sola lista: lo que entra suma, lo que sale resta. La caja es la suma de esto.
-- Lo que pasa de una venta a otra de la misma clienta no está: esa plata ya había entrado.
create view tienda.v_plata as
select x.id, x.fecha, x.creado_en, x.medio_id, x.tipo, x.neto as monto, x.detalle, ''::text as categoria, x.pedido_id, x.quien, x.creado_en as version from tienda.pagos x where x.medio_id is not null
union all select g.id, g.fecha, g.creado_en, g.medio_id, 'gasto', -g.monto, g.detalle, g.categoria, null, g.quien, g.cambiado_en from tienda.gastos g
union all select c.id, c.fecha, c.creado_en, c.medio_id, c.tipo, c.monto, c.nota, '', null, c.quien, c.creado_en from tienda.caja c;
revoke all on tienda.v_plata from public, tienda_publica, tienda_persona;

create function tienda.movimiento_json(x tienda.v_plata) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('id', x.id, 'fecha', x.fecha, 'tipo', x.tipo, 'monto', x.monto, 'detalle', x.detalle, 'categoria', x.categoria,
  'version', x.version, 'medioId', x.medio_id, 'medio', (select m.nombre from tienda.medios m where m.id = x.medio_id), 'quien', (select e.nombre from tienda.equipo e where e.id = x.quien),
  'venta', (select jsonb_build_object('id', o.id, 'numero', o.numero, 'nombre', o.nombre) from tienda.pedidos o where o.id = x.pedido_id)) $$;

create function tienda.panel_caja(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ declare v_hoy date := tienda.hoy(); begin
  perform tienda.exigir_administradora();
  return jsonb_build_object('dia', v_hoy,
    'medios', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'nombre', m.nombre, 'activo', m.activo, 'venia', s.venia, 'entro', s.entro, 'salio', s.salio, 'hay', s.hay) order by m.orden, m.nombre), '[]')
      from tienda.medios m cross join lateral (select
        coalesce(sum(x.monto) filter (where x.fecha < v_hoy), 0)::bigint as venia,
        coalesce(sum(x.monto) filter (where x.fecha = v_hoy and x.monto > 0), 0)::bigint as entro,
        coalesce(-sum(x.monto) filter (where x.fecha = v_hoy and x.monto < 0), 0)::bigint as salio,
        coalesce(sum(x.monto), 0)::bigint as hay from tienda.v_plata x where x.medio_id = m.id) s
      where m.activo or s.hay <> 0 or s.entro <> 0 or s.salio <> 0),
    'efectivo', (select m.id from tienda.medios m where m.web = 'efectivo'),
    'cierres', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'fecha', y.fecha, 'cuando', y.creado_en, 'esperado', y.esperado, 'contado', y.contado, 'retirado', y.retirado, 'nota', y.nota,
        'quien', (select e.nombre from tienda.equipo e where e.id = y.quien)) order by y.creado_en desc, y.id), '[]') from (select * from tienda.cierres x order by x.creado_en desc, x.id limit 12) y),
    'movimientos', (select coalesce(jsonb_agg(y.j order by y.fecha desc, y.creado_en desc, y.id), '[]') from (
      select tienda.movimiento_json(x) as j, x.fecha, x.creado_en, x.id from tienda.v_plata x order by x.fecha desc, x.creado_en desc, x.id limit least(500, coalesce((p ->> 'cuantos')::integer, 30))) y));
end $$;

-- Retiro, aporte o ajuste. En un ajuste se manda lo que se contó (`hay`) y la diferencia la saca la base.
-- `habia` es lo que decía la pantalla que tenía que haber: si mientras contaban entró una venta, el ajuste la borraría. Se avisa y se cuenta de nuevo.
create function tienda.mover_caja(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare hecho jsonb; v_monto bigint := (p ->> 'monto')::bigint; v_medio uuid := (p ->> 'medio')::uuid; ahora_hay bigint; begin
  perform tienda.exigir_administradora();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;
  if not exists (select 1 from tienda.medios where id = v_medio) then perform tienda.falla('medio_no_disponible'); end if;
  perform tienda.candado('caja');
  case p ->> 'tipo'
    when 'ajuste' then
      if (p ->> 'hay')::bigint is null then perform tienda.falla('datos_incompletos'); end if;
      select coalesce(sum(x.monto), 0)::bigint into ahora_hay from tienda.v_plata x where x.medio_id = v_medio;
      if (p ->> 'habia')::bigint <> ahora_hay then perform tienda.falla('caja_cambio', to_jsonb(ahora_hay)); end if;
      v_monto := (p ->> 'hay')::bigint - ahora_hay;
    when 'retiro' then v_monto := -v_monto;
    when 'aporte' then null;
    else perform tienda.falla('datos_incompletos');
  end case;
  if p ->> 'tipo' <> 'ajuste' and coalesce((p ->> 'monto')::bigint, 0) <= 0 then perform tienda.falla('datos_incompletos'); end if;
  if v_monto <> 0 then
    insert into tienda.caja (tipo, monto, medio_id, nota, quien, creado_en, fecha) values (p ->> 'tipo', v_monto, v_medio, left(btrim(coalesce(p ->> 'nota', '')), 200), cuentas.yo(), tienda.ahora(), tienda.fecha_de(p));
    perform tienda.anotar('caja: ' || (p ->> 'tipo'), null, jsonb_build_object('monto', v_monto, 'medio', v_medio));
  end if;
  return tienda.hecha(p, jsonb_build_object('monto', v_monto));
end $$;

-- Cerrar la caja: se cuenta el efectivo, la diferencia queda como un ajuste y lo que se saca, como un retiro. Nunca hace falta para vender.
create function tienda.cerrar_caja(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare hecho jsonb; v_medio uuid; ahora_hay bigint; c tienda.cierres; v_contado bigint := (p ->> 'hay')::bigint; v_retiro bigint := coalesce((p ->> 'retiro')::bigint, 0); begin
  perform tienda.exigir_administradora();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;
  if v_contado is null or v_contado < 0 or v_retiro < 0 then perform tienda.falla('datos_incompletos'); end if;
  if v_retiro > v_contado then perform tienda.falla('retiro_de_mas', to_jsonb(v_contado)); end if;
  select m.id into strict v_medio from tienda.medios m where m.web = 'efectivo';
  perform tienda.candado('caja');
  select coalesce(sum(x.monto), 0)::bigint into ahora_hay from tienda.v_plata x where x.medio_id = v_medio;
  if (p ->> 'habia')::bigint is distinct from ahora_hay then perform tienda.falla('caja_cambio', to_jsonb(ahora_hay)); end if;
  insert into tienda.cierres (fecha, medio_id, esperado, contado, retirado, nota, quien, creado_en)
  values (tienda.hoy(), v_medio, ahora_hay, v_contado, v_retiro, left(btrim(coalesce(p ->> 'nota', '')), 200), cuentas.yo(), tienda.ahora()) returning * into c;
  insert into tienda.caja (tipo, monto, medio_id, nota, cierre_id, quien, creado_en, fecha)
  select x.tipo, x.monto, v_medio, 'Cierre de caja', c.id, cuentas.yo(), c.creado_en, c.fecha from (values ('ajuste', v_contado - ahora_hay), ('retiro', -v_retiro)) x (tipo, monto) where x.monto <> 0;
  perform tienda.anotar('caja cerrada', c.id, jsonb_build_object('esperado', ahora_hay, 'contado', v_contado, 'retirado', v_retiro));
  return tienda.hecha(p, jsonb_build_object('diferencia', v_contado - ahora_hay, 'queda', v_contado - v_retiro));
end $$;

-- Que nadie corrija ni borre un gasto que la otra ya cambió. Lo deja trabado hasta terminar.
create function tienda.gasto_como_se_veia(p jsonb) returns void
language plpgsql set search_path = pg_catalog, pg_temp
as $$ declare g tienda.gastos; begin
  select * into g from tienda.gastos x where x.id = (p ->> 'id')::uuid for update;
  if not found then perform tienda.falla('no_existe'); end if;
  if g.cambiado_en <> (p ->> 'version')::timestamptz then perform tienda.falla('cambio_en_el_medio'); end if;
end $$;

create function tienda.guardar_gasto(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare hecho jsonb; g tienda.gastos; v_fecha date; begin
  perform tienda.exigir_administradora();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;
  v_fecha := tienda.fecha_de(p);
  if coalesce((p ->> 'monto')::bigint, 0) <= 0 or btrim(coalesce(p ->> 'detalle', '')) = '' then perform tienda.falla('datos_incompletos'); end if;
  if not exists (select 1 from tienda.medios where id = (p ->> 'medio')::uuid) then perform tienda.falla('medio_no_disponible'); end if;
  if p ->> 'id' is null then
    insert into tienda.gastos (fecha, categoria, detalle, monto, medio_id, quien, creado_en)
    values (v_fecha, btrim(coalesce(p ->> 'categoria', '')), btrim(p ->> 'detalle'), (p ->> 'monto')::bigint, (p ->> 'medio')::uuid, cuentas.yo(), tienda.ahora()) returning * into g;
  else
    perform tienda.gasto_como_se_veia(p);
    update tienda.gastos set cambiado_en = tienda.ahora(), fecha = v_fecha, categoria = btrim(coalesce(p ->> 'categoria', '')), detalle = btrim(p ->> 'detalle'), monto = (p ->> 'monto')::bigint, medio_id = (p ->> 'medio')::uuid
    where id = (p ->> 'id')::uuid returning * into g;
  end if;
  perform tienda.anotar(case when p ->> 'id' is null then 'gasto cargado' else 'gasto cambiado' end, g.id, jsonb_build_object('monto', g.monto, 'detalle', g.detalle));
  return tienda.hecha(p, jsonb_build_object('id', g.id));
end $$;

create function tienda.borrar_gasto(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare g tienda.gastos; begin
  perform tienda.exigir_administradora();
  perform tienda.gasto_como_se_veia(p);
  delete from tienda.gastos where id = (p ->> 'id')::uuid returning * into g;
  perform tienda.anotar('gasto borrado', g.id, jsonb_build_object('monto', g.monto, 'detalle', g.detalle, 'fecha', g.fecha));
  return to_jsonb(true);
end $$;

-- Plata que entra y no es de una venta. Se saca con `quitar_pago`.
create function tienda.guardar_ingreso(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare hecho jsonb; begin
  perform tienda.exigir_administradora();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;
  if btrim(coalesce(p ->> 'detalle', '')) = '' then perform tienda.falla('datos_incompletos'); end if;
  perform tienda.sumar_pago(null, 'otro', (p ->> 'monto')::bigint, (p ->> 'medio')::uuid, tienda.fecha_de(p), p ->> 'detalle');
  perform tienda.anotar('ingreso cargado', null, jsonb_build_object('monto', (p ->> 'monto')::bigint, 'detalle', p ->> 'detalle'));
  return tienda.hecha(p, to_jsonb(true));
end $$;

-- El resultado mira la plata que entró y salió. El margen compara el precio de lo vendido con lo que costó.
-- Si al venderla todavía no tenía el costo cargado, vale el que se le haya puesto después.
create function tienda.panel_finanzas(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ declare desde date := ((p ->> 'mes') || '-01')::date; hasta date; begin
  perform tienda.exigir_administradora();
  hasta := (desde + interval '1 month')::date;
  return (select jsonb_build_object('mes', to_char(desde, 'YYYY-MM'),
      'ingresos', coalesce(sum(x.monto) filter (where x.tipo <> 'gasto'), 0)::bigint, 'otros', coalesce(sum(x.monto) filter (where x.tipo = 'otro'), 0)::bigint,
      'gastos', coalesce(-sum(x.monto) filter (where x.tipo = 'gasto'), 0)::bigint)
      from tienda.v_plata x where x.fecha >= desde and x.fecha < hasta and x.tipo not in ('retiro', 'aporte', 'ajuste'))
    || (select jsonb_build_object('vendido', coalesce(sum(o.subtotal - o.descuento), 0)::bigint, 'ventas', count(*), 'prendas', coalesce(sum(l.cuantas), 0)::integer,
        'costo', coalesce(sum(l.costo), 0)::bigint, 'sinCosto', coalesce(sum(l.sin_costo), 0)::integer)
      from tienda.pedidos o cross join lateral (select count(*) as cuantas, sum(coalesce(y.costo, g.costo)) as costo, count(*) filter (where coalesce(y.costo, g.costo) is null) as sin_costo
        from tienda.pedido_prendas y left join tienda.prendas g on g.id = y.prenda_id where y.pedido_id = o.id and y.devuelta_el is null) l
      where o.fecha >= desde and o.fecha < hasta and o.estado in ('pagado', 'preparado', 'enviado', 'listo', 'entregado'))
    || jsonb_build_object(
      'categorias', (select coalesce(jsonb_agg(jsonb_build_object('nombre', c.categoria, 'monto', c.monto) order by c.monto desc, c.categoria), '[]') from (
        select g.categoria, sum(g.monto)::bigint as monto from tienda.gastos g where g.fecha >= desde and g.fecha < hasta group by g.categoria) c),
      'anio', (select jsonb_agg(jsonb_build_object('mes', to_char(m.desde, 'YYYY-MM'), 'ingresos', s.ingresos, 'gastos', s.gastos) order by m.desde)
        from (select (date_trunc('year', desde) + make_interval(months => n))::date as desde from generate_series(0, 11) as n) m cross join lateral (
          select coalesce(sum(x.monto) filter (where x.tipo <> 'gasto'), 0)::bigint as ingresos, coalesce(-sum(x.monto) filter (where x.tipo = 'gasto'), 0)::bigint as gastos
          from tienda.v_plata x where x.fecha >= m.desde and x.fecha < (m.desde + interval '1 month')::date and x.tipo not in ('retiro', 'aporte', 'ajuste')) s),
      'movimientos', (select coalesce(jsonb_agg(tienda.movimiento_json(x) order by x.fecha desc, x.creado_en desc, x.id), '[]') from tienda.v_plata x
        where x.fecha >= desde and x.fecha < hasta and x.tipo not in ('retiro', 'aporte', 'ajuste')));
end $$;

-- Lo invertido en prendas, viaje por viaje. Las cuentas que salen de acá (cuánto falta recuperar) están en app/dominio/finanzas.ts.
create function tienda.panel_inversion(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_administradora();
  return (select coalesce(jsonb_agg(to_jsonb(z) || jsonb_build_object('viaje', v.j) order by v.j ->> 'fecha' desc nulls last, v.j ->> 'nombre'), '[]') from (
    select g.viaje_id as viaje, count(*)::integer as prendas, sum(u.unidades)::integer as unidades, sum(u.libres)::integer as libres, sum(u.reservadas)::integer as reservadas, sum(u.vendidas)::integer as vendidas,
      coalesce(sum(g.costo * u.unidades), 0)::bigint as invertido, coalesce(sum(u.unidades) filter (where g.costo is null), 0)::integer as "sinCosto",
      coalesce(sum(g.precio * u.unidades), 0)::bigint as "aPrecio", coalesce(sum(u.unidades) filter (where g.precio is not null), 0)::integer as "conPrecio",
      coalesce(sum(g.costo * u.libres), 0)::bigint as "stockACosto", coalesce(sum(g.precio * u.libres), 0)::bigint as "stockAPrecio", coalesce(sum(u.libres) filter (where g.precio is not null), 0)::integer as "libresConPrecio",
      coalesce(sum(n.vendido), 0)::bigint as recuperado, coalesce(sum(n.reservado), 0)::bigint as reservado
    from tienda.prendas g
    cross join lateral (select coalesce(sum(t.unidades), 0) + (select count(*) from tienda.pedido_prendas y where y.prenda_id = g.id and y.devolucion = 'falla') as unidades,
        coalesce(sum(t.unidades - t.vendidas - t.reservadas), 0) as libres, coalesce(sum(t.reservadas), 0) as reservadas, coalesce(sum(t.vendidas), 0) as vendidas
      from tienda.v_talles t where t.prenda_id = g.id) u
    cross join lateral (select sum(y.neto) filter (where y.estado <> 'reservado') as vendido, sum(y.neto) filter (where y.estado = 'reservado') as reservado from (
        select tienda.estado_de(o) as estado, round(l.precio * greatest(0, o.subtotal - o.descuento)::numeric / nullif(o.subtotal, 0)) as neto
        from tienda.pedido_prendas l join tienda.pedidos o on o.id = l.pedido_id where l.prenda_id = g.id and l.devuelta_el is null) y where y.estado not in ('vencido', 'cancelado')) n
    group by g.viaje_id) z cross join lateral (select tienda.viaje_json(z.viaje) as j) v);
end $$;

----------------------------------------------------------------------- Exportar
-- Cada fila es una lista en el orden de los títulos, que están en app/dominio/exportar.ts.
-- Lo que se baja sale de la tienda y ya no se puede cuidar desde acá: por eso queda anotado quién lo bajó y cuándo.

create function tienda.panel_exportar(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_administradora();
  perform tienda.anotar('planilla bajada', null, jsonb_build_object('cual', p ->> 'que'));
  return coalesce(case p ->> 'que'
    when 'stock' then (select jsonb_agg(jsonb_build_array(coalesce(t.codigo, g.codigo), g.nombre, g.tipo, g.color, t.nombre, g.estado, coalesce(t.unidades - t.vendidas - t.reservadas, 0), coalesce(t.reservadas, 0), coalesce(t.vendidas, 0),
        g.precio, g.costo, g.proveedor, v.nombre, v.fecha, g.notas) order by g.codigo, t.codigo, g.id) from tienda.prendas g left join tienda.v_talles t on t.prenda_id = g.id left join tienda.viajes v on v.id = g.viaje_id)
    when 'ventas' then (select jsonb_agg(jsonb_build_array(o.numero, o.fecha, o.canal, tienda.estado_de(o), o.nombre, o.telefono, o.subtotal, o.descuento, o.envio, o.total, tienda.cobrado(o.id), tienda.saldo(o),
        o.envio_forma, o.entregada_el, o.notas) order by o.numero) from tienda.pedidos o)
    when 'prendas' then (select jsonb_agg(jsonb_build_array(o.numero, o.fecha, tienda.estado_de(o), coalesce(t.codigo, g.codigo), l.nombre, l.color, l.talle, l.precio, coalesce(l.costo, g.costo), l.devuelta_el, l.devolucion) order by o.numero, l.orden)
      from tienda.pedido_prendas l join tienda.pedidos o on o.id = l.pedido_id left join tienda.prendas g on g.id = l.prenda_id left join tienda.talles t on t.id = l.talle_id)
    when 'clientas' then (select jsonb_agg(jsonb_build_array(f.nombre, f.telefono, f.instagram, f.mail, f.localidad, f.talles, f.acepta_datos, c.j -> 'compras', c.j -> 'comprado', coalesce(s.debe, 0), coalesce(s.a_favor, 0), c.j -> 'ultima', f.notas) order by lower(f.nombre))
      from tienda.fichas f left join tienda.v_saldos s on s.ficha_id = f.id cross join lateral (select tienda.ficha_clienta(f) as j) c)
    when 'cobros' then (select jsonb_agg(jsonb_build_array(x.fecha, x.tipo, o.numero, o.nombre, x.neto, m.nombre, x.detalle) order by x.fecha, x.creado_en)
      from tienda.pagos x left join tienda.medios m on m.id = x.medio_id left join tienda.pedidos o on o.id = x.pedido_id)
    when 'gastos' then (select jsonb_agg(jsonb_build_array(g.fecha, g.categoria, g.detalle, g.monto, m.nombre) order by g.fecha, g.creado_en) from tienda.gastos g join tienda.medios m on m.id = g.medio_id)
    when 'caja' then (select jsonb_agg(jsonb_build_array(c.fecha, c.tipo, c.monto, m.nombre, c.nota) order by c.fecha, c.creado_en) from tienda.caja c join tienda.medios m on m.id = c.medio_id)
  end, '[]');
end $$;
