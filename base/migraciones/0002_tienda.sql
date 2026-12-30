-- Lo que usa la tienda pública y la cuenta de cada clienta.
-- Todas reciben un jsonb y devuelven un jsonb.

------------------------------------------------------------------------ Lectura

-- Unidades tomadas de cada talle. Una reserva vencida ya cuenta como libre,
-- aunque la limpieza todavía no haya corrido.
create view tienda.v_talles as
select t.*,
  count(r.id) filter (where p.estado <> 'reservado')::integer as vendidas,
  count(r.id) filter (where p.estado = 'reservado' and p.vence_en > tienda.ahora())::integer as reservadas
from tienda.talles t
left join tienda.reservas r on r.talle_id = t.id and r.liberada_en is null
left join tienda.pedidos p on p.id = r.pedido_id
group by t.id;
revoke all on tienda.v_talles from public, tienda_publica, tienda_persona;

create function tienda.foto_json(f tienda.fotos) returns jsonb
language sql immutable set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('id', f.id, 'clave', f.clave, 'formato', f.formato, 'ancho', f.ancho,
  'alto', f.alto, 'anchos', to_jsonb(f.anchos), 'alternativo', f.alternativo,
  'focoX', f.foco_x, 'focoY', f.foco_y, 'plano', f.plano) $$;

create function tienda.prenda_json(g tienda.prendas) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object(
  'id', g.id, 'slug', g.slug, 'nombre', g.nombre, 'descripcion', g.descripcion, 'tipo', g.tipo,
  'color', g.color, 'precio', g.precio, 'estado', g.estado, 'publicadaEn', g.publicada_en,
  -- Pieza única: entró una sola, contando los otros colores del mismo modelo. Si hay más colores pero de este entró una, es la única en este color.
  'unica', coalesce((select sum(t.unidades) from tienda.talles t join tienda.prendas m on m.id = t.prenda_id where m.modelo = g.modelo) = 1, false),
  'unicaEnSuColor', coalesce((select sum(t.unidades) from tienda.talles t where t.prenda_id = g.id) = 1, false),
  'fotos', coalesce((select jsonb_agg(tienda.foto_json(f) order by f.orden, f.id)
    from tienda.fotos f where f.prenda_id = g.id), '[]'),
  -- De cada talle se publica cuántos quedan (cuatro quiere decir cuatro o más) y si alguien tiene uno reservado. Cuántos entraron y cuántos se vendieron, no.
  'talles', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'nombre', t.nombre, 'medidas', t.medidas,
      'libres', least(4, greatest(0, t.unidades - t.vendidas - t.reservadas)), 'reservada', t.reservadas > 0) order by t.orden, t.id)
    from tienda.v_talles t where t.prenda_id = g.id), '[]')) $$;

create function tienda.ajustes_publicos(p jsonb default '{}') returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object(
  'modoPrueba', a.modo_prueba, 'abierta', a.abierta, 'reservaMinutos', a.reserva_minutos,
  'reservaEfectivoMinutos', a.reserva_efectivo_minutos, 'maxPrendas', a.max_prendas,
  'transferencia', a.transferencia_activa, 'efectivo', a.efectivo_activo,
  'retiro', a.retiro_activo, 'retiroDireccion', a.retiro_direccion, 'retiroHorario', a.retiro_horario,
  'coordinar', a.coordinar_activo, 'whatsapp', a.whatsapp, 'instagram', a.instagram,
  'cambiosTexto', a.cambios_texto, 'atencionArea', a.atencion_area,
  'atencionHorario', a.atencion_horario, 'atencionMail', a.atencion_mail,
  -- Si el equipo cargó cuánto dura una cita y algún horario, la tienda las ofrece.
  'citas', exists (select 1 from tienda.agenda g where g.minutos is not null
    and (exists (select 1 from tienda.agenda_semana) or exists (select 1 from tienda.agenda_dias d where d.desde is not null and d.dia >= tienda.hoy()))),
  'zonas', case when a.zonas_activas then coalesce((select jsonb_agg(jsonb_build_object(
      'id', z.id, 'nombre', z.nombre, 'precio', z.precio, 'plazo', z.plazo) order by z.orden, z.nombre)
    from tienda.zonas z where z.activa), '[]') else '[]' end)
from tienda.ajustes a $$;

-- Publicadas a las que todavía les queda algo sin vender.
create function tienda.catalogo(p jsonb default '{}') returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select coalesce(jsonb_agg(tienda.prenda_json(g) order by g.publicada_en desc, g.id), '[]')
from tienda.prendas g
where g.estado = 'publicada'
  and exists (select 1 from tienda.v_talles t where t.prenda_id = g.id and t.unidades > t.vendidas) $$;

