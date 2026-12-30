-- FRODA · sistema de gestión · esquema inicial
--
-- Multi-negocio desde el principio: cada tabla tiene negocio_id y las políticas
-- (RLS) dejan que cada usuaria vea solo los negocios de los que es miembro.
-- Las clientas no tienen cuenta todavía, pero la tabla clientas ya tiene user_id
-- y políticas para que, si algún día se habilita, cada una vea solo lo suyo.

-- ─────────────────────────────────────────────────────────────
-- Fecha de hoy en hora argentina
-- ─────────────────────────────────────────────────────────────
-- El servidor trabaja en UTC: después de las 21 h, public.hoy() ya es mañana.
-- Todas las fechas que pone la base salen de acá. Para un negocio en otro huso,
-- se cambia la zona en esta función.

create function public.hoy() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Argentina/Buenos_Aires')::date
$$;

-- ─────────────────────────────────────────────────────────────
-- Tablas
-- ─────────────────────────────────────────────────────────────

create table public.negocios (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  prefijo text not null default 'FR',          -- para el código de cada prenda (FR-0001)
  plazo_cambio_dias int not null default 10 check (plazo_cambio_dias >= 0),
  creado timestamptz not null default now()
);

create table public.miembros (
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nombre text,
  rol text not null default 'admin' check (rol in ('admin', 'ventas')),
  creado timestamptz not null default now(),
  primary key (negocio_id, user_id)
);

-- Listas que completa cada negocio: categorías, canales, medios de pago, etc.
create table public.listas (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  tipo text not null check (tipo in ('categoria_prenda', 'canal', 'medio_pago', 'categoria_gasto', 'forma_envio')),
  nombre text not null check (length(trim(nombre)) > 0),
  orden int not null default 0,
  unique (negocio_id, tipo, nombre)
);

-- Numeración correlativa por negocio (prendas y ventas). Solo la usan los triggers.
create table public.contadores (
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  nombre text not null,
  valor int not null default 0,
  primary key (negocio_id, nombre)
);

create table public.prendas (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  numero int not null default 0,
  codigo text not null default '',
  nombre text not null check (length(trim(nombre)) > 0),
  categoria text,
  talle text,
  color text,
  proveedor text,
  fecha_compra date,
  costo numeric(12, 2) not null default 0 check (costo >= 0),
  precio numeric(12, 2) not null default 0 check (precio >= 0),
  stock int not null default 1 check (stock >= 0),  -- unidades disponibles para vender
  foto text,                                         -- clave de la foto en R2
  notas text,
  archivada boolean not null default false,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now(),
  unique (negocio_id, numero)
);

create table public.clientas (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  nombre text not null check (length(trim(nombre)) > 0),
  whatsapp text,
  instagram text,
  email text,
  localidad text,
  talles text,                 -- talles que suele usar
  notas text,                  -- asesoramiento: colores, estilo, qué busca
  acepta_datos boolean not null default false,
  user_id uuid unique references auth.users(id) on delete set null,  -- cuenta de clienta, para más adelante
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);

create table public.ventas (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  numero int not null default 0,
  fecha date not null default public.hoy(),
  clienta_id uuid references public.clientas(id) on delete set null,
  canal text,
  estado text not null default 'confirmada' check (estado in ('reservada', 'confirmada', 'cancelada')),
  descuento numeric(12, 2) not null default 0 check (descuento >= 0),
  envio_forma text,
  envio_cobrado numeric(12, 2) not null default 0 check (envio_cobrado >= 0),
  fecha_entrega date,          -- cuando la clienta recibe la prenda: desde acá corre el plazo de cambio
  notas text,
  creado_por uuid default auth.uid() references auth.users(id) on delete set null,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now(),
  unique (negocio_id, numero)
);

create table public.venta_items (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  venta_id uuid not null references public.ventas(id) on delete cascade,
  prenda_id uuid not null references public.prendas(id) on delete restrict,
  cantidad int not null default 1 check (cantidad > 0),
  precio numeric(12, 2) not null check (precio >= 0),   -- precio cobrado por unidad
  costo numeric(12, 2) not null default 0,              -- costo de la prenda al momento de vender
  devuelta boolean not null default false,
  fecha_devolucion date
);

-- Plata que entra (o sale, si es reintegro). Con venta_id nulo: otros ingresos.
create table public.pagos (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  venta_id uuid references public.ventas(id) on delete cascade,
  fecha date not null default public.hoy(),
  tipo text not null check (tipo in ('seña', 'saldo', 'total', 'reintegro', 'otro_ingreso')),
  monto numeric(12, 2) not null check (monto > 0),
  medio text,
  descripcion text,
  creado timestamptz not null default now()
);

