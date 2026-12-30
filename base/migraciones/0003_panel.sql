-- Lo que usa el equipo de FRODA en el panel: prendas, fotos, ajustes, equipo y devoluciones pedidas.
-- Cada función empieza por `exigir_equipo` o por `exigir_administradora`.

-- Qué puede hacer en el panel quien entró. Vacío: no es del equipo.
create function tienda.mi_rol(p jsonb default '{}') returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select to_jsonb(e.rol) from tienda.equipo e where e.id = cuentas.yo() $$;

create function tienda.exigir_equipo() returns void
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  if not exists (select 1 from tienda.equipo where id = cuentas.yo()) then perform tienda.falla('sin_permiso'); end if;
end $$;

create function tienda.administra() returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select exists (select 1 from tienda.equipo where id = cuentas.yo() and rol = 'administradora') $$;

create function tienda.exigir_administradora() returns void
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  if not tienda.administra() then perform tienda.falla('solo_administradora'); end if;
end $$;

------------------------------------------------------------------------ Prendas

-- Igual a faltaParaPublicar en app/dominio/prenda.ts (una prueba lo controla).
create function tienda.falta_para_publicar(g uuid) returns text[]
language sql stable set search_path = pg_catalog, pg_temp
as $$ select array_remove(array[
    case when not exists (select 1 from tienda.fotos f where f.prenda_id = g) then 'foto' end,
    case when x.nombre like '[%' then 'nombre' end,
    case when x.color like '[%' then 'color' end,
    case when not a.modo_prueba and x.precio is null then 'precio' end,
    case when not a.modo_prueba and exists (select 1 from tienda.talles t where t.prenda_id = g and t.nombre is null) then 'talle' end,
    case when not exists (select 1 from tienda.talles t where t.prenda_id = g) then 'unidades' end], null)
from tienda.ajustes a left join tienda.prendas x on x.id = g $$;

create function tienda.viaje_json(viaje uuid) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('id', v.id, 'nombre', v.nombre, 'fecha', v.fecha) from tienda.viajes v where v.id = viaje $$;

-- La ve solo el equipo. Tiene la forma de cualquier otra foto, para mostrarla igual.
create function tienda.referencia_de(prenda uuid) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('clave', r.clave, 'formato', r.formato, 'ancho', r.ancho, 'alto', r.alto, 'anchos', to_jsonb(r.anchos), 'alternativo', '', 'focoX', 50, 'focoY', 30, 'plano', null)
from tienda.referencias r where r.prenda_id = prenda $$;

-- El costo lo ve solo quien administra. A quien vende le llega vacío.
create function tienda.prenda_interna(g tienda.prendas) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp
as $$ select tienda.prenda_json(g) || jsonb_build_object('codigo', g.codigo, 'referencia', tienda.referencia_de(g.id), 'proveedor', g.proveedor,
  'viaje', tienda.viaje_json(g.viaje_id), 'modelo', g.modelo, 'costo', case when tienda.administra() then g.costo end, 'notas', g.notas,
  'talles', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'codigo', t.codigo, 'nombre', t.nombre, 'medidas', t.medidas,
      'unidades', t.unidades, 'vendidas', t.vendidas, 'reservadas', t.reservadas) order by t.orden, t.id)
    from tienda.v_talles t where t.prenda_id = g.id), '[]')) $$;

create function tienda.unidades_de(prenda uuid) returns integer
language sql stable set search_path = pg_catalog, pg_temp
as $$ select coalesce(sum(t.unidades), 0)::integer from tienda.talles t where t.prenda_id = prenda $$;

-- Todo el stock, también lo vendido: va entero al teléfono, para buscar sin esperar. Por eso lleva solo lo que muestra la lista.
create function tienda.panel_prendas(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ declare ve_costos boolean := tienda.administra(); begin
  perform tienda.exigir_equipo();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'codigo', g.codigo, 'nombre', g.nombre, 'tipo', g.tipo, 'color', g.color, 'modelo', g.modelo, 'precio', g.precio, 'estado', g.estado,
      'proveedor', g.proveedor, 'viaje', g.viaje_id, 'costo', case when ve_costos then g.costo end, 'foto', f.j, 'referencia', case when f.j is null then tienda.referencia_de(g.id) end,
      'talles', coalesce(t.j, '[]')) order by g.creada_en desc, g.codigo desc, t.primero, g.id), '[]')
    from tienda.prendas g
    left join (select distinct on (x.prenda_id) x.prenda_id, tienda.foto_json(x) as j from tienda.fotos x order by x.prenda_id, x.orden, x.id) f on f.prenda_id = g.id
    left join (select x.prenda_id, min(x.codigo) as primero, jsonb_agg(jsonb_build_object('id', x.id, 'codigo', x.codigo, 'nombre', x.nombre, 'unidades', x.unidades, 'vendidas', x.vendidas, 'reservadas', x.reservadas) order by x.orden, x.id) as j
      from tienda.v_talles x group by x.prenda_id) t on t.prenda_id = g.id);
end $$;