-- Los colores que se cargaron juntos van en el orden de sus etiquetas.
create function tienda.primera_etiqueta(prenda uuid) returns text
language sql stable set search_path = pg_catalog, pg_temp
as $$ select min(t.codigo) from tienda.talles t where t.prenda_id = prenda $$;

-- La ficha sigue abriendo aunque la prenda se haya vendido o sacado: los enlaces compartidos no se rompen.
create function tienda.ficha(p jsonb) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select tienda.prenda_json(g) || jsonb_build_object('combina', coalesce((
    select jsonb_agg(tienda.prenda_json(c) order by k.orden, c.id)
    from tienda.combina k join tienda.prendas c on c.id = k.con_id
    where k.prenda_id = g.id and c.estado = 'publicada'
      and exists (select 1 from tienda.v_talles t where t.prenda_id = c.id and t.unidades > t.vendidas)), '[]'),
  -- Los otros colores del mismo modelo que todavía se pueden comprar.
  'colores', coalesce((
    select jsonb_agg(tienda.prenda_json(c) order by c.creada_en, tienda.primera_etiqueta(c.id), c.id)
    from tienda.prendas c where c.modelo = g.modelo and c.id <> g.id and c.estado = 'publicada'
      and exists (select 1 from tienda.v_talles t where t.prenda_id = c.id and t.unidades > t.vendidas)), '[]'))
from tienda.prendas g
where g.slug = p ->> 'slug' and g.estado in ('publicada', 'retirada') $$;

-- Quien escanea una etiqueta con su teléfono llega a la página de esa prenda. Si ese talle ya no existe, o si se escribió el código solo, a la primera que lo lleve. Vacío: no está en la tienda.
create function tienda.por_codigo(p jsonb) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ with esta as (select t.prenda_id from tienda.talles t where t.codigo = p ->> 'codigo')
select to_jsonb(g.slug) from tienda.prendas g
where g.estado in ('publicada', 'retirada') and case when exists (select 1 from esta) then g.id = (select e.prenda_id from esta e) else g.codigo = substring(p ->> 'codigo' from '^[A-Z]+-[0-9]+') end
order by g.estado = 'retirada', g.creada_en, tienda.primera_etiqueta(g.id), g.id limit 1 $$;