create table public.gastos (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  fecha date not null default public.hoy(),
  categoria text,
  descripcion text not null check (length(trim(descripcion)) > 0),
  monto numeric(12, 2) not null check (monto > 0),
  medio text,
  notas text,
  creado timestamptz not null default now()
);

create index on public.prendas (negocio_id);
create index on public.clientas (negocio_id);
create index on public.ventas (negocio_id, fecha);
create index on public.ventas (clienta_id);
create index on public.venta_items (venta_id);
create index on public.venta_items (prenda_id);
create index on public.pagos (negocio_id, fecha);
create index on public.pagos (venta_id);
create index on public.gastos (negocio_id, fecha);
create index on public.listas (negocio_id, tipo);

-- ─────────────────────────────────────────────────────────────
-- Funciones de acceso (security definer: leen miembros sin pasar por RLS)
-- ─────────────────────────────────────────────────────────────

create function public.mis_negocios() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.negocio_id from public.miembros m where m.user_id = auth.uid()
$$;

create function public.mis_negocios_admin() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.negocio_id from public.miembros m where m.user_id = auth.uid() and m.rol = 'admin'
$$;

create function public.mis_fichas_clienta() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select c.id from public.clientas c where c.user_id is not null and c.user_id = auth.uid()
$$;

-- ─────────────────────────────────────────────────────────────
-- Triggers
-- ─────────────────────────────────────────────────────────────

create function public.asignar_numero() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v int;
begin
  insert into public.contadores as c (negocio_id, nombre, valor)
  values (new.negocio_id, tg_table_name, 1)
  on conflict (negocio_id, nombre) do update set valor = c.valor + 1
  returning valor into v;
  new.numero := v;
  if tg_table_name = 'prendas' then
    new.codigo := (select n.prefijo from public.negocios n where n.id = new.negocio_id) || '-' || lpad(v::text, 4, '0');
  end if;
  return new;
end $$;

create trigger prendas_numero before insert on public.prendas
  for each row execute function public.asignar_numero();
create trigger ventas_numero before insert on public.ventas
  for each row execute function public.asignar_numero();

create function public.marcar_actualizado() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.actualizado := now();
  return new;
end $$;

create trigger prendas_actualizado before update on public.prendas
  for each row execute function public.marcar_actualizado();
create trigger clientas_actualizado before update on public.clientas
  for each row execute function public.marcar_actualizado();
create trigger ventas_actualizado before update on public.ventas
  for each row execute function public.marcar_actualizado();

-- Los números y códigos no se cambian a mano.
create function public.proteger_numero() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.numero := old.numero;
  if tg_table_name = 'prendas' then
    new.codigo := old.codigo;
  end if;
  new.negocio_id := old.negocio_id;
  return new;
end $$;

create trigger prendas_proteger before update on public.prendas
  for each row execute function public.proteger_numero();
create trigger ventas_proteger before update on public.ventas
  for each row execute function public.proteger_numero();

-- ─────────────────────────────────────────────────────────────
-- Vistas (security_invoker: respetan las políticas de quien consulta)
-- ─────────────────────────────────────────────────────────────

create view public.prendas_estado with (security_invoker = true) as
select
  p.*,
  coalesce(r.reservadas, 0)::int as reservadas,
  coalesce(r.vendidas, 0)::int as vendidas,
  case
    when p.stock > 0 then 'disponible'
    when coalesce(r.reservadas, 0) > 0 then 'reservada'
    when coalesce(r.vendidas, 0) > 0 then 'vendida'
    else 'sin_stock'
  end as estado
from public.prendas p
left join (
  select
    i.prenda_id,
    sum(i.cantidad) filter (where v.estado = 'reservada') as reservadas,
    sum(i.cantidad) filter (where v.estado = 'confirmada') as vendidas
  from public.venta_items i
  join public.ventas v on v.id = i.venta_id
  where not i.devuelta
  group by i.prenda_id
) r on r.prenda_id = p.id;