create function tienda.panel_prenda(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (select tienda.prenda_interna(g) || jsonb_build_object(
      'combina', coalesce((select jsonb_agg(k.con_id order by k.orden) from tienda.combina k where k.prenda_id = g.id), '[]'),
      'conPedidos', exists (select 1 from tienda.pedido_prendas l where l.prenda_id = g.id), 'version', g.cambiada_en,
      -- Los otros colores del mismo modelo.
      'colores', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'codigo', c.codigo, 'nombre', c.nombre, 'color', c.color, 'precio', c.precio, 'estado', c.estado,
          'libres', (select coalesce(sum(t.unidades - t.vendidas - t.reservadas), 0) from tienda.v_talles t where t.prenda_id = c.id),
          'foto', coalesce((select tienda.foto_json(f) from tienda.fotos f where f.prenda_id = c.id order by f.orden, f.id limit 1), tienda.referencia_de(c.id))) order by c.creada_en, tienda.primera_etiqueta(c.id), c.id), '[]')
        from tienda.prendas c where c.modelo = g.modelo and c.id <> g.id),
      -- Las que volvieron con una falla y se dieron de baja. Si se arreglan, vuelven a estar para vender: ver arreglar_falla.
      'fallas', (select coalesce(jsonb_agg(jsonb_build_object('linea', l.id, 'talle', l.talle, 'volvio', l.devuelta_el, 'venta', o.id, 'numero', o.numero) order by l.devuelta_el, l.id), '[]')
        from tienda.pedido_prendas l join tienda.pedidos o on o.id = l.pedido_id where l.prenda_id = g.id and l.devolucion = 'falla' and l.talle_id is not null))
    from tienda.prendas g where g.id = (p ->> 'id')::uuid);
end $$;

