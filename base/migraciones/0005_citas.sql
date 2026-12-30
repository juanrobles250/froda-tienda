-- Las citas en el showroom: el equipo carga los días y las horas, y la clienta elige un lugar libre.
-- Lo que toma, mueve o suelta un lugar pasa de a uno por el candado de las citas. Además, el índice `citas_una_por_lugar` no deja repetir.

--------------------------------------------------------------------- La agenda

create function tienda.momento(v_dia date, v_hora time) returns timestamptz
language sql immutable set search_path = pg_catalog, pg_temp
as $$ select (v_dia + v_hora) at time zone interval '-03:00' $$;

-- Las horas en que empieza una cita ese día, estén libres o no. Si el día tiene horario propio, el de la semana no cuenta.
create function tienda.horas_de(v_dia date) returns setof timestamptz
language sql stable set search_path = pg_catalog, pg_temp
as $$
  select tienda.momento(v_dia, h.desde) + make_interval(mins => n * a.minutos)
  from tienda.agenda a
  cross join lateral (
    select d.desde, d.hasta from tienda.agenda_dias d where d.dia = v_dia and d.desde is not null
    union all
    select s.desde, s.hasta from tienda.agenda_semana s
      where s.dia = extract(isodow from v_dia) and not exists (select 1 from tienda.agenda_dias d where d.dia = v_dia)) h
  cross join lateral generate_series(0, (extract(epoch from h.hasta - h.desde) / 60)::integer / a.minutos - 1) n
  where a.minutos is not null
$$;

-- Las que ocupan algún momento de ese rato. Ninguna dura más de cuatro horas.
create function tienda.citas_en(v_inicio timestamptz, v_minutos integer, menos uuid default null) returns setof tienda.citas
language sql stable set search_path = pg_catalog, pg_temp
as $$
  select c.* from tienda.citas c
  where c.cancelada_en is null and c.id is distinct from menos
    and c.inicio > v_inicio - interval '4 hours' and c.inicio < v_inicio + make_interval(mins => v_minutos)
    and c.inicio + make_interval(mins => c.minutos) > v_inicio
$$;

create function tienda.lugar_libre(v_inicio timestamptz, menos uuid default null) returns smallint
language sql stable set search_path = pg_catalog, pg_temp
as $$ select min(n)::smallint from generate_series(1, 99) n
  where not exists (select 1 from tienda.citas c where c.cancelada_en is null and c.inicio = v_inicio and c.lugar = n and c.id is distinct from menos) $$;

-- Lo que queda libre desde ese momento, por día. Los días sin nada libre no aparecen.
create function tienda.horarios_libres(v_desde timestamptz, menos uuid default null) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('dia', x.dia, 'horas', x.horas) order by x.dia), '[]') from (
    select f.dia::date as dia, jsonb_agg(h.inicio order by h.inicio) as horas
    from tienda.agenda a
    cross join lateral generate_series(tienda.hoy()::timestamp, (tienda.hoy() + a.dias)::timestamp, interval '1 day') f (dia)
    cross join lateral tienda.horas_de(f.dia::date) h (inicio)
    where h.inicio >= v_desde and (select count(*) from tienda.citas_en(h.inicio, a.minutos, menos)) < a.lugares
    group by f.dia) x
$$;

create function tienda.citas_libres(p jsonb default '{}') returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('minutos', a.minutos, 'dias', tienda.horarios_libres(tienda.ahora() + make_interval(hours => a.antes_horas))) from tienda.agenda a $$;

-------------------------------------------------------------------- La clienta