create view public.ventas_resumen with (security_invoker = true) as
select
  v.*,
  c.nombre as clienta_nombre,
  coalesce(it.prendas, 0)::int as prendas,
  coalesce(it.detalle, '') as detalle,
  coalesce(it.subtotal, 0) as subtotal,
  coalesce(it.costo_total, 0) as costo_total,
  coalesce(it.subtotal, 0) - v.descuento + v.envio_cobrado as total,
  coalesce(pg.cobrado, 0) as cobrado,
  coalesce(it.subtotal, 0) - v.descuento + v.envio_cobrado - coalesce(pg.cobrado, 0) as saldo,
  case when v.fecha_entrega is not null then v.fecha_entrega + n.plazo_cambio_dias end as cambio_hasta
from public.ventas v
left join public.clientas c on c.id = v.clienta_id
left join public.negocios n on n.id = v.negocio_id
left join (
  select
    i.venta_id,
    sum(i.cantidad) filter (where not i.devuelta) as prendas,
    string_agg(p.nombre, ', ' order by p.nombre) filter (where not i.devuelta) as detalle,
    sum(i.precio * i.cantidad) filter (where not i.devuelta) as subtotal,
    sum(i.costo * i.cantidad) filter (where not i.devuelta) as costo_total
  from public.venta_items i
  join public.prendas p on p.id = i.prenda_id
  group by i.venta_id
) it on it.venta_id = v.id
left join (
  select venta_id, sum(case when tipo = 'reintegro' then -monto else monto end) as cobrado
  from public.pagos
  where venta_id is not null
  group by venta_id
) pg on pg.venta_id = v.id;

-- ─────────────────────────────────────────────────────────────
-- Operaciones (se ejecutan enteras o no se ejecutan)
-- ─────────────────────────────────────────────────────────────