-- El viaje que se eligió para una prenda. Uno nuevo se crea junto con ella; si ya había uno igual, es ese.
create function tienda.viaje_de(p jsonb) returns uuid
language plpgsql set search_path = pg_catalog, pg_temp
as $$ declare v uuid; v_nombre text := btrim(p #>> '{viajeNuevo,nombre}'); v_fecha date := (p #>> '{viajeNuevo,fecha}')::date; begin
  if p ->> 'viaje' is null and v_nombre is null then return null; end if;
  perform tienda.candado('viajes');
  if p ->> 'viaje' is not null then
    select x.id into v from tienda.viajes x where x.id = (p ->> 'viaje')::uuid;
    if not found then perform tienda.falla('no_esta_el_viaje'); end if;
    return v;
  end if;
  if v_fecha > tienda.hoy() then perform tienda.falla('fecha_invalida'); end if;
  select x.id into v from tienda.viajes x where lower(btrim(x.nombre)) = lower(v_nombre) and x.fecha = v_fecha;
  if found then return v; end if;
  if exists (select 1 from tienda.viajes x where lower(btrim(x.nombre)) = lower(v_nombre)) then perform tienda.falla('viaje_repetido'); end if;
  insert into tienda.viajes (nombre, fecha, creado_en, cambiado_en) values (v_nombre, v_fecha, tienda.ahora(), tienda.ahora()) returning id into v;
  perform tienda.anotar('viaje cargado', v, jsonb_build_object('nombre', v_nombre, 'fecha', v_fecha));
  return v;
end $$;

-- Dos prendas del mismo modelo no pueden ser del mismo color: sería una sola, con más unidades. Se llama con el candado de los modelos.
create function tienda.un_color_por_modelo(v_modelo uuid, v_color text, menos uuid) returns void
language plpgsql stable set search_path = pg_catalog, pg_temp
as $$ begin
  if exists (select 1 from tienda.prendas x where x.modelo = v_modelo and lower(btrim(x.color)) = lower(btrim(v_color)) and x.id is distinct from menos) then
    perform tienda.falla('color_repetido', to_jsonb(btrim(v_color)));
  end if;
end $$;

-- La dirección de una prenda en la tienda. Si ya la tiene otra, lleva un número detrás.
create function tienda.slug_libre(pedido text, menos uuid) returns text
language plpgsql set search_path = pg_catalog, pg_temp
as $$ declare v text := pedido; k integer := 1; begin
  perform tienda.candado('slug');
  while exists (select 1 from tienda.prendas x where x.slug = v and x.id is distinct from menos) loop k := k + 1; v := pedido || '-' || k; end loop;
  return v;
end $$;

-- `version` es la última vez que alguien guardó este formulario. Publicarla, sacarla o sumarle fotos no lo cambia: se puede hacer con la ficha abierta en otro teléfono.
create function tienda.guardar_prenda(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  una_vez jsonb := p || jsonb_build_object('intento', p -> 'nueva'); hecho jsonb;
  g tienda.prendas; antes jsonb; fila tienda.talles; t jsonb;
  tomadas integer; nuevas integer; n integer := 0; v_slug text; siguen uuid[] := '{}'; id_talle uuid; falta text[]; v_modelo uuid; v_codigo text; v_cambia_viaje boolean := p ? 'viaje' or p ? 'viajeNuevo';
begin
  perform tienda.exigir_equipo();
  if p ->> 'id' is null then
    -- `nueva` es el número con el que nace. Si la respuesta se perdió y se manda de nuevo, es la misma prenda y no otra.
    if p ->> 'nueva' is not null then
      hecho := tienda.ya_hecha(una_vez);
      if hecho is not null then return hecho; end if;
    end if;
    -- Es otro color de una que ya está cargada.
    if p ->> 'colorDe' is not null then
      perform tienda.candado('modelos');
      select x.modelo, x.codigo into v_modelo, v_codigo from tienda.prendas x where x.id = (p ->> 'colorDe')::uuid;
      if not found then perform tienda.falla('no_existe'); end if;
      perform tienda.un_color_por_modelo(v_modelo, p ->> 'color', null);
    end if;
    v_slug := tienda.slug_libre(p ->> 'slug', null);
    insert into tienda.prendas (id, codigo, slug, nombre, descripcion, tipo, color, modelo, precio, proveedor, viaje_id, costo, notas, creada_en, cambiada_en)
    values (coalesce((p ->> 'nueva')::uuid, gen_random_uuid()), v_codigo, v_slug, btrim(p ->> 'nombre'), coalesce(p ->> 'descripcion', ''), btrim(p ->> 'tipo'), btrim(p ->> 'color'), coalesce(v_modelo, gen_random_uuid()),
      (p ->> 'precio')::bigint, btrim(coalesce(p ->> 'proveedor', '')), tienda.viaje_de(p), case when tienda.administra() then (p ->> 'costo')::bigint end, btrim(coalesce(p ->> 'notas', '')),
      tienda.ahora(), tienda.ahora()) returning * into g;
  else
    -- Si cambia de color, el candado de los modelos va antes que la prenda: es el orden en que los traba quien une dos colores.
    if exists (select 1 from tienda.prendas x where x.id = (p ->> 'id')::uuid and lower(btrim(x.color)) <> lower(btrim(p ->> 'color'))) then perform tienda.candado('modelos'); end if;
    -- `no key`: quien la está comprando en este momento puede anotarla en su pedido sin esperar a que esto termine, y no se traban entre sí.
    select * into g from tienda.prendas x where x.id = (p ->> 'id')::uuid for no key update;
    if not found then perform tienda.falla('no_existe'); end if;
    -- La cambió otra persona, o ya se guardó y la respuesta no llegó. En los dos casos hay que mirar antes de seguir.
    if g.cambiada_en <> (p ->> 'version')::timestamptz then perform tienda.falla('cambio_en_el_medio'); end if;
    antes := jsonb_build_object('nombre', g.nombre, 'precio', g.precio, 'unidades', tienda.unidades_de(g.id));
    if lower(btrim(p ->> 'color')) <> lower(btrim(g.color)) then perform tienda.un_color_por_modelo(g.modelo, p ->> 'color', g.id); end if;
    -- La dirección acompaña al nombre hasta que se publica por primera vez. Después no cambia: ya la pueden haber compartido.
    v_slug := case when g.publicada_en is null and p ->> 'slug' is not null and (btrim(p ->> 'nombre'), btrim(p ->> 'color')) <> (g.nombre, g.color) then tienda.slug_libre(p ->> 'slug', g.id) else g.slug end;
    update tienda.prendas x set slug = v_slug, nombre = btrim(p ->> 'nombre'), descripcion = coalesce(p ->> 'descripcion', ''),
      tipo = btrim(p ->> 'tipo'), color = btrim(p ->> 'color'), precio = (p ->> 'precio')::bigint, cambiada_en = tienda.ahora(),
      proveedor = btrim(coalesce(p ->> 'proveedor', x.proveedor)), notas = btrim(coalesce(p ->> 'notas', x.notas)),
      viaje_id = case when v_cambia_viaje then tienda.viaje_de(p) else x.viaje_id end,
      costo = case when p ? 'costo' and tienda.administra() then (p ->> 'costo')::bigint else x.costo end
    where x.id = g.id returning * into g;
    perform 1 from tienda.talles x where x.prenda_id = g.id order by x.id for update;
    -- Una reserva que recién venció ya no cuenta, aunque todavía no haya pasado la limpieza.
    perform tienda.vencer(array(select r.pedido_id from tienda.reservas r join tienda.talles x on x.id = r.talle_id where x.prenda_id = g.id and r.liberada_en is null));
  end if;

  for t in select e.v from jsonb_array_elements(p -> 'talles') as e (v) loop
    if t ->> 'id' is null then
      insert into tienda.talles (prenda_id, nombre, medidas, unidades, orden)
      values (g.id, nullif(btrim(t ->> 'nombre'), ''), coalesce(t ->> 'medidas', ''), (t ->> 'libres')::integer, n)
      returning id into id_talle;
    else
      select * into fila from tienda.talles x where x.id = (t ->> 'id')::uuid and x.prenda_id = g.id;
      if not found then perform tienda.falla('no_existe'); end if;
      select count(*) into tomadas from tienda.reservas r where r.talle_id = fila.id and r.liberada_en is null;
      -- Se aplica la diferencia contra lo que se veía en pantalla: si mientras tanto entró un pedido, no se pisa.
      nuevas := fila.unidades + (t ->> 'libres')::integer - (t ->> 'libresVistas')::integer;
      if nuevas < tomadas then perform tienda.falla('unidades_tomadas', to_jsonb(coalesce(fila.nombre, ''))); end if;
      update tienda.talles x set nombre = nullif(btrim(t ->> 'nombre'), ''), medidas = coalesce(t ->> 'medidas', ''),
        unidades = nuevas, orden = n where x.id = fila.id;
      id_talle := fila.id;
    end if;
    siguen := siguen || id_talle; n := n + 1;
  end loop;
  if exists (select 1 from tienda.talles x join tienda.reservas r on r.talle_id = x.id
      where x.prenda_id = g.id and x.id <> all (siguen)) then
    perform tienda.falla('talle_con_pedidos');
  end if;
  delete from tienda.talles x where x.prenda_id = g.id and x.id <> all (siguen);

  delete from tienda.combina x where x.prenda_id = g.id;
  insert into tienda.combina (prenda_id, con_id, orden)
  select g.id, (e.v #>> '{}')::uuid, e.i from jsonb_array_elements(coalesce(p -> 'combina', '[]')) with ordinality as e (v, i)
  on conflict do nothing;

  if g.estado = 'publicada' then
    falta := tienda.falta_para_publicar(g.id);
    if cardinality(falta) > 0 then perform tienda.falla('falta', to_jsonb(falta)); end if;
  end if;
  perform tienda.anotar(case when antes is null then 'prenda creada' else 'prenda cambiada' end, g.id,
    jsonb_build_object('antes', antes, 'ahora', jsonb_build_object('nombre', g.nombre, 'precio', g.precio, 'unidades', tienda.unidades_de(g.id))));
  hecho := jsonb_build_object('id', g.id, 'slug', g.slug);
  return case when antes is null and p ->> 'nueva' is not null then tienda.hecha(una_vez, hecho) else hecho end;
end $$;

-- Une una prenda que ya estaba cargada a las del mismo modelo que otra. Los colores que ya compartía con ella siguen juntos.
create function tienda.unir_color(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare a tienda.prendas; b tienda.prendas; repetido text; begin
  perform tienda.exigir_equipo();
  perform tienda.candado('modelos');
  select * into a from tienda.prendas where id = (p ->> 'id')::uuid;
  if not found then perform tienda.falla('no_existe'); end if;
  select * into b from tienda.prendas where id = (p ->> 'con')::uuid;
  if not found then perform tienda.falla('no_existe'); end if;
  if a.modelo = b.modelo then return to_jsonb(true); end if;
  select x.color into repetido from tienda.prendas x join tienda.prendas y on lower(btrim(y.color)) = lower(btrim(x.color)) where x.modelo = a.modelo and y.modelo = b.modelo limit 1;
  if repetido is not null then perform tienda.falla('color_repetido', to_jsonb(repetido)); end if;
  perform 1 from tienda.prendas x where x.modelo = a.modelo order by x.id for no key update;
  update tienda.prendas set modelo = b.modelo where modelo = a.modelo;
  perform tienda.anotar('unida a otro color', a.id, jsonb_build_object('con', b.id));
  return to_jsonb(true);
end $$;

-- Deja de ser un color de ese modelo: queda como una prenda aparte.
create function tienda.separar_color(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  perform tienda.candado('modelos');
  update tienda.prendas set modelo = gen_random_uuid() where id = (p ->> 'id')::uuid;
  if not found then perform tienda.falla('no_existe'); end if;
  perform tienda.anotar('separada de los otros colores', (p ->> 'id')::uuid);
  return to_jsonb(true);
end $$;

create function tienda.publicar_prenda(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare falta text[]; v uuid := (p ->> 'id')::uuid; begin
  perform tienda.exigir_equipo();
  falta := tienda.falta_para_publicar(v);
  if cardinality(falta) > 0 then perform tienda.falla('falta', to_jsonb(falta)); end if;
  update tienda.prendas set estado = 'publicada', publicada_en = coalesce(publicada_en, tienda.ahora()) where id = v;
  if not found then perform tienda.falla('no_existe'); end if;
  perform tienda.anotar('prenda publicada', v);
  return to_jsonb(true);
end $$;

create function tienda.retirar_prenda(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  update tienda.prendas set estado = 'retirada' where id = (p ->> 'id')::uuid and estado = 'publicada';
  if not found then perform tienda.falla('no_existe'); end if;
  perform tienda.anotar('prenda sacada de la tienda', (p ->> 'id')::uuid);
  return to_jsonb(true);
end $$;

create function tienda.borrar_prenda(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare v uuid := (p ->> 'id')::uuid; claves jsonb; begin
  perform tienda.exigir_equipo();
  -- Los candados, en el mismo orden que al guardarla. Si justo la están comprando, una de las dos espera y ve lo que hizo la otra.
  perform 1 from tienda.prendas where id = v for no key update;
  perform 1 from tienda.talles t where t.prenda_id = v order by t.id for update;
  if exists (select 1 from tienda.pedido_prendas where prenda_id = v) then perform tienda.falla('prenda_con_pedidos'); end if;
  -- La foto de referencia es la misma en todos los colores: se borra con la última que la tiene.
  select coalesce(jsonb_agg(x.j), '[]') into claves from (
    select tienda.foto_json(f) as j from tienda.fotos f where f.prenda_id = v
    union all select tienda.referencia_de(v) from tienda.referencias r where r.prenda_id = v and not exists (select 1 from tienda.referencias o where o.clave = r.clave and o.prenda_id <> v)) x;
  delete from tienda.prendas where id = v;
  if not found then perform tienda.falla('no_existe'); end if;
  perform tienda.anotar('prenda borrada', v);
  return claves;
end $$;

-- Precios para las que todavía no tienen, de una sola vez. Si en el medio alguien le puso uno a alguna, no se guarda ninguno: hay que mirar de nuevo.
create function tienda.poner_precios(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare hecho jsonb; ids uuid[]; cuantas integer; begin
  perform tienda.exigir_administradora();
  hecho := tienda.ya_hecha(p);
  if hecho is not null then return hecho; end if;
  ids := array(select distinct (e.v ->> 'id')::uuid from jsonb_array_elements(p -> 'precios') as e (v) order by 1);
  if cardinality(ids) = 0 or cardinality(ids) <> jsonb_array_length(p -> 'precios') or exists (select 1 from jsonb_array_elements(p -> 'precios') as e (v) where coalesce((e.v ->> 'precio')::bigint, 0) <= 0) then
    perform tienda.falla('datos_incompletos');
  end if;
  perform 1 from tienda.prendas x where x.id = any (ids) order by x.id for no key update;
  update tienda.prendas x set precio = (e.v ->> 'precio')::bigint, cambiada_en = tienda.ahora() from jsonb_array_elements(p -> 'precios') as e (v) where x.id = (e.v ->> 'id')::uuid and x.precio is null;
  get diagnostics cuantas = row_count;
  if cuantas <> cardinality(ids) then perform tienda.falla('cambio_en_el_medio'); end if;
  perform tienda.anotar('precio puesto', (e.v ->> 'id')::uuid, jsonb_build_object('precio', (e.v ->> 'precio')::bigint)) from jsonb_array_elements(p -> 'precios') as e (v);
  return tienda.hecha(p, to_jsonb(cuantas));
end $$;

------------------------------------------------------------------------- Viajes

create function tienda.panel_viajes(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'nombre', v.nombre, 'fecha', v.fecha, 'version', v.cambiado_en,
      'prendas', (select count(*) from tienda.prendas g where g.viaje_id = v.id), 'unidades', u.unidades, 'libres', u.libres) order by v.fecha desc nulls last, v.creado_en desc, v.nombre desc), '[]')
    from tienda.viajes v cross join lateral (select coalesce(sum(t.unidades), 0)::integer as unidades, coalesce(sum(t.unidades - t.vendidas - t.reservadas), 0)::integer as libres
      from tienda.prendas g join tienda.v_talles t on t.prenda_id = g.id where g.viaje_id = v.id) u);
end $$;

create function tienda.guardar_viaje(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare v tienda.viajes; begin
  perform tienda.exigir_equipo();
  perform tienda.candado('viajes');
  if (p ->> 'fecha')::date > tienda.hoy() then perform tienda.falla('fecha_invalida'); end if;
  if exists (select 1 from tienda.viajes x where lower(btrim(x.nombre)) = lower(btrim(p ->> 'nombre')) and x.id is distinct from (p ->> 'id')::uuid) then perform tienda.falla('viaje_repetido'); end if;
  if p ->> 'id' is null then
    insert into tienda.viajes (nombre, fecha, creado_en, cambiado_en) values (btrim(p ->> 'nombre'), (p ->> 'fecha')::date, tienda.ahora(), tienda.ahora()) returning * into v;
  else
    select * into v from tienda.viajes x where x.id = (p ->> 'id')::uuid for update;
    if not found then perform tienda.falla('no_existe'); end if;
    if v.cambiado_en <> (p ->> 'version')::timestamptz then perform tienda.falla('cambio_en_el_medio'); end if;
    update tienda.viajes x set nombre = btrim(p ->> 'nombre'), fecha = (p ->> 'fecha')::date, cambiado_en = tienda.ahora() where x.id = v.id returning * into v;
  end if;
  perform tienda.anotar(case when p ->> 'id' is null then 'viaje cargado' else 'viaje cambiado' end, v.id, jsonb_build_object('nombre', v.nombre, 'fecha', v.fecha));
  return jsonb_build_object('id', v.id);
end $$;

create function tienda.borrar_viaje(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  perform tienda.candado('viajes');
  if exists (select 1 from tienda.prendas where viaje_id = (p ->> 'id')::uuid) then perform tienda.falla('viaje_con_prendas'); end if;
  delete from tienda.viajes where id = (p ->> 'id')::uuid;
  if not found then perform tienda.falla('no_existe'); end if;
  perform tienda.anotar('viaje borrado', (p ->> 'id')::uuid);
  return to_jsonb(true);
end $$;

-------------------------------------------------------------------------- Fotos

create function tienda.sumar_foto(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare f tienda.fotos; v uuid := (p ->> 'prenda')::uuid; begin
  perform tienda.exigir_equipo();
  perform 1 from tienda.prendas where id = v for no key update;
  if not found then perform tienda.falla('no_existe'); end if;
  -- La misma foto otra vez: un reintento que llegó antes de que terminara el primero.
  select * into f from tienda.fotos x where x.prenda_id = v and x.clave = p ->> 'clave';
  if found then return tienda.foto_json(f); end if;
  if (select count(*) from tienda.fotos x where x.prenda_id = v) >= 12 then perform tienda.falla('demasiadas_fotos'); end if;
  insert into tienda.fotos (prenda_id, clave, formato, ancho, alto, anchos, alternativo, plano, orden)
  values (v, p ->> 'clave', p ->> 'formato', (p ->> 'ancho')::integer, (p ->> 'alto')::integer,
    array(select (e.v #>> '{}')::integer from jsonb_array_elements(p -> 'anchos') as e (v)),
    coalesce(p ->> 'alternativo', ''), p ->> 'plano',
    coalesce((select max(x.orden) + 1 from tienda.fotos x where x.prenda_id = v), 0)) returning * into f;
  return tienda.foto_json(f);
end $$;

create function tienda.cambiar_foto(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  update tienda.fotos set alternativo = btrim(coalesce(p ->> 'alternativo', '')), plano = nullif(p ->> 'plano', ''),
    foco_x = (p ->> 'focoX')::smallint, foco_y = (p ->> 'focoY')::smallint where id = (p ->> 'id')::uuid;
  if not found then perform tienda.falla('no_existe'); end if;
  return to_jsonb(true);
end $$;

create function tienda.ordenar_fotos(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  update tienda.fotos f set orden = e.i from jsonb_array_elements(p -> 'ids') with ordinality as e (v, i)
  where f.id = (e.v #>> '{}')::uuid and f.prenda_id = (p ->> 'prenda')::uuid;
  return to_jsonb(true);
end $$;

-- Devuelve la foto borrada, y si su archivo todavía se usa en algún pedido.
create function tienda.quitar_foto(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare f tienda.fotos; begin
  perform tienda.exigir_equipo();
  select * into f from tienda.fotos where id = (p ->> 'id')::uuid;
  if not found then perform tienda.falla('no_existe'); end if;
  perform 1 from tienda.prendas where id = f.prenda_id for no key update;
  if (select g.estado = 'publicada' from tienda.prendas g where g.id = f.prenda_id)
     and (select count(*) from tienda.fotos x where x.prenda_id = f.prenda_id) = 1 then
    perform tienda.falla('ultima_foto');
  end if;
  delete from tienda.fotos where id = f.id;
  return tienda.foto_json(f) || jsonb_build_object('enPedidos',
    exists (select 1 from tienda.pedido_prendas l where l.foto ->> 'clave' = f.clave));
end $$;

------------------------------------------------------------------------ Ajustes

-- Solo para administradoras: acá se cambia a qué cuenta transfieren las clientas.
create function tienda.panel_ajustes(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_administradora();
  return tienda.ajustes_publicos() || (select jsonb_build_object('transferenciaDatos', a.transferencia_datos, 'zonasActivas', a.zonas_activas, 'cambioDias', a.cambio_dias, 'ultimaCopia', a.ultima_copia, 'desde', tienda.desde(), 'publicadas', (select count(*) from tienda.prendas g where g.estado = 'publicada'), 'version', a.cambiados_en,
      'zonas', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'nombre', z.nombre, 'precio', z.precio, 'plazo', z.plazo, 'activa', z.activa)
        order by z.orden, z.nombre) from tienda.zonas z), '[]')) from tienda.ajustes a);
end $$;

create function tienda.guardar_ajustes(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_administradora();
  perform tienda.candado('ajustes');
  -- Va la página entera: sin este control, quien la tenía abierta de antes desharía lo que guardó la otra.
  if (select a.cambiados_en from tienda.ajustes a) <> (p ->> 'version')::timestamptz then perform tienda.falla('cambio_en_el_medio'); end if;
  update tienda.ajustes set cambiados_en = tienda.ahora(),
    reserva_minutos = (p ->> 'reservaMinutos')::integer, reserva_efectivo_minutos = (p ->> 'reservaEfectivoMinutos')::integer,
    transferencia_activa = (p ->> 'transferencia')::boolean, transferencia_datos = coalesce(p ->> 'transferenciaDatos', ''),
    efectivo_activo = (p ->> 'efectivo')::boolean, retiro_activo = (p ->> 'retiro')::boolean,
    retiro_direccion = coalesce(p ->> 'retiroDireccion', ''), retiro_horario = coalesce(p ->> 'retiroHorario', ''),
    zonas_activas = (p ->> 'zonasActivas')::boolean, coordinar_activo = (p ->> 'coordinar')::boolean,
    whatsapp = regexp_replace(coalesce(p ->> 'whatsapp', ''), '[^0-9]', '', 'g'), instagram = coalesce(p ->> 'instagram', ''),
    cambios_texto = coalesce(p ->> 'cambiosTexto', ''), atencion_area = coalesce(p ->> 'atencionArea', ''),
    atencion_horario = coalesce(p ->> 'atencionHorario', ''), atencion_mail = coalesce(p ->> 'atencionMail', ''),
    cambio_dias = coalesce((p ->> 'cambioDias')::smallint, cambio_dias);
  delete from tienda.zonas z where z.id not in (select (e.v ->> 'id')::uuid from jsonb_array_elements(p -> 'zonas') as e (v) where e.v ->> 'id' is not null);
  insert into tienda.zonas (id, nombre, precio, plazo, activa, orden)
  select coalesce((e.v ->> 'id')::uuid, gen_random_uuid()), btrim(e.v ->> 'nombre'), (e.v ->> 'precio')::bigint, coalesce(e.v ->> 'plazo', ''),
    coalesce((e.v ->> 'activa')::boolean, true), e.i from jsonb_array_elements(p -> 'zonas') with ordinality as e (v, i)
  on conflict (id) do update set nombre = excluded.nombre, precio = excluded.precio, plazo = excluded.plazo,
    activa = excluded.activa, orden = excluded.orden;
  perform tienda.anotar('ajustes cambiados', null, p);
  return to_jsonb(true);
end $$;

-- Abre la tienda al público o la vuelve a cerrar. Va aparte de los ajustes: guardar otra cosa nunca la abre.
create function tienda.abrir_tienda(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_administradora();
  perform tienda.candado('ajustes');
  -- No toca `cambiados_en`: quien tenga los ajustes a medio editar los puede guardar igual.
  update tienda.ajustes set abierta = (p ->> 'abierta')::boolean;
  perform tienda.anotar(case when (p ->> 'abierta')::boolean then 'tienda abierta al público' else 'tienda cerrada al público' end, null);
  return to_jsonb(true);
end $$;

-- Los datos para transferir no son públicos: se ven solo dentro de un pedido.
create function tienda.datos_para_pagar(p jsonb) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select to_jsonb(a.transferencia_datos) from tienda.ajustes a, tienda.pedidos o
where o.codigo = p ->> 'codigo' and o.pago = 'transferencia' $$;

-- El formulario lo puede mandar cualquiera, con cualquier número: por eso dice de qué pedido se trata y si los datos son los mismos.
-- Del teléfono se comparan los últimos siete números, porque se escribe con y sin 0, 15 o 549.
create function tienda.panel_arrepentimientos(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'codigo', r.codigo, 'pedido', r.pedido, 'nombre', r.nombre, 'mail', r.mail,
      'telefono', r.telefono, 'detalle', r.detalle, 'creadoEn', r.creado_en, 'resueltoEn', r.resuelto_en,
      'pedidoId', o.id, 'mismoMail', o.mail = r.mail, 'mismoTelefono', right(o.telefono, 7) = right(nullif(r.telefono, ''), 7)) order by r.creado_en desc), '[]')
    from tienda.arrepentimientos r
    left join tienda.pedidos o on o.numero::text = regexp_replace(r.pedido, '[^0-9]', '', 'g'));
end $$;

create function tienda.resolver_arrepentimiento(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  update tienda.arrepentimientos set resuelto_en = tienda.ahora() where id = (p ->> 'id')::uuid and resuelto_en is null;
  if not found then perform tienda.falla('no_existe'); end if;
  perform tienda.olvidar_arrepentimientos();
  perform tienda.anotar('arrepentimiento resuelto', (p ->> 'id')::uuid);
  return to_jsonb(true);
end $$;

------------------------------------------------------------------ Medios de pago

create function tienda.panel_medios(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_equipo();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'nombre', m.nombre, 'web', m.web, 'activo', m.activo) order by m.orden, m.nombre), '[]') from tienda.medios m);
end $$;

-- Recibe la lista entera, y la que se veía al abrir la página (`vistos`): si otra la cambió en el medio, no la pisa.
-- Uno que ya se usó no se borra: deja de ofrecerse. Los dos de la web quedan siempre.
create function tienda.guardar_medios(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare quedan uuid[]; begin
  perform tienda.exigir_administradora();
  perform tienda.candado('medios');
  if p -> 'vistos' <> tienda.panel_medios() then perform tienda.falla('cambio_en_el_medio'); end if;
  if exists (select 1 from jsonb_array_elements(p -> 'medios') as e (v) group by lower(btrim(e.v ->> 'nombre')) having count(*) > 1) then perform tienda.falla('medio_repetido'); end if;
  quedan := array(select (e.v ->> 'id')::uuid from jsonb_array_elements(p -> 'medios') as e (v) where e.v ->> 'id' is not null);
  delete from tienda.medios m where m.id <> all (quedan) and m.web is null and not exists (select 1 from tienda.pagos x where x.medio_id = m.id)
    and not exists (select 1 from tienda.gastos x where x.medio_id = m.id) and not exists (select 1 from tienda.caja x where x.medio_id = m.id);
  update tienda.medios set activo = false where id <> all (quedan);
  -- En dos pasos, para que dos nombres se puedan intercambiar.
  update tienda.medios set nombre = id::text where id = any (quedan);
  update tienda.medios m set nombre = btrim(e.v ->> 'nombre'), activo = coalesce((e.v ->> 'activo')::boolean, true), orden = e.i
  from jsonb_array_elements(p -> 'medios') with ordinality as e (v, i) where m.id = (e.v ->> 'id')::uuid;
  -- Uno que se había sacado y vuelve con el mismo nombre es el mismo.
  insert into tienda.medios (nombre, orden) select btrim(e.v ->> 'nombre'), e.i from jsonb_array_elements(p -> 'medios') with ordinality as e (v, i) where e.v ->> 'id' is null
  on conflict (lower(btrim(nombre))) do update set activo = true, orden = excluded.orden;
  perform tienda.anotar('medios de pago cambiados', null, p - 'vistos');
  return to_jsonb(true);
end $$;

------------------------------------------------------------------------- Equipo

create function tienda.panel_equipo(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin
  perform tienda.exigir_administradora();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre, 'mail', u.mail, 'rol', e.rol, 'yo', e.id = cuentas.yo(), 'entra', u.clave <> '') order by e.rol, e.nombre), '[]')
    from tienda.equipo e join cuentas.personas u on u.id = e.id);
end $$;

-- Siempre queda alguien que administre y pueda entrar: quien todavía no eligió su contraseña no cuenta.
create function tienda.exigir_que_alguien_administre() returns void
language plpgsql set search_path = pg_catalog, pg_temp
as $$ begin
  if not exists (select 1 from tienda.equipo e join cuentas.personas u on u.id = e.id where e.rol = 'administradora' and u.clave <> '') then perform tienda.falla('ultima_administradora'); end if;
end $$;

-- Suma a alguien o le cambia el nombre y el rol. Si con ese mail no había una cuenta, queda creada sin contraseña, y nadie puede entrar hasta que la elija con un enlace.
create function tienda.guardar_persona(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare v uuid := (p ->> 'id')::uuid; v_mail text := lower(btrim(coalesce(p ->> 'mail', ''))); begin
  perform tienda.exigir_administradora();
  perform tienda.candado('equipo');
  if v is null then
    if v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform tienda.falla('mail_invalido'); end if;
    insert into cuentas.personas (mail, invitada) values (v_mail, true) on conflict (mail) do update set invitada = true returning id into v;
  end if;
  insert into tienda.equipo (id, nombre, rol) values (v, btrim(p ->> 'nombre'), p ->> 'rol')
  on conflict (id) do update set nombre = excluded.nombre, rol = excluded.rol;
  perform tienda.exigir_que_alguien_administre();
  perform tienda.anotar('persona del equipo', v, jsonb_build_object('rol', p ->> 'rol'));
  return (select jsonb_build_object('id', u.id, 'entra', u.clave <> '') from cuentas.personas u where u.id = v);
end $$;

-- Un enlace para que alguien del equipo elija su contraseña, para pasárselo en mano. Llega solo su huella: el enlace lo conoce quien lo pidió.
-- El anterior deja de servir. Usarlo no da el mail por confirmado, porque no pasó por su casilla.
create function tienda.dar_acceso(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare v uuid; begin
  perform tienda.exigir_administradora();
  if coalesce(p ->> 'huella', '') !~ '^[0-9a-f]{64}$' then raise exception 'Falta la huella del enlace'; end if;
  select e.id into v from tienda.equipo e where e.id = (p ->> 'id')::uuid;
  if v is null then perform tienda.falla('no_existe'); end if;
  delete from cuentas.enlaces l where l.persona_id = v and not l.por_mail;
  insert into cuentas.enlaces (huella, persona_id, por_mail, vence_en) values (p ->> 'huella', v, false, now() + interval '3 days');
  perform tienda.anotar('enlace para entrar', v);
  return to_jsonb(true);
end $$;

-- Le queda una cuenta común, como la de cualquier clienta. Se cierra en todos sus teléfonos, y el enlace que tuviera sin usar deja de servir:
-- si más adelante vuelve al equipo, no entra nadie con lo de antes.
create function tienda.sacar_persona(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare v uuid := (p ->> 'id')::uuid; begin
  perform tienda.exigir_administradora();
  perform tienda.candado('equipo');
  delete from tienda.equipo where id = v;
  if not found then perform tienda.falla('no_existe'); end if;
  perform tienda.exigir_que_alguien_administre();
  delete from cuentas.sesiones where persona_id = v;
  delete from cuentas.enlaces where persona_id = v and not por_mail;
  update cuentas.personas set invitada = false where id = v;
  perform tienda.anotar('persona fuera del equipo', v);
  return to_jsonb(true);
end $$;
