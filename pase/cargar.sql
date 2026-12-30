-- Pasa a la tienda lo que sacó sacar.sql: prendas, clientas, ventas, cobros, gastos y caja. Se usa una sola vez, sobre una tienda recién creada.
-- Entra todo o no entra nada. Al final compara contra lo que había, prenda por prenda, venta por venta, mes por mes y medio por medio: si algo no da igual, se deshace solo.
-- Cada fila conserva su identificación y su número: FR-0012 pasa a escribirse FR-012, y la venta 8 sigue siendo la 8.
-- Las prendas entran sin publicar, porque les faltan las fotos. Se suben desde el panel.

create or replace function pg_temp.t(t text) returns text language sql immutable as $$ select btrim(coalesce(t, '')) $$;
create or replace function pg_temp.centavos(n numeric) returns bigint language sql immutable as $$ select round(n * 100)::bigint $$;
create or replace function pg_temp.numeros(t text) returns text language sql immutable as $$ select regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g') $$;
create or replace function pg_temp.usuario(t text) returns text language sql immutable as $$ select regexp_replace(btrim(coalesce(t, '')), '^@', '') $$;
create or replace function pg_temp.medio(t text) returns text language sql immutable as $$ select coalesce(nullif(btrim(t), ''), 'Sin anotar') $$;
-- La dirección de la prenda en la tienda. Es la misma cuenta que slugDe, en app/dominio/texto.ts.
create or replace function pg_temp.enlace(t text) returns text language sql immutable as $$
  select coalesce(nullif(btrim(left(btrim(regexp_replace(lower(regexp_replace(normalize(t, NFD), '[\u0300-\u036f]', '', 'g')), '[^a-z0-9]+', '-', 'g'), '-'), 60), '-'), ''), 'prenda') $$;

create or replace function pg_temp.codigo(n integer) returns text language sql immutable as $$ select 'FR-' || lpad(n::text, greatest(3, length(n::text)), '0') $$;