-- Crea un negocio y deja a quien lo crea como administradora.
create function public.crear_negocio(p_nombre text, p_prefijo text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_prefijo text;
begin
  if v_uid is null then
    raise exception 'Tenés que iniciar sesión.';
  end if;
  if exists (select 1 from public.clientas c where c.user_id = v_uid) then
    raise exception 'Una cuenta de clienta no puede crear negocios.';
  end if;
  if coalesce(trim(p_nombre), '') = '' then
    raise exception 'Falta el nombre del negocio.';
  end if;
  v_prefijo := upper(coalesce(nullif(trim(p_prefijo), ''), left(regexp_replace(p_nombre, '[^A-Za-z]', '', 'g'), 2)));
  if v_prefijo = '' then
    v_prefijo := 'PR';
  end if;

  insert into public.negocios (nombre, prefijo) values (trim(p_nombre), v_prefijo) returning id into v_id;
  insert into public.miembros (negocio_id, user_id, rol) values (v_id, v_uid, 'admin');

  -- Listas iniciales. Medios de pago y formas de envío quedan vacíos: los carga cada negocio.
  insert into public.listas (negocio_id, tipo, nombre, orden)
  select v_id, t.tipo, t.nombre, t.orden
  from (values
    ('categoria_prenda', 'Vestidos', 1),
    ('categoria_prenda', 'Blusas y camisas', 2),
    ('categoria_prenda', 'Remeras y tops', 3),
    ('categoria_prenda', 'Pantalones', 4),
    ('categoria_prenda', 'Polleras y shorts', 5),
    ('categoria_prenda', 'Abrigos y blazers', 6),
    ('categoria_prenda', 'Accesorios', 7),
    ('canal', 'Instagram', 1),
    ('canal', 'WhatsApp', 2),
    ('canal', 'Showroom', 3),
    ('categoria_gasto', 'Mercadería', 1),
    ('categoria_gasto', 'Viajes de compra', 2),
    ('categoria_gasto', 'Envíos', 3),
    ('categoria_gasto', 'Packaging', 4),
    ('categoria_gasto', 'Alquiler', 5),
    ('categoria_gasto', 'Servicios', 6),
    ('categoria_gasto', 'Publicidad', 7),
    ('categoria_gasto', 'Impuestos', 8),
    ('categoria_gasto', 'Otros', 9)
  ) as t(tipo, nombre, orden);

  return v_id;
end $$;

-- Registra una venta o una reserva: descuenta el stock y anota los pagos.
-- Si alguna prenda ya no tiene stock (por ejemplo, otra la vendió un segundo antes), no se guarda nada.
create function public.registrar_venta(p_venta jsonb, p_items jsonb, p_pagos jsonb default '[]'::jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_negocio uuid := (p_venta ->> 'negocio_id')::uuid;
  v_estado text := coalesce(nullif(p_venta ->> 'estado', ''), 'confirmada');
  v_id uuid;
  v_item jsonb;
  v_pago jsonb;
  v_cant int;
  v_prenda public.prendas%rowtype;
begin
  if v_negocio is null or v_negocio not in (select public.mis_negocios()) then
    raise exception 'No tenés permiso para registrar ventas en este negocio.';
  end if;
  if v_estado not in ('reservada', 'confirmada') then
    raise exception 'Estado de venta no válido.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta no tiene prendas.';
  end if;

  insert into public.ventas (negocio_id, fecha, clienta_id, canal, estado, descuento, envio_forma, envio_cobrado, fecha_entrega, notas)
  values (
    v_negocio,
    coalesce(nullif(p_venta ->> 'fecha', '')::date, public.hoy()),
    nullif(p_venta ->> 'clienta_id', '')::uuid,
    nullif(trim(p_venta ->> 'canal'), ''),
    v_estado,
    coalesce(nullif(p_venta ->> 'descuento', '')::numeric, 0),
    nullif(trim(p_venta ->> 'envio_forma'), ''),
    coalesce(nullif(p_venta ->> 'envio_cobrado', '')::numeric, 0),
    nullif(p_venta ->> 'fecha_entrega', '')::date,
    nullif(trim(p_venta ->> 'notas'), '')
  )
  returning id into v_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_cant := coalesce(nullif(v_item ->> 'cantidad', '')::int, 1);
    if v_cant <= 0 then
      raise exception 'La cantidad tiene que ser mayor que cero.';
    end if;

    update public.prendas
       set stock = stock - v_cant
     where id = (v_item ->> 'prenda_id')::uuid
       and negocio_id = v_negocio
       and stock >= v_cant
    returning * into v_prenda;

    if not found then
      raise exception 'Sin stock: %. Puede que se haya vendido recién.',
        coalesce((select p.nombre from public.prendas p where p.id = (v_item ->> 'prenda_id')::uuid), 'una de las prendas');
    end if;

    insert into public.venta_items (negocio_id, venta_id, prenda_id, cantidad, precio, costo)
    values (v_negocio, v_id, v_prenda.id, v_cant, coalesce(nullif(v_item ->> 'precio', '')::numeric, v_prenda.precio), v_prenda.costo);
  end loop;

  for v_pago in select * from jsonb_array_elements(coalesce(p_pagos, '[]'::jsonb)) loop
    if coalesce(nullif(v_pago ->> 'monto', '')::numeric, 0) > 0 then
      insert into public.pagos (negocio_id, venta_id, fecha, tipo, monto, medio)
      values (
        v_negocio,
        v_id,
        coalesce(nullif(v_pago ->> 'fecha', '')::date, public.hoy()),
        coalesce(nullif(v_pago ->> 'tipo', ''), 'total'),
        (v_pago ->> 'monto')::numeric,
        nullif(trim(v_pago ->> 'medio'), '')
      );
    end if;
  end loop;

  return v_id;
end $$;

-- Cancela una venta o reserva: las prendas vuelven al stock. Los pagos quedan anotados
-- (si se devolvió la seña, se anota un reintegro aparte).
create function public.cancelar_venta(p_venta uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.ventas set estado = 'cancelada'
   where id = p_venta and estado <> 'cancelada';
  if not found then
    raise exception 'La venta no existe o ya estaba cancelada.';
  end if;

  update public.prendas p
     set stock = p.stock + i.cantidad
    from (
      select prenda_id, sum(cantidad)::int as cantidad
      from public.venta_items
      where venta_id = p_venta and not devuelta
      group by prenda_id
    ) i
   where p.id = i.prenda_id;
end $$;

-- Marca una prenda de una venta como devuelta (cambio o devolución): vuelve al stock.
create function public.devolver_item(p_item uuid, p_fecha date default null) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_prenda uuid;
  v_cant int;
begin
  update public.venta_items i
     set devuelta = true, fecha_devolucion = coalesce(p_fecha, public.hoy())
   where i.id = p_item
     and not i.devuelta
     and exists (select 1 from public.ventas v where v.id = i.venta_id and v.estado <> 'cancelada')
  returning i.prenda_id, i.cantidad into v_prenda, v_cant;
  if not found then
    raise exception 'Esa prenda ya estaba devuelta o la venta está cancelada.';
  end if;

  update public.prendas set stock = stock + v_cant where id = v_prenda;
end $$;

-- ─────────────────────────────────────────────────────────────
-- Políticas
-- ─────────────────────────────────────────────────────────────

alter table public.negocios enable row level security;
alter table public.miembros enable row level security;
alter table public.listas enable row level security;
alter table public.contadores enable row level security;
alter table public.prendas enable row level security;
alter table public.clientas enable row level security;
alter table public.ventas enable row level security;
alter table public.venta_items enable row level security;
alter table public.pagos enable row level security;
alter table public.gastos enable row level security;

-- Negocios: las miembros lo ven, las administradoras lo editan. Se crean con crear_negocio().
create policy "miembros ven su negocio" on public.negocios
  for select to authenticated using (id in (select public.mis_negocios()));
create policy "admin edita su negocio" on public.negocios
  for update to authenticated using (id in (select public.mis_negocios_admin()))
  with check (id in (select public.mis_negocios_admin()));

-- Miembros: el equipo se ve entre sí; solo las administradoras lo cambian.
create policy "miembros ven al equipo" on public.miembros
  for select to authenticated using (negocio_id in (select public.mis_negocios()));
create policy "admin maneja el equipo" on public.miembros
  for all to authenticated using (negocio_id in (select public.mis_negocios_admin()))
  with check (negocio_id in (select public.mis_negocios_admin()));

-- Contadores: sin políticas, solo los usan los triggers.

-- Listas, prendas, clientas, ítems y pagos: todo el equipo.
create policy "equipo: listas" on public.listas
  for all to authenticated using (negocio_id in (select public.mis_negocios()))
  with check (negocio_id in (select public.mis_negocios()));
create policy "equipo: prendas" on public.prendas
  for all to authenticated using (negocio_id in (select public.mis_negocios()))
  with check (negocio_id in (select public.mis_negocios()));
create policy "equipo: clientas" on public.clientas
  for all to authenticated using (negocio_id in (select public.mis_negocios()))
  with check (negocio_id in (select public.mis_negocios()));
create policy "equipo: items" on public.venta_items
  for all to authenticated using (negocio_id in (select public.mis_negocios()))
  with check (negocio_id in (select public.mis_negocios()));
create policy "equipo: pagos" on public.pagos
  for all to authenticated using (negocio_id in (select public.mis_negocios()))
  with check (negocio_id in (select public.mis_negocios()));

-- Ventas: el equipo las ve, crea y edita; borrar, solo administradoras (lo normal es cancelar).
create policy "equipo ve ventas" on public.ventas
  for select to authenticated using (negocio_id in (select public.mis_negocios()));
create policy "equipo crea ventas" on public.ventas
  for insert to authenticated with check (negocio_id in (select public.mis_negocios()));
create policy "equipo edita ventas" on public.ventas
  for update to authenticated using (negocio_id in (select public.mis_negocios()))
  with check (negocio_id in (select public.mis_negocios()));
create policy "admin borra ventas" on public.ventas
  for delete to authenticated using (negocio_id in (select public.mis_negocios_admin()));

-- Gastos: solo administradoras.
create policy "admin: gastos" on public.gastos
  for all to authenticated using (negocio_id in (select public.mis_negocios_admin()))
  with check (negocio_id in (select public.mis_negocios_admin()));

-- Cuentas de clienta (para más adelante): cada una ve solo su ficha y sus compras.
create policy "clienta ve su ficha" on public.clientas
  for select to authenticated using (user_id is not null and user_id = (select auth.uid()));
create policy "clienta ve sus compras" on public.ventas
  for select to authenticated using (clienta_id in (select public.mis_fichas_clienta()));
create policy "clienta ve el detalle de sus compras" on public.venta_items
  for select to authenticated using (
    venta_id in (select v.id from public.ventas v where v.clienta_id in (select public.mis_fichas_clienta()))
  );
create policy "clienta ve sus pagos" on public.pagos
  for select to authenticated using (
    venta_id in (select v.id from public.ventas v where v.clienta_id in (select public.mis_fichas_clienta()))
  );
create policy "clienta ve las prendas que compró" on public.prendas
  for select to authenticated using (
    id in (
      select i.prenda_id from public.venta_items i
      join public.ventas v on v.id = i.venta_id
      where v.clienta_id in (select public.mis_fichas_clienta())
    )
  );

-- ─────────────────────────────────────────────────────────────
-- Permisos
-- ─────────────────────────────────────────────────────────────

revoke all on all tables in schema public from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on public.contadores from authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.hoy(),
  public.mis_negocios(),
  public.mis_negocios_admin(),
  public.mis_fichas_clienta(),
  public.crear_negocio(text, text),
  public.registrar_venta(jsonb, jsonb, jsonb),
  public.cancelar_venta(uuid),
  public.devolver_item(uuid, date)
to authenticated;