-- Lo que hay en la bolsa, con el precio y la disponibilidad de este momento.
create function tienda.lineas(p jsonb) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select coalesce(jsonb_agg(jsonb_build_object('talleId', t.id, 'prenda', tienda.prenda_json(g))), '[]')
from tienda.talles t join tienda.prendas g on g.id = t.prenda_id
where g.estado = 'publicada'
  and t.id in (select (e.v #>> '{}')::uuid from jsonb_array_elements(p -> 'talles') as e (v)) $$;

-- Lo que se cobró de una venta, menos lo que se devolvió.
create function tienda.cobrado(pedido uuid) returns bigint
language sql stable set search_path = pg_catalog, pg_temp
as $$ select coalesce(sum(x.neto), 0)::bigint from tienda.pagos x where x.pedido_id = pedido $$;

create function tienda.estado_de(o tienda.pedidos) returns text
language sql stable set search_path = pg_catalog, pg_temp
as $$ select case when o.estado = 'reservado' and o.vence_en <= tienda.ahora() then 'vencido' else o.estado end $$;

-- Lo que falta cobrar. Negativo: hay plata a favor de la clienta. Vacío: todavía no tiene precio.
create function tienda.saldo(o tienda.pedidos) returns bigint
language sql stable set search_path = pg_catalog, pg_temp
as $$ select case when tienda.estado_de(o) in ('vencido', 'cancelado') then 0 else o.total end - tienda.cobrado(o.id) $$;

-- Lo que puede ver la clienta de su pedido. Lo interno se suma aparte, en el panel.
create function tienda.pedido_json(o tienda.pedidos) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object(
  'numero', o.numero, 'codigo', o.codigo, 'estado', tienda.estado_de(o),
  'nombre', o.nombre, 'entrega', o.entrega, 'zona', o.zona, 'pago', o.pago,
  'subtotal', o.subtotal, 'descuento', o.descuento, 'envio', o.envio, 'total', o.total, 'saldo', tienda.saldo(o),
  'venceEn', nullif(o.vence_en, 'infinity'), 'creadoEn', o.creado_en, 'conCuenta', o.clienta_id is not null,
  'prendas', (select coalesce(jsonb_agg(jsonb_build_object('nombre', l.nombre, 'color', l.color, 'talle', l.talle,
      'precio', l.precio, 'foto', l.foto, 'slug', g.slug, 'devuelta', l.devuelta_el is not null) order by l.orden), '[]')
    from tienda.pedido_prendas l left join tienda.prendas g on g.id = l.prenda_id and g.estado = 'publicada'
    where l.pedido_id = o.id)) $$;

-- `mail` es el de la cuenta que lo mira, si entró: dice si el pedido se hizo con ese mismo.
create function tienda.ver_pedido(p jsonb) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select tienda.pedido_json(o) || jsonb_build_object('mismoMail', coalesce(o.mail = lower(p ->> 'mail'), false))
from tienda.pedidos o where o.codigo = p ->> 'codigo' and o.canal = 'web' $$;

------------------------------------------------------------------------- Compra
-- Orden de los candados, igual en todas las funciones para que no se traben entre sí:
-- intento, conexión, persona, talles (por id), pedidos (por id).

create function tienda.candado(que text) returns void
language sql set search_path = pg_catalog, pg_temp
as $$ select pg_advisory_xact_lock(hashtextextended(que, 0)) $$;

create function tienda.anotar(accion text, id uuid, extra jsonb default null) returns void
language sql set search_path = pg_catalog, pg_temp
as $$ insert into tienda.registro (cuando, quien, que, sobre, datos)
  values (tienda.ahora(), cuentas.yo(), accion, id, extra) $$;

-- Vence los pedidos sin pagar y libera sus prendas. Los talles ya tienen que estar trabados.
create function tienda.vencer(ids uuid[]) returns integer
language plpgsql set search_path = pg_catalog, pg_temp
as $$ declare vencidos uuid[]; begin
  select array_agg(x.id) into vencidos from (
    select o.id from tienda.pedidos o
    where o.id = any (ids) and o.estado = 'reservado' and o.vence_en <= tienda.ahora()
    order by o.id for update) x;
  if vencidos is null then return 0; end if;
  update tienda.pedidos set estado = 'vencido', cambiado_en = tienda.ahora() where id = any (vencidos);
  update tienda.reservas set liberada_en = tienda.ahora() where pedido_id = any (vencidos) and liberada_en is null;
  perform tienda.anotar('reserva vencida', v) from unnest(vencidos) as v;
  return cardinality(vencidos);
end $$;

-- Toma una unidad por cada talle de la lista; si uno está dos veces, dos. Devuelve los que no se pudieron tomar.
create function tienda.tomar(ids uuid[], pedido uuid) returns uuid[]
language plpgsql set search_path = pg_catalog, pg_temp
as $$ declare t record; libre integer; ocupados uuid[] := '{}'; begin
  for t in select x.id, x.unidades from unnest(ids) as i join tienda.talles x on x.id = i order by x.id loop
    select min(n) into libre from generate_series(1, t.unidades) as n
    where (select count(*) from tienda.reservas r where r.talle_id = t.id and r.liberada_en is null) < t.unidades
      and not exists (select 1 from tienda.reservas r where r.talle_id = t.id and r.cupo = n and r.liberada_en is null);
    if libre is null then
      ocupados := ocupados || t.id;
    else
      insert into tienda.reservas (talle_id, cupo, pedido_id, creada_en) values (t.id, libre, pedido, tienda.ahora());
    end if;
  end loop;
  return ocupados;
end $$;

-- Copia la prenda al pedido, como está en este momento. Sin precio, va el de la prenda.
create function tienda.sumar_linea(pedido uuid, talle uuid, v_precio bigint) returns void
language sql set search_path = pg_catalog, pg_temp
as $$ insert into tienda.pedido_prendas (pedido_id, prenda_id, talle_id, nombre, color, talle, precio, costo, foto, orden)
  select pedido, g.id, t.id, g.nombre, g.color, t.nombre, coalesce(v_precio, g.precio), g.costo,
    (select tienda.foto_json(f) from tienda.fotos f where f.prenda_id = g.id order by f.orden, f.id limit 1),
    (select coalesce(max(l.orden), 0) + 1 from tienda.pedido_prendas l where l.pedido_id = pedido)
  from tienda.talles t join tienda.prendas g on g.id = t.prenda_id where t.id = talle $$;

-- Cuánto dura una reserva sin pagar, según cómo va a pagar.
create function tienda.minutos_de_reserva(v_pago text) returns integer
language sql stable set search_path = pg_catalog, pg_temp
as $$ select case when v_pago = 'efectivo' then coalesce(a.reserva_efectivo_minutos, a.reserva_minutos) else a.reserva_minutos end from tienda.ajustes a $$;

create function tienda.crear_pedido(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  a tienda.ajustes;
  z tienda.zonas;
  o tienda.pedidos;
  ids uuid[];
  v_intento uuid := (p ->> 'intento')::uuid;
  v_nombre text := btrim(coalesce(p ->> 'nombre', ''));
  v_mail text := lower(btrim(coalesce(p ->> 'mail', '')));
  v_telefono text := regexp_replace(coalesce(p ->> 'telefono', ''), '[^0-9]', '', 'g');
  v_entrega text := p ->> 'entrega';
  v_pago text := p ->> 'pago';
  v_conexion text := nullif(p ->> 'conexion', '');
  v_clienta uuid := (p ->> 'clienta')::uuid;
  v_direccion jsonb := nullif(p -> 'direccion', 'null');
  v_subtotal bigint; v_envio bigint := 0; v_total bigint; sin_precio integer;
  ocupados uuid[]; encontrados integer; tomadas integer; del_dia integer; sin_pagar integer; tope integer;
begin
  if v_entrega = 'retiro' then v_direccion := null; end if;
  ids := array(select distinct (e.v #>> '{}')::uuid from jsonb_array_elements(p -> 'talles') as e (v) order by 1);
  perform tienda.candado('intento:' || v_intento);
  select * into o from tienda.pedidos where intento = v_intento;
  -- Ya se había guardado y la respuesta no llegó. Si en el medio cambió algo, hay que decírselo: el pedido es el primero.
  -- Una bolsa vacía no es un cambio: la vació ese mismo pedido, al verlo en otra pestaña.
  if found then
    ocupados := array(select l.talle_id from tienda.pedido_prendas l where l.pedido_id = o.id order by 1);
    return jsonb_build_object('numero', o.numero, 'codigo', o.codigo, 'repetido', true,
      'distinto', (cardinality(ids) > 0 and ocupados <> ids) or (o.nombre, o.mail, o.telefono, o.entrega, o.pago, o.direccion, o.zona) is distinct from (v_nombre, v_mail, v_telefono, v_entrega, v_pago, v_direccion,
        case when v_entrega = 'zona' then (select x.nombre from tienda.zonas x where x.id = (p ->> 'zona')::uuid) end));
  end if;

  select * into a from tienda.ajustes;
  if cardinality(ids) = 0 then perform tienda.falla('bolsa_vacia'); end if;
  if cardinality(ids) > a.max_prendas then perform tienda.falla('demasiadas_prendas', to_jsonb(a.max_prendas)); end if;

  if length(v_nombre) not between 2 and 120 or v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_mail) > 200
     or length(v_telefono) not between 8 and 15 then
    perform tienda.falla('datos_incompletos');
  end if;

  case v_entrega
    when 'retiro' then if not a.retiro_activo then perform tienda.falla('entrega_no_disponible'); end if;
    when 'coordinar' then
      if not a.coordinar_activo then perform tienda.falla('entrega_no_disponible'); end if;
      v_envio := null;
    when 'zona' then
      select * into z from tienda.zonas where id = (p ->> 'zona')::uuid and activa and a.zonas_activas;
      if not found then perform tienda.falla('entrega_no_disponible'); end if;
      if z.precio is null and not a.modo_prueba then perform tienda.falla('entrega_no_disponible'); end if;
      v_envio := z.precio;
    else perform tienda.falla('entrega_no_disponible');
  end case;
  if v_entrega <> 'retiro' and (coalesce(btrim(v_direccion ->> 'calle'), '') = '' or coalesce(btrim(v_direccion ->> 'localidad'), '') = ''
     or coalesce(btrim(v_direccion ->> 'provincia'), '') = '') then
    perform tienda.falla('direccion_incompleta');
  end if;

  if not coalesce((v_pago = 'transferencia' and a.transferencia_activa)
      or (v_pago = 'efectivo' and a.efectivo_activo and v_entrega = 'retiro'), false) then
    perform tienda.falla('pago_no_disponible');
  end if;

  -- Sin este límite, una sola persona podría reservar todo el catálogo gratis y renovarlo cada hora. Cuenta prendas, no pedidos.
  if v_conexion is not null then
    perform tienda.candado('conexion:' || v_conexion);
    select count(*) filter (where x.estado = 'reservado' and x.vence_en > tienda.ahora()), count(*) filter (where x.creado_en > tienda.ahora() - interval '1 day')
      into tomadas, del_dia
    from tienda.pedidos x join tienda.pedido_prendas l on l.pedido_id = x.id
    where x.conexion = v_conexion and x.estado in ('reservado', 'vencido');
    -- Tampoco más de la mitad de lo que hay a la venta: con poco stock, queda para las demás. Un pedido entero entra siempre.
    select least(a.max_sin_pagar_conexion, greatest(a.max_prendas, ceil(coalesce(sum(t.unidades - t.vendidas), 0) / 2.0))) into tope
    from tienda.v_talles t join tienda.prendas g on g.id = t.prenda_id where g.estado = 'publicada';
    if tomadas + cardinality(ids) > tope or del_dia + cardinality(ids) > 2 * tope then
      perform tienda.falla('demasiadas_en_la_conexion');
    end if;
  end if;
  -- Con cuenta se cuenta por cuenta: que otra persona escriba su mail no le impide comprar.
  perform tienda.candado('persona:' || coalesce(v_clienta::text, v_mail));
  select count(distinct x.id), count(*) into sin_pagar, tomadas
  from tienda.pedidos x join tienda.pedido_prendas l on l.pedido_id = x.id
  where x.canal = 'web' and x.estado = 'reservado' and x.vence_en > tienda.ahora()
    and case when v_clienta is null then x.mail = v_mail or x.telefono = v_telefono else x.clienta_id = v_clienta end;
  if sin_pagar >= a.max_sin_pagar_persona or tomadas + cardinality(ids) > a.max_prendas then
    perform tienda.falla('demasiadas_reservas');
  end if;

  perform 1 from tienda.talles t where t.id = any (ids) order by t.id for update;
  perform tienda.vencer(array(select r.pedido_id from tienda.reservas r where r.talle_id = any (ids) and r.liberada_en is null));

  select count(*), sum(g.precio), count(*) filter (where g.precio is null)
    into encontrados, v_subtotal, sin_precio
  from tienda.talles t join tienda.prendas g on g.id = t.prenda_id
  where t.id = any (ids) and g.estado = 'publicada';
  if encontrados < cardinality(ids) then
    perform tienda.falla('agotada', to_jsonb(array(select i from unnest(ids) as i where not exists (
      select 1 from tienda.talles t join tienda.prendas g on g.id = t.prenda_id where t.id = i and g.estado = 'publicada'))));
  end if;
  if sin_precio > 0 then
    if not a.modo_prueba then perform tienda.falla('sin_precio'); end if;
    v_subtotal := null;
  end if;
  -- A coordinar: el total no incluye el envío, y se avisa.
  v_total := case when v_entrega = 'coordinar' then v_subtotal else v_subtotal + v_envio end;
  if v_total is distinct from (p ->> 'totalVisto')::bigint then
    perform tienda.falla('cambio_el_precio', to_jsonb(v_total));
  end if;

  insert into tienda.pedidos (intento, clienta_id, nombre, mail, telefono, entrega, zona, direccion, pago,
      subtotal, envio, total, conexion, vence_en, creado_en, cambiado_en)
  values (v_intento, v_clienta, v_nombre, v_mail, v_telefono, v_entrega, z.nombre, v_direccion, v_pago,
      v_subtotal, v_envio, v_total, v_conexion, tienda.ahora() + make_interval(mins => tienda.minutos_de_reserva(v_pago)), tienda.ahora(), tienda.ahora())
  returning * into o;

  ocupados := tienda.tomar(ids, o.id);
  if cardinality(ocupados) > 0 then perform tienda.falla('agotada', to_jsonb(ocupados)); end if;

  perform tienda.sumar_linea(o.id, x.id, null) from (select (e.v #>> '{}')::uuid as id from jsonb_array_elements(p -> 'talles') with ordinality as e (v, i) group by 1 order by min(e.i)) x;

  insert into tienda.avisos (tipo, pedido_id, creado_en) values ('confirmado', o.id, tienda.ahora());
  perform tienda.anotar('pedido creado', o.id, jsonb_build_object('numero', o.numero));
  return jsonb_build_object('numero', o.numero, 'codigo', o.codigo, 'repetido', false);
end $$;

-- El pedido que salió de una pantalla de compra, si llegó a guardarse. Lo busca el servidor cuando se cortó internet y la clienta vuelve.
-- `sigue`: no venció ni se canceló. `talles`: con qué prendas se guardó.
create function tienda.pedido_del_intento(p jsonb) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('codigo', o.codigo, 'sigue', tienda.estado_de(o) not in ('vencido', 'cancelado'), 'talles', array(select l.talle_id from tienda.pedido_prendas l where l.pedido_id = o.id))
from tienda.pedidos o where o.intento = (p ->> 'intento')::uuid and o.canal = 'web' $$;

-- La corre el servidor cada tanto. Si se atrasa, no pasa nada: ver v_talles.
create function tienda.liberar_vencidas(p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare pedidos uuid[]; vencidos integer := 0; begin
  select array_agg(o.id) into pedidos from tienda.pedidos o where o.estado = 'reservado' and o.vence_en <= tienda.ahora();
  if pedidos is not null then
    perform 1 from tienda.talles t where t.id in (select r.talle_id from tienda.reservas r where r.pedido_id = any (pedidos))
      order by t.id for update;
    vencidos := tienda.vencer(pedidos);
  end if;
  -- La huella de la conexión ya no cuenta para nada. Lo que esté ocupado queda para la próxima pasada.
  update tienda.pedidos set conexion = null where id in (
    select o.id from tienda.pedidos o where o.conexion is not null
      and (o.estado not in ('reservado', 'vencido') or (o.estado = 'vencido' and o.creado_en <= tienda.ahora() - interval '1 day')) for update skip locked);
  -- Quien reservó y no pagó no compró nada: pasado un tiempo, sus datos se borran.
  update tienda.pedidos set nombre = 'Clienta', mail = '', telefono = '', direccion = null, notas = '', clienta_id = null where id in (
    select o.id from tienda.pedidos o cross join tienda.ajustes a where o.estado in ('vencido', 'cancelado') and o.pagado_en is null
      and (o.nombre not in ('', 'Clienta') or o.mail <> '' or o.telefono <> '' or o.notas <> '' or o.clienta_id is not null)
      and not exists (select 1 from tienda.pagos x where x.pedido_id = o.id) and o.cambiado_en <= tienda.ahora() - make_interval(days => a.olvido_dias) for update of o skip locked);
  -- Lo mismo con las citas: los datos sirven para ese día. Si compró, están en su ficha.
  update tienda.citas set conexion = null where conexion is not null and creada_en <= tienda.ahora() - interval '1 day' and (cancelada_en is not null or inicio <= tienda.ahora());
  update tienda.citas c set nombre = 'Clienta', telefono = '', mensaje = '', notas = '', clienta_id = null from tienda.ajustes a
  where c.inicio <= tienda.ahora() - make_interval(days => a.olvido_dias) and (c.nombre <> 'Clienta' or c.telefono <> '' or c.mensaje <> '' or c.notas <> '');
  -- Nadie reintenta algo de hace tres meses.
  delete from tienda.hechas where cuando <= tienda.ahora() - interval '90 days';
  delete from tienda.intentos where ventana < tienda.ahora() - interval '1 day';
  delete from tienda.fallas where dia < tienda.hoy() - 30;
  delete from cuentas.sesiones where vence_en < now();
  delete from cuentas.enlaces where vence_en < now();
  -- Quien pidió una cuenta y nunca eligió la contraseña no la tiene: su mail tampoco queda. A alguien del equipo se la espera.
  delete from cuentas.personas x where x.clave = '' and x.confirmada_en is null and x.creada_en < now() - interval '7 days'
    and not exists (select 1 from cuentas.enlaces l where l.persona_id = x.id) and not exists (select 1 from tienda.equipo e where e.id = x.id);
  return to_jsonb(vencidos);
end $$;

--------------------------------------------------- Arrepentimiento y servicios

create function tienda.pedir_arrepentimiento(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare r tienda.arrepentimientos; v_huella text := case when p ->> 'intento' is not null then md5(p::text) end; begin
  if length(btrim(coalesce(p ->> 'nombre', ''))) not between 2 and 120
     or coalesce(p ->> 'mail', '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    perform tienda.falla('datos_incompletos');
  end if;
  -- El mismo formulario otra vez, porque no llegó la respuesta: se le contesta con el código que ya tenía. Si cambió algo, es otro pedido.
  if v_huella is not null then
    perform tienda.candado('arrepentimiento:' || v_huella);
    select * into r from tienda.arrepentimientos x where x.huella = v_huella;
    if found then return jsonb_build_object('codigo', r.codigo, 'creadoEn', r.creado_en); end if;
  end if;
  insert into tienda.arrepentimientos (codigo, pedido, nombre, mail, telefono, detalle, creado_en, huella)
  values ('A-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
    left(btrim(coalesce(p ->> 'pedido', '')), 40), btrim(p ->> 'nombre'), lower(btrim(p ->> 'mail')),
    left(regexp_replace(coalesce(p ->> 'telefono', ''), '[^0-9]', '', 'g'), 15),
    left(btrim(coalesce(p ->> 'detalle', '')), 1000), tienda.ahora(), v_huella)
  returning * into r;
  insert into tienda.avisos (tipo, arrepentimiento_id, creado_en)
  values ('arrepentimiento', r.id, tienda.ahora()), ('arrepentimiento_equipo', r.id, tienda.ahora());
  return jsonb_build_object('codigo', r.codigo, 'creadoEn', r.creado_en);
end $$;

-- Los de quien pidió que la olviden: una vez resueltos, queda el código y la fecha.
create function tienda.olvidar_arrepentimientos() returns void
language sql set search_path = pg_catalog, pg_temp
as $$ update tienda.arrepentimientos set nombre = 'Clienta', mail = '', telefono = '', detalle = '', olvidar = false, huella = null where olvidar and resuelto_en is not null $$;

-- Cuenta un intento y dice si todavía está permitido.
create function tienda.contar_intento(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare n integer; largo integer := (p ->> 'segundos')::integer; begin
  insert into tienda.intentos (clave, ventana)
  values (p ->> 'clave', to_timestamp(floor(extract(epoch from tienda.ahora()) / largo) * largo))
  on conflict (clave, ventana) do update set cuantos = tienda.intentos.cuantos + 1
  returning cuantos into n;
  return to_jsonb(n <= (p ->> 'maximo')::integer);
end $$;

-- Entrega los mails que hay que mandar ahora y los aparta: si dos pasadas corren a la vez, cada mail sale una sola vez.
-- Si uno falla, vuelve a los 2, 6, 18 y 54 minutos. Los de hace más de dos días ya no salen: si recién ahora hay quien los mande, no le sirven a nadie.
-- Al equipo le llegan los suyos si está cargado el mail de atención.
create function tienda.tomar_avisos(p jsonb default '{}') returns jsonb
language sql security definer set search_path = pg_catalog, pg_temp
as $$ with tomados as (
  update tienda.avisos v set intentos = v.intentos + 1, proximo_en = tienda.ahora() + interval '2 minutes' * power(3, v.intentos)
  where v.id in (select x.id from tienda.avisos x
    where x.enviado_en is null and x.intentos < 5 and x.creado_en > tienda.ahora() - interval '2 days' and coalesce(x.proximo_en, x.creado_en) <= tienda.ahora()
    order by x.creado_en limit 50 for update skip locked)
  returning v.*), listos as (
  select t.*, o as pedido, r as arrepentimiento, c.inicio, case when t.tipo in ('arrepentimiento_equipo', 'cita', 'cita_cancelada') then a.atencion_mail else coalesce(o.mail, r.mail) end as para
  from tomados t cross join tienda.ajustes a
  left join tienda.pedidos o on o.id = t.pedido_id
  left join tienda.arrepentimientos r on r.id = t.arrepentimiento_id
  left join tienda.citas c on c.id = t.cita_id)
select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'tipo', l.tipo, 'para', l.para,
    'pedido', case when l.pedido_id is not null then tienda.pedido_json(l.pedido) end,
    'arrepentimiento', case when l.arrepentimiento_id is not null then
      jsonb_build_object('codigo', (l.arrepentimiento).codigo, 'nombre', (l.arrepentimiento).nombre, 'pedido', (l.arrepentimiento).pedido) end,
    'cita', case when l.cita_id is not null then jsonb_build_object('id', l.cita_id, 'inicio', l.inicio) end)
    order by l.creado_en, l.tipo), '[]')
from listos l where l.para <> '' $$;

create function tienda.aviso_resultado(p jsonb) returns jsonb
language sql security definer set search_path = pg_catalog, pg_temp
as $$ update tienda.avisos set problema = left(regexp_replace(coalesce(p ->> 'problema', ''), '\S+@\S+', '…', 'g'), 300), -- El error del correo puede traer el mail.
    enviado_en = case when p ->> 'problema' is null then tienda.ahora() end
  where id = (p ->> 'id')::uuid returning to_jsonb(true) $$;

---------------------------------------------------------------------- Mi cuenta
-- Sin `security definer`: corren con los permisos de la clienta, así que la regla por fila manda.

create function tienda.mis_pedidos(p jsonb default '{}') returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select coalesce(jsonb_agg(jsonb_build_object('numero', o.numero, 'codigo', o.codigo, 'total', o.total, 'creadoEn', o.creado_en,
    'estado', case when o.estado = 'reservado' and o.vence_en <= tienda.ahora() then 'vencido' else o.estado end,
    'prendas', (select coalesce(jsonb_agg(jsonb_build_object('nombre', l.nombre, 'talle', l.talle, 'foto', l.foto) order by l.orden), '[]')
      from tienda.pedido_prendas l where l.pedido_id = o.id and (l.devuelta_el is null or o.estado = 'cancelado'))) order by o.creado_en desc), '[]')
from tienda.pedidos o $$;

create function tienda.mi_perfil(p jsonb default '{}') returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('nombre', c.nombre, 'telefono', c.telefono, 'direccion', c.direccion) from tienda.clientas c $$;

create function tienda.guardar_perfil(p jsonb) returns jsonb
language sql set search_path = pg_catalog, pg_temp
as $$ insert into tienda.clientas (id, nombre, telefono, direccion)
  values (cuentas.yo(), left(btrim(coalesce(p ->> 'nombre', '')), 120),
    left(regexp_replace(coalesce(p ->> 'telefono', ''), '[^0-9]', '', 'g'), 15), nullif(p -> 'direccion', 'null'))
  on conflict (id) do update set nombre = excluded.nombre, telefono = excluded.telefono, direccion = excluded.direccion
  returning to_jsonb(true) $$;

-- El mail de la cuenta que entró, si lo confirmó. Todo lo que se reconoce por el mail pasa por acá: sin confirmar, cualquiera podría escribir el de otra.
create function tienda.mi_mail() returns text
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select lower(u.mail) from cuentas.personas u where u.id = cuentas.yo() and u.confirmada_en is not null $$;

-- Un pedido hecho como invitada pasa a la cuenta de su mismo mail. Con tener el enlace no alcanza: se lo pueden haber compartido.
create function tienda.vincular_pedido(p jsonb) returns jsonb
language sql security definer set search_path = pg_catalog, pg_temp
as $$ update tienda.pedidos set clienta_id = cuentas.yo()
  where codigo = p ->> 'codigo' and clienta_id is null and mail = tienda.mi_mail()
  returning to_jsonb(true) $$;

create function tienda.primer_nombre(t text) returns text
language sql immutable set search_path = pg_catalog, pg_temp
as $$ select split_part(btrim(translate(lower(t), 'áéíóúü', 'aeiouu')), ' ', 1) $$;

-- Las fichas que son de una cuenta: la que tiene su mail o, si no tiene ninguno, la de lo que compró con su mismo nombre. Que coincida el teléfono no alcanza: puede ser de otra.
create function tienda.fichas_de_cuenta(cuenta uuid, v_mail text) returns uuid[]
language sql stable set search_path = pg_catalog, pg_temp
as $$ select array(select f.id from tienda.fichas f where f.mail <> '' and f.mail = v_mail
  union select f.id from tienda.pedidos o join tienda.fichas f on f.id = o.ficha_id
    where f.mail = '' and (o.clienta_id = cuenta or (o.clienta_id is null and o.mail <> '' and o.mail = v_mail)) and tienda.primer_nombre(o.nombre) = tienda.primer_nombre(f.nombre)) $$;

-- Baja de la cuenta: se borran los datos personales y queda la venta. Es suyo lo que compró con su cuenta, lo que compró como invitada con su mail, y su ficha.
-- Lo que compró otra, aunque sea con el mismo teléfono, no se toca.
create function tienda.olvidarme(p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare v_mail text := tienda.mi_mail(); suyos uuid[]; suyas uuid[]; begin
  if cuentas.yo() is null then perform tienda.falla('sin_permiso'); end if;
  -- Quien trabaja en el panel sale primero del equipo. Así, la última administradora no se va sin dejar a otra.
  if exists (select 1 from tienda.equipo e where e.id = cuentas.yo()) then perform tienda.falla('es_del_equipo'); end if;
  suyas := tienda.fichas_de_cuenta(cuentas.yo(), v_mail);
  -- Una reserva sin pagar hecha sin entrar a la cuenta pudo cargarla cualquiera que sepa su mail: no frena la baja, y si no se paga sus datos se borran solos.
  suyos := array(select o.id from tienda.pedidos o where o.clienta_id = cuentas.yo() or (o.clienta_id is null and (o.mail = v_mail or (o.mail = '' and o.ficha_id = any (suyas)))
    and not (o.canal = 'web' and tienda.estado_de(o) = 'reservado' and tienda.cobrado(o.id) = 0)));
  -- Con el arrepentimiento pasa lo mismo: frena si es de uno de sus pedidos.
  if exists (select 1 from tienda.pedidos o where o.id = any (suyos) and (tienda.estado_de(o) in ('reservado', 'pagado', 'preparado', 'enviado', 'listo') or tienda.saldo(o) <> 0))
     or exists (select 1 from tienda.arrepentimientos r join tienda.pedidos o on o.id = any (suyos) and o.numero::text = regexp_replace(r.pedido, '[^0-9]', '', 'g')
       where r.mail = v_mail and r.resuelto_en is null) then
    perform tienda.falla('pedido_en_curso');
  end if;
  perform 1 from tienda.pedidos o where o.id = any (suyos) order by o.id for update;
  update tienda.pedidos set clienta_id = null, ficha_id = null, nombre = 'Clienta', mail = '', telefono = '', direccion = null, conexion = null, notas = ''
  where id = any (suyos);
  update tienda.arrepentimientos set olvidar = true where mail = v_mail;
  perform tienda.olvidar_arrepentimientos();
  delete from tienda.fichas where id = any (suyas);
  -- La cita que tenía por delante se cancela, y FRODA se entera.
  perform tienda.candado('citas');
  with canceladas as (
    update tienda.citas set cancelada_en = tienda.ahora(), cambiada_en = tienda.ahora(), cancelo = 'clienta'
    where clienta_id = cuentas.yo() and cancelada_en is null and inicio > tienda.ahora() returning id)
  insert into tienda.avisos (tipo, cita_id, creado_en) select 'cita_cancelada', id, tienda.ahora() from canceladas;
  update tienda.citas set nombre = 'Clienta', telefono = '', mensaje = '', notas = '', clienta_id = null, conexion = null where clienta_id = cuentas.yo();
  delete from tienda.clientas where id = cuentas.yo();
  perform tienda.anotar('cuenta borrada', cuentas.yo());
  return to_jsonb(true);
end $$;