-- `entregadas_hasta`: froda-sistema deja vender sin anotar la entrega. Las ventas pagas sin ese dato, hasta ese día, se toman como entregadas el día de la venta. Las demás quedan para entregar.
create or replace function pg_temp.pasar(p jsonb, entregadas_hasta date default null) returns jsonb
language plpgsql as $$
declare g record; v_enlace text; n integer; mal jsonb; cuantos integer; v_modelo uuid; v_viaje uuid;
begin
  if exists (select 1 from tienda.prendas) or exists (select 1 from tienda.viajes) or exists (select 1 from tienda.pedidos) or exists (select 1 from tienda.fichas) or exists (select 1 from tienda.pagos)
     or exists (select 1 from tienda.gastos) or exists (select 1 from tienda.caja) then
    raise exception 'La tienda ya tiene datos. El pase va sobre una recién creada.';
  end if;
  if not coalesce(p ?& array['negocios', 'equipo', 'listas', 'prendas', 'clientas', 'ventas', 'items', 'pagos', 'gastos', 'caja'], false) then raise exception 'Al archivo le faltan datos. Tiene que ser el resultado entero de sacar.sql.'; end if;
  if jsonb_array_length(p -> 'negocios') <> 1 then raise exception 'El archivo tiene que traer un solo negocio, el que usa los códigos FR.'; end if;

  create temp table de_prendas on commit drop as select * from jsonb_to_recordset(p -> 'prendas') as x (id uuid, numero integer, codigo text, nombre text, categoria text, talle text, color text,
    proveedor text, fecha_compra date, costo numeric, precio numeric, stock integer, foto text, notas text, archivada boolean, creado timestamptz, actualizado timestamptz);
  create temp table de_clientas on commit drop as select * from jsonb_to_recordset(p -> 'clientas') as x (id uuid, nombre text, whatsapp text, instagram text, email text, localidad text, talles text, notas text,
    acepta_datos boolean, creado timestamptz, actualizado timestamptz);
  create temp table de_ventas on commit drop as select * from jsonb_to_recordset(p -> 'ventas') as x (id uuid, numero integer, fecha date, clienta_id uuid, canal text, estado text, descuento numeric, envio_forma text,
    envio_cobrado numeric, fecha_entrega date, notas text, creado timestamptz, actualizado timestamptz);
  create temp table de_items on commit drop as select * from jsonb_to_recordset(p -> 'items') as x (id uuid, venta_id uuid, prenda_id uuid, cantidad integer, precio numeric, costo numeric, devuelta boolean, fecha_devolucion date);
  create temp table de_pagos on commit drop as select * from jsonb_to_recordset(p -> 'pagos') as x (id uuid, venta_id uuid, fecha date, tipo text, monto numeric, medio text, descripcion text, creado timestamptz);
  create temp table de_gastos on commit drop as select * from jsonb_to_recordset(p -> 'gastos') as x (id uuid, fecha date, categoria text, descripcion text, monto numeric, medio text, notas text, creado timestamptz);
  create temp table de_caja on commit drop as select * from jsonb_to_recordset(p -> 'caja') as x (id uuid, fecha date, medio text, tipo text, monto numeric, nota text, creado timestamptz);

  -- Lo que acá no entra se avisa antes de empezar y diciendo dónde está. Ningún texto se corta en silencio.
  select jsonb_agg(x.falla order by x.falla), count(*) into mal, cuantos from (
    select format('%s: %s ocupa %s letras y entran %s', x.quien, x.que, length(btrim(x.texto)), x.tope) as falla from (
      select a.codigo as quien, y.* from pg_temp.de_prendas a cross join lateral (values ('el nombre', a.nombre, 120), ('la categoría', a.categoria, 40), ('el talle', a.talle, 20), ('el color', a.color, 40),
        ('el proveedor', a.proveedor, 80), ('la nota', a.notas, 1000)) y (que, texto, tope)
      union all select left(a.nombre, 40), y.* from pg_temp.de_clientas a cross join lateral (values ('el nombre', a.nombre, 120), ('el Instagram', pg_temp.usuario(a.instagram), 40), ('el mail', a.email, 200),
        ('la localidad', a.localidad, 80), ('los talles', a.talles, 80), ('la nota', a.notas || coalesce(a.whatsapp, ''), 1980)) y (que, texto, tope)
      union all select 'Venta ' || a.numero, y.* from pg_temp.de_ventas a cross join lateral (values ('la forma de envío', a.envio_forma, 60), ('la nota', a.notas || coalesce(a.canal, ''), 980)) y (que, texto, tope)
      union all select format('Gasto del %s, «%s»', to_char(a.fecha, 'DD/MM/YYYY'), left(a.descripcion, 30)), y.* from pg_temp.de_gastos a
        cross join lateral (values ('el detalle con su nota', a.descripcion || coalesce(a.notas, ''), 197), ('la categoría', a.categoria, 40)) y (que, texto, tope)
      union all select format('Cobro del %s', to_char(a.fecha, 'DD/MM/YYYY')), 'el detalle', a.descripcion, 200 from pg_temp.de_pagos a
      union all select format('Caja del %s', to_char(a.fecha, 'DD/MM/YYYY')), 'la nota', a.nota, 200 from pg_temp.de_caja a
      union all select 'Medio de pago', 'el nombre', a.medio, 40 from (select medio from pg_temp.de_pagos union select medio from pg_temp.de_gastos union select medio from pg_temp.de_caja
        union select l ->> 'nombre' from jsonb_array_elements(p -> 'listas') l where l ->> 'tipo' = 'medio_pago') a) x
    where length(btrim(x.texto)) > x.tope
    union all select format('Cobro del %s: es un reintegro de $ %s que no dice de qué venta', to_char(a.fecha, 'DD/MM/YYYY'), a.monto) from pg_temp.de_pagos a where a.venta_id is null and a.tipo = 'reintegro') x;
  if cuantos > 0 then raise exception 'Antes de pasar, esto se corrige en froda-sistema: %', mal; end if;

  update tienda.ajustes set cambio_dias = (p #>> '{negocios,0,plazo_cambio_dias}')::smallint;

  -- Los medios de pago de su lista quedan para usar. Los que solo aparecen en cuentas viejas entran apagados.
  insert into tienda.medios (nombre, activo, orden)
  select x.nombre, x.activo, (select coalesce(max(m.orden), 0) from tienda.medios m) + row_number() over (order by x.activo desc, x.orden, x.nombre) from (
    select distinct on (lower(y.nombre)) y.nombre, y.activo, y.orden from (
      select btrim(l ->> 'nombre') as nombre, true as activo, (l ->> 'orden')::integer as orden from jsonb_array_elements(p -> 'listas') l where l ->> 'tipo' = 'medio_pago'
      union all select pg_temp.medio(a.medio), false, 0 from (select medio from pg_temp.de_pagos union select medio from pg_temp.de_gastos union select medio from pg_temp.de_caja) a) y
    order by lower(y.nombre), y.activo desc, y.orden) x
  where not exists (select 1 from tienda.medios m where lower(btrim(m.nombre)) = lower(x.nombre));

  -- Allá cada prenda tiene su fecha de compra. Acá las que se compraron el mismo día son de un viaje, con un nombre que después se puede cambiar.
  insert into tienda.viajes (nombre, fecha) select 'Compra del ' || to_char(x.fecha_compra, 'DD/MM/YYYY'), x.fecha_compra from (select distinct fecha_compra from pg_temp.de_prendas where fecha_compra is not null) x;

  insert into tienda.codigos (codigo) select pg_temp.codigo(x.numero) from pg_temp.de_prendas x;
  -- Un precio o un costo en cero, allá, es un dato que falta.
  for g in select * from pg_temp.de_prendas order by numero loop
    v_enlace := pg_temp.enlace(g.nombre); n := 1;
    while exists (select 1 from tienda.prendas x where x.slug = v_enlace) loop n := n + 1; v_enlace := pg_temp.enlace(g.nombre) || '-' || n; end loop;
    select v.id into v_viaje from tienda.viajes v where v.fecha = g.fecha_compra;
    -- Lo mismo en otro color es el mismo modelo: igual nombre, tipo, proveedor y viaje. Con un nombre de una sola palabra ("Vestido") no se puede saber, y con el mismo color puede ser otro talle: quedan aparte.
    select x.modelo into v_modelo from tienda.prendas x where lower(x.nombre) = lower(btrim(g.nombre)) and x.nombre ~ '\s' and x.viaje_id = v_viaje and lower(x.proveedor) = lower(pg_temp.t(g.proveedor))
      and lower(x.tipo) = lower(coalesce(nullif(btrim(g.categoria), ''), '[TIPO]')) and pg_temp.t(g.color) <> '' and x.color <> '[COLOR]'
      and not exists (select 1 from tienda.prendas y where y.modelo = x.modelo and lower(y.color) = lower(btrim(g.color))) order by length(x.codigo), x.codigo limit 1;
    insert into tienda.prendas (id, codigo, slug, nombre, tipo, color, modelo, precio, estado, proveedor, viaje_id, costo, notas, creada_en, cambiada_en)
    values (g.id, pg_temp.codigo(g.numero), v_enlace, btrim(g.nombre), coalesce(nullif(btrim(g.categoria), ''), '[TIPO]'), coalesce(nullif(btrim(g.color), ''), '[COLOR]'), coalesce(v_modelo, gen_random_uuid()), nullif(pg_temp.centavos(g.precio), 0),
      case when g.archivada then 'retirada' else 'borrador' end, pg_temp.t(g.proveedor), v_viaje, nullif(pg_temp.centavos(g.costo), 0), pg_temp.t(g.notas), g.creado, g.actualizado);
  end loop;
  -- Allá se guarda lo que queda para vender. Acá, todas las unidades; lo vendido y lo reservado se cuentan aparte.
  insert into tienda.talles (prenda_id, nombre, unidades)
  select a.id, nullif(btrim(a.talle), ''), a.stock + coalesce((select sum(i.cantidad) from pg_temp.de_items i join pg_temp.de_ventas v on v.id = i.venta_id
    where i.prenda_id = a.id and not i.devuelta and v.estado <> 'cancelada'), 0) from pg_temp.de_prendas a;

  -- Un WhatsApp que tiene más números que un teléfono (dos juntos, por ejemplo) no se pierde: queda en las notas.
  insert into tienda.fichas (id, nombre, telefono, instagram, mail, localidad, talles, notas, acepta_datos, creada_en, cambiada_en)
  select a.id, btrim(a.nombre), case when length(pg_temp.numeros(a.whatsapp)) <= 15 then pg_temp.numeros(a.whatsapp) else '' end, pg_temp.usuario(a.instagram), lower(pg_temp.t(a.email)), pg_temp.t(a.localidad), pg_temp.t(a.talles),
    btrim(pg_temp.t(a.notas) || case when length(pg_temp.numeros(a.whatsapp)) > 15 then E'\nWhatsApp: ' || btrim(a.whatsapp) else '' end, E' \n'), a.acepta_datos, a.creado, a.actualizado
  from pg_temp.de_clientas a;

  -- Cómo queda cada venta. `confirmada` es una venta hecha: entregada, si tiene la fecha o si todavía debe; si está paga y nadie anotó la entrega, queda para entregar.
  -- Una reserva que ya estaba paga, acá es una venta. Un descuento más grande que lo que quedó después de una devolución vale hasta ahí: una venta no da menos que cero.
  create temp table quedan on commit drop as
  select y.*, case when y.era = 'cancelada' or (y.era = 'reservada' and y.prendas = 0) then 'cancelado' when y.era = 'reservada' and not (y.cobrado > 0 and y.cobrado >= y.total) then 'reservado'
      when y.entregada is not null or y.cobrado < y.total or y.prendas = 0 then 'entregado' else 'pagado' end as estado
  from (select v.id, v.numero, v.estado as era, i.prendas, i.subtotal, least(pg_temp.centavos(v.descuento), i.subtotal) as descuento, pg_temp.centavos(v.envio_cobrado) as envio,
      i.subtotal - least(pg_temp.centavos(v.descuento), i.subtotal) + pg_temp.centavos(v.envio_cobrado) as total, c.cobrado, c.ultimo,
      coalesce(v.fecha_entrega, case when v.estado = 'confirmada' and v.fecha <= entregadas_hasta then v.fecha end) as entregada
    from pg_temp.de_ventas v
    cross join lateral (select coalesce(sum(x.cantidad), 0)::integer as prendas, coalesce(sum(pg_temp.centavos(x.precio) * x.cantidad), 0)::bigint as subtotal from pg_temp.de_items x where x.venta_id = v.id and not x.devuelta) i
    cross join lateral (select coalesce(sum(case x.tipo when 'reintegro' then -1 else 1 end * pg_temp.centavos(x.monto)), 0)::bigint as cobrado, max(x.creado) as ultimo from pg_temp.de_pagos x where x.venta_id = v.id) c) y;

  insert into tienda.pedidos (id, numero, intento, canal, ficha_id, estado, nombre, mail, telefono, entrega, subtotal, descuento, envio, total, envio_forma, vence_en, creado_en, pagado_en, cambiado_en, fecha, entregada_el, hubo_entrega, notas)
  select v.id, v.numero, v.id, x.canal, v.clienta_id, q.estado, coalesce(f.nombre, ''), coalesce(f.mail, ''), coalesce(f.telefono, ''), case when pg_temp.t(v.envio_forma) <> '' or q.envio > 0 then 'coordinar' else 'retiro' end,
    q.subtotal, q.descuento, q.envio, q.total, pg_temp.t(v.envio_forma), 'infinity', v.creado, case when q.estado in ('pagado', 'entregado') and q.cobrado >= q.total then coalesce(q.ultimo, v.creado) end, v.actualizado, v.fecha,
    case when q.estado = 'entregado' then q.entregada end, q.estado = 'entregado', btrim(pg_temp.t(v.notas) || case when x.canal = 'otro' and pg_temp.t(v.canal) <> '' then E'\nCanal: ' || btrim(v.canal) else '' end, E' \n')
  from pg_temp.de_ventas v join pg_temp.quedan q on q.id = v.id left join tienda.fichas f on f.id = v.clienta_id
  cross join lateral (select case when lower(pg_temp.t(v.canal)) in ('showroom', 'whatsapp', 'instagram') then lower(btrim(v.canal)) else 'otro' end as canal) x;

  -- Allá, tres unidades iguales van en un renglón. Acá cada una va en el suyo, para poder devolver una sola.
  insert into tienda.pedido_prendas (id, pedido_id, prenda_id, talle_id, nombre, color, talle, precio, costo, devuelta_el, devolucion, orden)
  select case when u = 1 then i.id else gen_random_uuid() end, i.venta_id, a.id, t.id, a.nombre, a.color, t.nombre, pg_temp.centavos(i.precio), nullif(pg_temp.centavos(i.costo), 0),
    case when i.devuelta then coalesce(i.fecha_devolucion, v.fecha) end, case when i.devuelta then 'vuelve' end, (row_number() over (partition by i.venta_id order by length(a.codigo), a.codigo, i.id, u))::integer - 1
  from pg_temp.de_items i join pg_temp.de_ventas v on v.id = i.venta_id join tienda.prendas a on a.id = i.prenda_id join tienda.talles t on t.prenda_id = a.id cross join lateral generate_series(1, i.cantidad) u;
  insert into tienda.reservas (talle_id, cupo, pedido_id, creada_en)
  select l.talle_id, row_number() over (partition by l.talle_id order by o.creado_en, l.id), o.id, o.creado_en
  from tienda.pedido_prendas l join tienda.pedidos o on o.id = l.pedido_id where l.devuelta_el is null and o.estado <> 'cancelado';

  insert into tienda.pagos (id, pedido_id, fecha, tipo, monto, medio_id, detalle, creado_en)
  select a.id, a.venta_id, a.fecha, case when a.venta_id is null then 'otro' when a.tipo = 'seña' then 'sena' when a.tipo = 'otro_ingreso' then 'saldo' else a.tipo end, pg_temp.centavos(a.monto), m.id, pg_temp.t(a.descripcion), a.creado
  from pg_temp.de_pagos a join tienda.medios m on lower(btrim(m.nombre)) = lower(pg_temp.medio(a.medio));
  insert into tienda.gastos (id, fecha, categoria, detalle, monto, medio_id, creado_en)
  select a.id, a.fecha, pg_temp.t(a.categoria), btrim(a.descripcion) || coalesce(' · ' || nullif(btrim(a.notas), ''), ''), pg_temp.centavos(a.monto), m.id, a.creado
  from pg_temp.de_gastos a join tienda.medios m on lower(btrim(m.nombre)) = lower(pg_temp.medio(a.medio));
  insert into tienda.caja (id, fecha, tipo, monto, medio_id, nota, creado_en)
  select a.id, a.fecha, a.tipo, pg_temp.centavos(a.monto), m.id, pg_temp.t(a.nota), a.creado
  from pg_temp.de_caja a join tienda.medios m on lower(btrim(m.nombre)) = lower(pg_temp.medio(a.medio));

  -- La numeración sigue después de la última. Las ventas nuevas arrancan en 1001, o más arriba si ya se pasó.
  perform setval('tienda.numero_prenda', greatest(1, (select max(numero) from pg_temp.de_prendas))::bigint, exists (select 1 from tienda.prendas));
  perform setval('tienda.numero_pedido', greatest(1000, (select max(numero) from tienda.pedidos))::bigint);

  -- La comparación. «Antes» sale del archivo, con las cuentas de froda-sistema (sus vistas prendas_estado y ventas_resumen). «Ahora» sale de la tienda, con las mismas que usa el panel.
  with viejas as (
    select v.id, v.numero, v.clienta_id, to_char(v.fecha, 'YYYY-MM') as mes, coalesce(i.subtotal, 0) as subtotal, coalesce(i.costo, 0) as costo, greatest(coalesce(i.subtotal, 0) - v.descuento, 0) as neto, v.envio_cobrado as envio, coalesce(c.cobrado, 0) as cobrado,
      v.estado = 'confirmada' or (v.estado = 'reservada' and coalesce(i.prendas > 0 and c.cobrado > 0 and c.cobrado >= greatest(i.subtotal - v.descuento, 0) + v.envio_cobrado, false)) as vendida, v.estado = 'reservada' as reservada
    from pg_temp.de_ventas v
    left join (select venta_id, sum(cantidad) as prendas, sum(precio * cantidad) as subtotal, sum(costo * cantidad) as costo from pg_temp.de_items where not devuelta group by venta_id) i on i.venta_id = v.id
    left join (select venta_id, sum(case when tipo = 'reintegro' then -monto else monto end) as cobrado from pg_temp.de_pagos group by venta_id) c on c.venta_id = v.id
  ), antes as (
    select 'prenda' as que, pg_temp.codigo(substring(a.codigo from '[0-9]+$')::integer) as cual, array[a.stock, coalesce(sum(i.cantidad) filter (where v.reservada and not v.vendida), 0), coalesce(sum(i.cantidad) filter (where v.vendida), 0), a.precio, a.costo]::numeric[] as cuanto
      from pg_temp.de_prendas a left join pg_temp.de_items i on i.prenda_id = a.id and not i.devuelta left join viejas v on v.id = i.venta_id group by a.id, a.codigo, a.stock, a.precio, a.costo
    union all select 'venta', v.numero::text, array[v.subtotal, v.costo, v.neto + v.envio, v.cobrado, v.vendida::integer] from viejas v
    union all select 'vendido', v.mes, array[sum(v.neto)] from viejas v where v.vendida group by v.mes
    union all select 'clienta', a.nombre || ' ' || a.id, array[(select count(*) from viejas v where v.clienta_id = a.id)] from pg_temp.de_clientas a
    union all select 'ingresos', to_char(fecha, 'YYYY-MM'), array[sum(case when tipo = 'reintegro' then -monto else monto end)] from pg_temp.de_pagos group by 2
    union all select 'gastos', to_char(fecha, 'YYYY-MM'), array[sum(monto)] from pg_temp.de_gastos group by 2
    union all select 'caja', lower(pg_temp.medio(x.medio)), array[sum(x.monto)] from (select medio, case when tipo = 'reintegro' then -monto else monto end as monto from pg_temp.de_pagos
      union all select medio, -monto from pg_temp.de_gastos union all select medio, monto from pg_temp.de_caja) x group by 2
    union all select 'cuántos', x.que, array[x.n] from (values ('prendas', jsonb_array_length(p -> 'prendas')), ('clientas', jsonb_array_length(p -> 'clientas')), ('ventas', jsonb_array_length(p -> 'ventas')),
      ('cobros', jsonb_array_length(p -> 'pagos')), ('gastos', jsonb_array_length(p -> 'gastos')), ('movimientos de caja', jsonb_array_length(p -> 'caja'))) x (que, n)
  ), ahora as (
    select 'prenda' as que, a.codigo as cual, array[t.unidades - t.vendidas - t.reservadas, t.reservadas, t.vendidas, coalesce(a.precio, 0) / 100.0, coalesce(a.costo, 0) / 100.0]::numeric[] as cuanto from tienda.prendas a join tienda.v_talles t on t.prenda_id = a.id
    union all select 'venta', o.numero::text, array[o.subtotal / 100.0, (select coalesce(sum(l.costo), 0) from tienda.pedido_prendas l where l.pedido_id = o.id and l.devuelta_el is null) / 100.0, o.total / 100.0, tienda.cobrado(o.id) / 100.0,
      (o.estado in ('pagado', 'entregado'))::integer] from tienda.pedidos o
    union all select 'vendido', to_char(o.fecha, 'YYYY-MM'), array[sum(o.subtotal - o.descuento) / 100.0] from tienda.pedidos o where o.estado in ('pagado', 'entregado') group by 2
    union all select 'clienta', f.nombre || ' ' || f.id, array[(select count(*) from tienda.pedidos o where o.ficha_id = f.id)] from tienda.fichas f
    union all select case x.tipo when 'gasto' then 'gastos' else 'ingresos' end, to_char(x.fecha, 'YYYY-MM'), array[sum(case x.tipo when 'gasto' then -x.monto else x.monto end) / 100.0] from tienda.v_plata x where x.tipo not in ('retiro', 'aporte', 'ajuste') group by 1, 2
    union all select 'caja', lower(btrim(m.nombre)), array[sum(x.monto) / 100.0] from tienda.v_plata x join tienda.medios m on m.id = x.medio_id group by 2
    union all select 'cuántos', x.que, array[x.n] from (values ('prendas', (select count(*) from tienda.prendas)), ('clientas', (select count(*) from tienda.fichas)), ('ventas', (select count(*) from tienda.pedidos)),
      ('cobros', (select count(*) from tienda.pagos)), ('gastos', (select count(*) from tienda.gastos)), ('movimientos de caja', (select count(*) from tienda.caja))) x (que, n)
  )
  select jsonb_agg(jsonb_build_object('que', que, 'cual', cual, 'antes', a.cuanto, 'ahora', b.cuanto) order by que, cual), count(*) into mal, cuantos
  from antes a full join ahora b using (que, cual) where a.cuanto is distinct from b.cuanto;
  if cuantos > 0 then raise exception 'No da igual y no se pasó nada: %', mal; end if;

  -- En la historia de cada venta queda de dónde vino: lo de antes no está anotado acá.
  perform tienda.anotar('vino del sistema anterior', o.id) from tienda.pedidos o;
  perform tienda.anotar('pase desde froda-sistema', null, jsonb_build_object('prendas', jsonb_array_length(p -> 'prendas'), 'ventas', jsonb_array_length(p -> 'ventas')));
  return jsonb_build_object(
    'prendas', (select count(*) from tienda.prendas), 'paraVender', (select coalesce(sum(unidades - vendidas - reservadas), 0) from tienda.v_talles), 'clientas', (select count(*) from tienda.fichas),
    'ventas', (select count(*) from tienda.pedidos), 'cobros', (select count(*) from tienda.pagos), 'gastos', (select count(*) from tienda.gastos), 'caja', (select count(*) from tienda.caja),
    'paraEntregar', (select count(*) from tienda.pedidos where estado = 'pagado'),
    -- Lo que hay que completar antes de publicar cada prenda.
    'falta', (select jsonb_build_object('precio', count(*) filter (where a.precio is null), 'costo', count(*) filter (where a.costo is null), 'talle', count(*) filter (where t.nombre is null), 'color', count(*) filter (where a.color = '[COLOR]'),
      'tipo', count(*) filter (where a.tipo = '[TIPO]')) from tienda.prendas a join tienda.talles t on t.prenda_id = a.id where a.estado <> 'retirada'),
    -- Ventas para mirar una por una: el número no cambió, pero acá se leen distinto.
    'revisar', (select coalesce(jsonb_agg(jsonb_build_object('venta', q.numero, 'por', x.por) order by q.numero), '[]') from pg_temp.quedan q join pg_temp.de_ventas v on v.id = q.id cross join lateral (values
      (pg_temp.centavos(v.descuento) > q.descuento, 'Tenía más descuento que lo que quedó después de una devolución. Ahora vale hasta ahí.'),
      (q.era = 'reservada' and q.estado in ('pagado', 'entregado'), 'Era una reserva y ya estaba paga. Ahora es una venta.'),
      (q.estado = 'cancelado' and q.cobrado > 0, 'Está cancelada y no figura que se haya devuelto lo cobrado. Aparece a favor de la clienta.'),
      (q.estado <> 'cancelado' and q.cobrado > q.total, 'Se cobró de más. Aparece a favor de la clienta.'),
      (q.cobrado < 0, 'Se devolvió más de lo que se había cobrado.'),
      (v.clienta_id is null and case q.estado when 'cancelado' then 0 else q.total end <> q.cobrado, 'Queda plata pendiente y no dice de quién es. Ponele la clienta, así aparece en su cuenta.')) x (si, por) where x.si),
    -- Las que quedaron como un mismo modelo, para confirmar que lo sean.
    'colores', (select coalesce(jsonb_agg(x.codigos order by x.codigos), '[]') from (select string_agg(a.codigo, ', ' order by length(a.codigo), a.codigo) as codigos from tienda.prendas a group by a.modelo having count(*) > 1) x),
    -- Las fotos no viajan: allá están en otro lado. Con esto se sabe cuál es de cada prenda.
    'fotos', (select coalesce(jsonb_agg(jsonb_build_object('codigo', pg_temp.codigo(a.numero), 'foto', a.foto) order by a.numero), '[]') from pg_temp.de_prendas a where pg_temp.t(a.foto) <> ''),
    'equipo', p -> 'equipo');
end $$;