create function tienda.pedir_cita(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  a tienda.agenda; c tienda.citas; v_inicio timestamptz := (p ->> 'inicio')::timestamptz; v_conexion text := p ->> 'conexion';
  v_nombre text := btrim(coalesce(p ->> 'nombre', '')); v_telefono text := regexp_replace(coalesce(p ->> 'telefono', ''), '[^0-9]', '', 'g');
begin
  if p ->> 'intento' is null or v_inicio is null or length(v_nombre) not between 2 and 80 or length(v_telefono) not between 8 and 15 then perform tienda.falla('datos_incompletos'); end if;
  perform tienda.candado('citas');
  -- Si la respuesta se perdió y se manda de nuevo, es la misma cita y no otra.
  select * into c from tienda.citas x where x.intento = (p ->> 'intento')::uuid;
  if found then return jsonb_build_object('codigo', c.codigo, 'distinta', c.inicio <> v_inicio); end if;
  select * into a from tienda.agenda;
  if (select count(*) from tienda.citas x where x.cancelada_en is null and x.inicio > tienda.ahora()
      and (x.telefono = v_telefono or (x.telefono_corto <> '' and x.telefono_corto = tienda.telefono_corto(v_telefono)))) >= a.max_por_persona then
    perform tienda.falla('demasiadas_citas');
  end if;
  if (select count(*) from tienda.citas x where x.conexion = v_conexion
      and (x.creada_en > tienda.ahora() - interval '1 day' or (x.cancelada_en is null and x.inicio > tienda.ahora()))) >= a.max_por_conexion then
    perform tienda.falla('demasiadas_desde_ahi');
  end if;
  if not exists (select 1 from tienda.horas_de(tienda.dia(v_inicio)) h (inicio) where h.inicio = v_inicio)
     or v_inicio < tienda.ahora() + make_interval(hours => a.antes_horas) or tienda.dia(v_inicio) > tienda.hoy() + a.dias
     or (select count(*) from tienda.citas_en(v_inicio, a.minutos)) >= a.lugares then
    perform tienda.falla('hora_tomada');
  end if;
  insert into tienda.citas (intento, inicio, minutos, lugar, nombre, telefono, canal, prenda_id, mensaje, clienta_id, conexion, creada_en, cambiada_en)
  values ((p ->> 'intento')::uuid, v_inicio, a.minutos, tienda.lugar_libre(v_inicio), v_nombre, v_telefono, 'web',
    (select g.id from tienda.prendas g where g.slug = p ->> 'prenda' and g.estado = 'publicada'), left(btrim(coalesce(p ->> 'mensaje', '')), 300),
    (p ->> 'clienta')::uuid, v_conexion, tienda.ahora(), tienda.ahora()) returning * into c;
  insert into tienda.avisos (tipo, cita_id, creado_en) values ('cita', c.id, tienda.ahora());
  perform tienda.anotar('cita pedida', c.id);
  return jsonb_build_object('codigo', c.codigo, 'distinta', false);
end $$;

create function tienda.cita_json(c tienda.citas) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('codigo', c.codigo, 'inicio', c.inicio, 'minutos', c.minutos, 'nombre', c.nombre, 'cancelo', c.cancelo,
  'prenda', (select tienda.prenda_json(g) from tienda.prendas g where g.id = c.prenda_id)) $$;

create function tienda.ver_cita(p jsonb) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select tienda.cita_json(c) from tienda.citas c where c.codigo = p ->> 'codigo' $$;

-- Las que pidió con su cuenta y todavía no terminaron.
create function tienda.mis_citas(p jsonb default '{}') returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select coalesce(jsonb_agg(tienda.cita_json(c) order by c.inicio), '[]') from tienda.citas c
  where c.clienta_id = cuentas.yo() and c.cancelada_en is null and c.inicio + make_interval(mins => c.minutos) > tienda.ahora() $$;

-- Con su enlace, la clienta la cancela hasta la hora en que empieza. Tocar dos veces es lo mismo que una.
create function tienda.cancelar_cita(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare c tienda.citas; begin
  perform tienda.candado('citas');
  select * into c from tienda.citas x where x.codigo = p ->> 'codigo';
  if not found then perform tienda.falla('no_existe'); end if;
  if c.cancelada_en is not null then return to_jsonb(true); end if;
  if c.inicio <= tienda.ahora() then perform tienda.falla('ya_paso'); end if;
  update tienda.citas set cancelada_en = tienda.ahora(), cambiada_en = tienda.ahora(), cancelo = 'clienta' where id = c.id;
  insert into tienda.avisos (tipo, cita_id, creado_en) values ('cita_cancelada', c.id, tienda.ahora());
  perform tienda.anotar('cita cancelada por la clienta', c.id);
  return to_jsonb(true);
end $$;

--------------------------------------------------------------------- El equipo

-- Lo que ve el equipo: suma el teléfono, por dónde la pidió, las notas y la ficha de la clienta, si ya compró.
create function tienda.cita_interna(c tienda.citas) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select tienda.cita_json(c) || jsonb_build_object('id', c.id, 'telefono', c.telefono, 'canal', c.canal, 'mensaje', c.mensaje, 'notas', c.notas, 'vino', c.vino, 'version', c.cambiada_en,
  'ficha', (select f.id from tienda.fichas f where c.telefono_corto <> '' and f.telefono_corto = c.telefono_corto order by f.creada_en limit 1)) $$;

-- `proximas`: desde hoy, en orden. `pasadas` y `canceladas`: lo último primero.
create function tienda.panel_citas(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ declare v_ver text := coalesce(p ->> 'ver', 'proximas'); v_hoy timestamptz := tienda.momento(tienda.hoy(), '00:00'); begin
  perform tienda.exigir_equipo();
  if v_ver = 'proximas' then
    return (select coalesce(jsonb_agg(tienda.cita_interna(c) order by c.inicio, c.lugar), '[]') from tienda.citas c where c.cancelada_en is null and c.inicio >= v_hoy);
  end if;
  return (select coalesce(jsonb_agg(tienda.cita_interna(c) order by c.inicio desc, c.lugar), '[]') from (
    select x.* from tienda.citas x where case v_ver when 'canceladas' then x.cancelada_en is not null else x.cancelada_en is null and x.inicio < v_hoy end
    order by x.inicio desc limit 200) c);
end $$;

create function tienda.panel_cita(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (select tienda.cita_interna(c) || jsonb_build_object('historia', (
      select coalesce(jsonb_agg(jsonb_build_object('que', r.que, 'cuando', r.cuando, 'quien', e.nombre) order by r.id), '[]')
      from tienda.registro r left join tienda.equipo e on e.id = r.quien where r.sobre = c.id))
    from tienda.citas c where c.id = (p ->> 'id')::uuid);
end $$;

-- Los horarios libres para el equipo: sin pedir anticipación y, al mover una cita, sin contarla a ella (`menos`).
create function tienda.panel_libres(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return tienda.horarios_libres(tienda.ahora(), (p ->> 'menos')::uuid);
end $$;

-- Carga una cita, la mueve o la corrige. El equipo puede poner cualquier hora, pero si ya hay alguien se le avisa antes (`igual`: la quiere así).
create function tienda.guardar_cita(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  a tienda.agenda; c tienda.citas; v_hecha jsonb; ya jsonb; v uuid := (p ->> 'id')::uuid; v_inicio timestamptz := (p ->> 'inicio')::timestamptz;
  v_nombre text := btrim(coalesce(p ->> 'nombre', '')); v_telefono text := regexp_replace(coalesce(p ->> 'telefono', ''), '[^0-9]', '', 'g'); v_minutos integer;
begin
  perform tienda.exigir_equipo();
  v_hecha := tienda.ya_hecha(p - 'igual');
  if v_hecha is not null then return v_hecha; end if;
  if length(v_nombre) not between 1 and 80 or length(v_telefono) > 15 or v_inicio is null then perform tienda.falla('datos_incompletos'); end if;
  perform tienda.candado('citas');
  select * into a from tienda.agenda;
  if v is not null then
    select * into c from tienda.citas x where x.id = v;
    if not found then perform tienda.falla('no_existe'); end if;
    if c.cancelada_en is not null then perform tienda.falla('cita_cancelada'); end if;
    if c.cambiada_en <> (p ->> 'version')::timestamptz then perform tienda.falla('cambio_en_el_medio'); end if;
  end if;
  v_minutos := coalesce(c.minutos, a.minutos, 30);
  if v is null or c.inicio <> v_inicio then
    if v_inicio + make_interval(mins => v_minutos) <= tienda.ahora() then perform tienda.falla('ya_paso'); end if;
    select jsonb_agg(jsonb_build_object('nombre', x.nombre, 'inicio', x.inicio) order by x.inicio) into ya from tienda.citas_en(v_inicio, v_minutos, v) x;
    if jsonb_array_length(coalesce(ya, '[]')) >= a.lugares and not coalesce((p ->> 'igual')::boolean, false) then perform tienda.falla('hora_con_citas', ya); end if;
  end if;
  if v is null then
    insert into tienda.citas (inicio, minutos, lugar, nombre, telefono, canal, notas, creada_en, cambiada_en)
    values (v_inicio, v_minutos, tienda.lugar_libre(v_inicio), v_nombre, v_telefono, p ->> 'canal', left(btrim(coalesce(p ->> 'notas', '')), 1000), tienda.ahora(), tienda.ahora())
    returning * into c;
    perform tienda.anotar('cita cargada', c.id);
  else
    if c.inicio <> v_inicio then perform tienda.anotar('cita movida', v, jsonb_build_object('antes', c.inicio, 'ahora', v_inicio)); else perform tienda.anotar('cita corregida', v); end if;
    update tienda.citas x set inicio = v_inicio, lugar = case when x.inicio = v_inicio then x.lugar else tienda.lugar_libre(v_inicio, v) end, vino = case when x.inicio = v_inicio then x.vino end,
      nombre = v_nombre, telefono = v_telefono, canal = coalesce(p ->> 'canal', x.canal), notas = left(btrim(coalesce(p ->> 'notas', '')), 1000), cambiada_en = tienda.ahora()
    where x.id = v;
  end if;
  return tienda.hecha(p - 'igual', jsonb_build_object('id', c.id));
end $$;

create function tienda.anular_cita(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare v uuid := (p ->> 'id')::uuid; begin
  perform tienda.exigir_equipo();
  perform tienda.candado('citas');
  update tienda.citas set cancelada_en = tienda.ahora(), cambiada_en = tienda.ahora(), cancelo = 'equipo' where id = v and cancelada_en is null;
  if found then perform tienda.anotar('cita cancelada', v);
  elsif not exists (select 1 from tienda.citas where id = v) then perform tienda.falla('no_existe'); end if;
  return to_jsonb(true);
end $$;

-- Si vino o no. Vacío: todavía no se anotó.
create function tienda.marcar_cita(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  update tienda.citas set vino = (p ->> 'vino')::boolean, cambiada_en = tienda.ahora() where id = (p ->> 'id')::uuid and cancelada_en is null;
  if not found then perform tienda.falla('no_existe'); end if;
  return to_jsonb(true);
end $$;

create function tienda.panel_agenda(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (select jsonb_build_object('minutos', a.minutos, 'lugares', a.lugares, 'antesHoras', a.antes_horas, 'dias', a.dias, 'version', a.cambiada_en,
    'semana', (select coalesce(jsonb_agg(jsonb_build_object('dia', s.dia, 'desde', to_char(s.desde, 'HH24:MI'), 'hasta', to_char(s.hasta, 'HH24:MI')) order by s.dia, s.desde), '[]') from tienda.agenda_semana s),
    'especiales', (select coalesce(jsonb_agg(jsonb_build_object('dia', d.dia, 'desde', to_char(d.desde, 'HH24:MI'), 'hasta', to_char(d.hasta, 'HH24:MI')) order by d.dia, d.desde), '[]')
      from tienda.agenda_dias d where d.dia >= tienda.hoy())) from tienda.agenda a);
end $$;

-- Cambiar los horarios no mueve ni cancela las citas que ya están.
create function tienda.guardar_agenda(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  perform tienda.candado('citas');
  if (select a.cambiada_en from tienda.agenda a) <> (p ->> 'version')::timestamptz then perform tienda.falla('cambio_en_el_medio'); end if;
  update tienda.agenda set minutos = (p ->> 'minutos')::smallint, lugares = (p ->> 'lugares')::smallint, antes_horas = (p ->> 'antesHoras')::smallint, dias = (p ->> 'dias')::smallint, cambiada_en = tienda.ahora();
  delete from tienda.agenda_semana;
  insert into tienda.agenda_semana (dia, desde, hasta) select (x ->> 'dia')::smallint, (x ->> 'desde')::time, (x ->> 'hasta')::time from jsonb_array_elements(p -> 'semana') x;
  delete from tienda.agenda_dias;
  insert into tienda.agenda_dias (dia, desde, hasta) select (x ->> 'dia')::date, (x ->> 'desde')::time, (x ->> 'hasta')::time from jsonb_array_elements(p -> 'especiales') x;
  if exists (select 1 from tienda.agenda_semana s join tienda.agenda_semana o on o.dia = s.dia and o.desde > s.desde and o.desde < s.hasta)
     or exists (select 1 from tienda.agenda_dias s join tienda.agenda_dias o on o.dia = s.dia and ((o.desde > s.desde and o.desde < s.hasta) or (o.desde is null and s.desde is not null))) then
    perform tienda.falla('horarios_encimados');
  end if;
  perform tienda.anotar('horarios guardados', null);
  return to_jsonb(true);
exception
  when unique_violation then perform tienda.falla('horarios_encimados');
  when check_violation or not_null_violation then perform tienda.falla('datos_incompletos');
end $$;
