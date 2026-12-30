-- Tienda de FRODA. Tablas, restricciones y permisos.

create schema if not exists tienda;
-- Una función nueva la puede correr cualquiera, salvo que se diga lo contrario. Acá nacen cerradas, y las abre 0009_permisos.
alter default privileges revoke execute on functions from public;

-- La hora la pone siempre la base, nunca el dispositivo.
-- `tienda.ahora` solo se usa en las pruebas, para adelantar el reloj.
create function tienda.ahora() returns timestamptz
language sql stable set search_path = pg_catalog, pg_temp
as $$ select coalesce(nullif(current_setting('tienda.ahora', true), '')::timestamptz, now()) $$;

-- El día en la Argentina. Con la hora universal, después de las 21 ya sería mañana.
create function tienda.dia(cuando timestamptz) returns date
language sql immutable set search_path = pg_catalog, pg_temp
as $$ select (cuando at time zone interval '-03:00')::date $$;
create function tienda.hoy() returns date
language sql stable set search_path = pg_catalog, pg_temp
as $$ select tienda.dia(tienda.ahora()) $$;

-- Un teléfono argentino con sus diez números: sin 0, sin 15 y sin 549. Vacío si no se entiende.
-- Igual a telefonoWhatsApp en app/dominio/contacto.ts (una prueba lo controla).
create function tienda.telefono_corto(t text) returns text
language plpgsql immutable set search_path = pg_catalog, pg_temp
as $$ declare n text := regexp_replace(regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g'), '^00', ''); begin
  n := regexp_replace(n, '^(549?)?0?(?=([0-9]{10}|[0-9]{12})$)', '');
  if length(n) = 12 then
    n := case when left(n, 4) = '1115' then '11' || substr(n, 5)
      when substr(n, 4, 2) = '15' then left(n, 3) || substr(n, 6)
      when substr(n, 5, 2) = '15' then left(n, 4) || substr(n, 7) else n end;
  end if;
  return case when n ~ '^(11|[23][0-9])[0-9]{8}$' then n else '' end;
end $$;

-- Un error de negocio: `motivo` lo entiende la aplicación, `detalle` lleva los datos.
create function tienda.falla(motivo text, detalle jsonb default null) returns void
language plpgsql set search_path = pg_catalog, pg_temp
as $$ begin
  raise exception using errcode = 'TI001', message = motivo, detail = coalesce(detalle::text, '');
end $$;

------------------------------------------------------------------ Configuración

create table tienda.ajustes (
  id smallint primary key default 1 check (id = 1),
  modo_prueba boolean not null default false,
  -- Cerrada, la ve solo el equipo. Nace cerrada: abrirla es una decisión.
  abierta boolean not null default false,
  reserva_minutos integer not null default 60 check (reserva_minutos between 5 and 10080),
  -- Vacío: el pedido en efectivo usa el plazo general.
  reserva_efectivo_minutos integer check (reserva_efectivo_minutos between 5 and 10080),
  -- Pedidos sin pagar de una misma persona. Entre todos, no más prendas que `max_prendas`.
  max_sin_pagar_persona smallint not null default 2 check (max_sin_pagar_persona > 0),
  -- Prendas sin pagar de una misma conexión; en un día, el doble. Si hay poco a la venta, es menos: ver crear_pedido. Más alto que el de cada persona: las clientas de un mismo operador de celular, o las que compran desde el showroom, comparten conexión.
  max_sin_pagar_conexion smallint not null default 20 check (max_sin_pagar_conexion > 0),
  max_prendas smallint not null default 10 check (max_prendas > 0),
  -- Días que se guardan los datos de quien reservó y no pagó.
  olvido_dias smallint not null default 30 check (olvido_dias > 0),
  transferencia_activa boolean not null default true,
  transferencia_datos text not null default '',
  efectivo_activo boolean not null default true,
  retiro_activo boolean not null default true,
  retiro_direccion text not null default '',
  retiro_horario text not null default '',
  zonas_activas boolean not null default true,
  coordinar_activo boolean not null default true,
  whatsapp text not null default '' check (whatsapp ~ '^[0-9]*$'),
  instagram text not null default '',
  cambios_texto text not null default '',
  atencion_area text not null default '',
  atencion_horario text not null default '',
  atencion_mail text not null default '',
  -- Días para cambiar una prenda, desde que la clienta la recibe.
  cambio_dias smallint not null default 10 check (cambio_dias between 0 and 365),
  -- Cuándo se guardó la última copia de seguridad. Vacío: todavía ninguna.
  ultima_copia timestamptz,
  cambiados_en timestamptz not null default now()
);
insert into tienda.ajustes default values;

create table tienda.zonas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(btrim(nombre)) between 1 and 80),
  precio bigint check (precio >= 0),
  plazo text not null default '',
  activa boolean not null default true,
  orden integer not null default 0
);

------------------------------------------------------------------------ Prendas

-- Cada vez que se compra para la tienda. La fecha de compra de una prenda es la de su viaje. Vacía: todavía no se sabe.
create table tienda.viajes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(btrim(nombre)) between 1 and 60),
  fecha date,
  creado_en timestamptz not null default now(),
  cambiado_en timestamptz not null default now()
);
create unique index viajes_nombre on tienda.viajes (lower(btrim(nombre)));

create sequence tienda.numero_prenda;

-- Cada código que se dio, y cuántas etiquetas se numeraron con él. De acá no se borra nada, aunque se borre la prenda: una etiqueta ya impresa no puede llevar a otra cosa.
-- Tres números como mínimo, y con más no empieza en cero: así FR-012 se escribe de una sola manera.
create table tienda.codigos (
  codigo text primary key check (codigo ~ '^[A-Z]{2,4}-([0-9]{3}|[1-9][0-9]{3,5})$'),
  etiquetas smallint not null default 0 check (etiquetas >= 0)
);

create table tienda.prendas (
  id uuid primary key default gen_random_uuid(),
  -- El que usa el equipo: FR-012. Es el mismo en todos los colores que se cargaron juntos. Lo pone la base.
  codigo text not null references tienda.codigos,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  nombre text not null check (length(btrim(nombre)) between 1 and 120),
  descripcion text not null default '' check (length(descripcion) <= 2000),
  tipo text not null check (length(btrim(tipo)) between 1 and 40),
  color text not null check (length(btrim(color)) between 1 and 40),
  -- Cada color es una prenda, con sus fotos, sus talles y su stock. Las que son el mismo modelo comparten este número.
  modelo uuid not null default gen_random_uuid(),
  precio bigint check (precio > 0),
  estado text not null default 'borrador' check (estado in ('borrador', 'publicada', 'retirada')),
  publicada_en timestamptz,
  -- Lo que solo sabe el equipo. No sale en ninguna función pública.
  proveedor text not null default '' check (length(proveedor) <= 80),
  viaje_id uuid references tienda.viajes,
  costo bigint check (costo >= 0),
  notas text not null default '' check (length(notas) <= 1000),
  creada_en timestamptz not null default now(),
  cambiada_en timestamptz not null default now()
);
create index prendas_publicadas on tienda.prendas (publicada_en desc) where estado = 'publicada';
create index prendas_viaje on tienda.prendas (viaje_id);
create index prendas_codigo on tienda.prendas (codigo);
create unique index prendas_un_color_por_modelo on tienda.prendas (modelo, lower(btrim(color)));

create table tienda.talles (
  id uuid primary key default gen_random_uuid(),
  prenda_id uuid not null references tienda.prendas on delete cascade,
  -- El de su etiqueta, que lleva a un color y un talle: FR-012-03. Lo pone la base y no cambia nunca.
  codigo text not null unique check (codigo ~ '^[A-Z]{2,4}-[0-9]{3,6}-([0-9]{2}|[1-9][0-9]{2})$'),
  nombre text check (length(btrim(nombre)) between 1 and 20),
  medidas text not null default '' check (length(medidas) <= 300),
  unidades integer not null default 1 check (unidades >= 0),
  orden integer not null default 0
);
create index talles_prenda on tienda.talles (prenda_id);

-- Una prenda nueva lleva el código que sigue. Otro color de una que ya está entra con el de ella.
create function tienda.codigo_nuevo() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp
as $$ declare n text; begin
  while new.codigo is null loop
    n := nextval('tienda.numero_prenda')::text;
    insert into tienda.codigos (codigo) values ('FR-' || lpad(n, greatest(3, length(n)), '0')) on conflict do nothing returning codigo into new.codigo;
  end loop;
  return new;
end $$;
create trigger codigo_nuevo before insert on tienda.prendas for each row execute function tienda.codigo_nuevo();

create function tienda.codigo_de_etiqueta() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp
as $$ begin
  if new.codigo is null then
    update tienda.codigos c set etiquetas = c.etiquetas + 1 from tienda.prendas g where g.id = new.prenda_id and c.codigo = g.codigo
    returning c.codigo || '-' || lpad(c.etiquetas::text, greatest(2, length(c.etiquetas::text)), '0') into new.codigo;
  end if;
  return new;
end $$;
create trigger codigo_de_etiqueta before insert on tienda.talles for each row execute function tienda.codigo_de_etiqueta();

create table tienda.fotos (
  id uuid primary key default gen_random_uuid(),
  prenda_id uuid not null references tienda.prendas on delete cascade,
  clave text not null unique check (clave ~ '^[a-z0-9]{16,40}$'),
  formato text not null check (formato in ('webp', 'jpg')),
  ancho integer not null check (ancho > 0),
  alto integer not null check (alto > 0),
  anchos integer[] not null check (cardinality(anchos) > 0),
  alternativo text not null default '' check (length(alternativo) <= 200),
  foco_x smallint not null default 50 check (foco_x between 0 and 100),
  foco_y smallint not null default 30 check (foco_y between 0 and 100),
  plano text check (plano in ('entero', 'medio', 'detalle', 'sola')),
  orden integer not null default 0
);
create index fotos_prenda on tienda.fotos (prenda_id, orden);

-- La foto que tenía una prenda en el panel anterior: sirve para reconocerla mientras no tenga las suyas. Va aparte de `fotos` para que no pueda salir en la tienda.
create table tienda.referencias (
  prenda_id uuid primary key references tienda.prendas on delete cascade,
  clave text not null check (clave ~ '^[a-z0-9]{16,40}$'),
  formato text not null check (formato in ('webp', 'jpg')),
  ancho integer not null check (ancho > 0),
  alto integer not null check (alto > 0),
  anchos integer[] not null check (cardinality(anchos) > 0)
);

-- "Con qué va": el look completo.
create table tienda.combina (
  prenda_id uuid not null references tienda.prendas on delete cascade,
  con_id uuid not null references tienda.prendas on delete cascade,
  orden integer not null default 0,
  primary key (prenda_id, con_id),
  check (prenda_id <> con_id)
);
create index combina_con on tienda.combina (con_id);

----------------------------------------------------------------------- Clientas

-- La ficha que lleva el equipo de cada clienta, compre por donde compre. No es su cuenta: eso es `clientas`.
create table tienda.fichas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(btrim(nombre)) between 1 and 120),
  telefono text not null default '' check (telefono ~ '^[0-9]{0,15}$'),
  -- Para reconocerla aunque lo hayan escrito distinto.
  telefono_corto text generated always as (tienda.telefono_corto(telefono)) stored,
  instagram text not null default '' check (length(instagram) <= 40),
  mail text not null default '' check (length(mail) <= 200 and mail = lower(mail)),
  localidad text not null default '' check (length(localidad) <= 80),
  talles text not null default '' check (length(talles) <= 80),
  notas text not null default '' check (length(notas) <= 2000),
  acepta_datos boolean not null default false,
  creada_en timestamptz not null default now(),
  cambiada_en timestamptz not null default now()
);
create index fichas_telefono on tienda.fichas (telefono_corto) where telefono_corto <> '';
create index fichas_mail on tienda.fichas (mail) where mail <> '';

------------------------------------------------------------------------ Pedidos
-- Una venta es una fila de esta tabla, venga de la web, del showroom, de WhatsApp o de Instagram. Por eso no se puede contar dos veces.
-- `reservado`: apartada y sin terminar de pagar. `entregado`: ya la tiene, aunque deba una parte.

create sequence tienda.numero_pedido start 1001;

create table tienda.pedidos (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('tienda.numero_pedido'),
  -- Con esto entra la invitada a su pedido. No se puede adivinar, a diferencia del número.
  codigo text not null unique default replace(gen_random_uuid()::text, '-', ''),
  -- Lo genera la pantalla de compra: repetirlo no crea otro pedido.
  intento uuid not null unique,
  canal text not null default 'web' check (canal in ('web', 'showroom', 'whatsapp', 'instagram', 'otro')),
  -- La cuenta con la que entró, si tiene, y la ficha que lleva el equipo.
  clienta_id uuid references cuentas.personas on delete set null,
  ficha_id uuid references tienda.fichas on delete set null,
  estado text not null default 'reservado' check (estado in
    ('reservado', 'pagado', 'preparado', 'enviado', 'listo', 'entregado', 'vencido', 'cancelado')),
  nombre text not null,
  mail text not null,
  telefono text not null,
  entrega text not null check (entrega in ('retiro', 'zona', 'coordinar')),
  zona text,
  direccion jsonb,
  -- Cómo dijo que paga en la web. En las ventas que carga el equipo queda vacío: lo que se cobró está en `pagos`.
  pago text check (pago in ('transferencia', 'efectivo')),
  -- total = subtotal - descuento + envío. El subtotal no cuenta lo devuelto.
  subtotal bigint,
  descuento bigint not null default 0 check (descuento >= 0),
  envio bigint check (envio >= 0),
  total bigint check (total >= 0),
  -- Con qué correo o servicio salió.
  envio_forma text not null default '' check (length(envio_forma) <= 60),
  -- Huella de la conexión, para el tope de prendas sin pagar. Se borra cuando el pedido se paga o se cancela y, si venció, al día siguiente.
  conexion text,
  -- 'infinity': no vence sola. Así quedan las que tienen una seña.
  vence_en timestamptz not null,
  -- El plazo que tenía antes de la seña. Si ese cobro estaba mal cargado y se saca, vuelve a valer.
  vencia_en timestamptz,
  creado_en timestamptz not null default now(),
  pagado_en timestamptz,
  cambiado_en timestamptz not null default now(),
  -- El día de la venta: cuando se terminó de pagar o se la llevó.
  fecha date not null default tienda.hoy(),
  -- Desde acá corren los días para cambiarla.
  entregada_el date,
  -- La clienta ya tiene algo de esta venta, o va en camino. Desde ahí no puede volver a ser una reserva, porque una reserva se suelta sola y la prenda volvería a la venta.
  hubo_entrega boolean not null default false,
  notas text not null default '' check (length(notas) <= 1000),
  -- Quién del equipo la cargó.
  quien uuid,
  check (canal <> 'web' or pago is not null),
  check (not hubo_entrega or estado not in ('reservado', 'vencido'))
);
create index pedidos_clienta on tienda.pedidos (clienta_id, creado_en desc);
create index pedidos_por_vencer on tienda.pedidos (vence_en) where estado = 'reservado';
create index pedidos_estado on tienda.pedidos (estado, creado_en desc);
create index pedidos_conexion on tienda.pedidos (conexion) where conexion is not null;
create index pedidos_por_olvidar on tienda.pedidos (cambiado_en) where estado in ('vencido', 'cancelado') and pagado_en is null;
create index pedidos_fecha on tienda.pedidos (fecha desc);
create index pedidos_ficha on tienda.pedidos (ficha_id);
create index pedidos_mail on tienda.pedidos (mail) where mail <> '';

-- Copia de la prenda al momento de comprar: si después cambia o se saca, el pedido no cambia.
create table tienda.pedido_prendas (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references tienda.pedidos on delete cascade,
  prenda_id uuid references tienda.prendas on delete set null,
  talle_id uuid references tienda.talles on delete set null,
  nombre text not null,
  color text not null,
  talle text,
  precio bigint,
  foto jsonb,
  orden integer not null default 0,
  -- Lo que había costado, para saber cuánto dejó la venta aunque después cambie.
  costo bigint,
  devuelta_el date,
  -- Si volvió a la venta o tenía una falla.
  devolucion text check (devolucion in ('vuelve', 'falla')),
  check ((devuelta_el is null) = (devolucion is null))
);
create index pedido_prendas_pedido on tienda.pedido_prendas (pedido_id);
create index pedido_prendas_prenda on tienda.pedido_prendas (prenda_id);

-- Cada unidad de un talle es un cupo. Tomado mientras `liberada_en` esté vacío.
create table tienda.reservas (
  id uuid primary key default gen_random_uuid(),
  talle_id uuid not null references tienda.talles,
  cupo integer not null check (cupo > 0),
  pedido_id uuid not null references tienda.pedidos,
  creada_en timestamptz not null default now(),
  liberada_en timestamptz
);
-- La garantía de que una misma unidad nunca se vende dos veces.
create unique index reservas_una_por_unidad on tienda.reservas (talle_id, cupo) where liberada_en is null;
create index reservas_pedido on tienda.reservas (pedido_id);

-- Qué cambio de estado se permite. Igual a PASOS en app/dominio/pedido.ts (una prueba lo controla).
create table tienda.pasos (
  desde text not null,
  hacia text not null,
  entrega text not null check (entrega in ('retiro', 'zona', 'coordinar')),
  primary key (desde, hacia, entrega)
);
insert into tienda.pasos
select p.desde, p.hacia, e.entrega
from (values
  ('reservado', 'pagado', null), ('reservado', 'entregado', null), ('reservado', 'cancelado', null), ('reservado', 'vencido', null),
  ('vencido', 'pagado', null),
  ('pagado', 'preparado', null), ('pagado', 'entregado', null), ('pagado', 'cancelado', null),
  ('preparado', 'enviado', 'zona'), ('preparado', 'enviado', 'coordinar'), ('preparado', 'listo', 'retiro'),
  ('preparado', 'entregado', null), ('preparado', 'cancelado', null),
  ('enviado', 'entregado', null), ('enviado', 'cancelado', null), ('listo', 'entregado', null), ('listo', 'cancelado', null),
  ('entregado', 'cancelado', null)
) as p (desde, hacia, solo)
cross join (values ('retiro'), ('zona'), ('coordinar')) as e (entrega)
where p.solo is null or p.solo = e.entrega;

-------------------------------------------------------------------------- Plata

-- Medios de pago. Los dos que ofrece la web ya vienen; los demás los suma el equipo.
create table tienda.medios (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(btrim(nombre)) between 1 and 40),
  web text unique check (web in ('transferencia', 'efectivo')),
  activo boolean not null default true,
  orden integer not null default 0
);
create unique index medios_nombre on tienda.medios (lower(btrim(nombre)));
insert into tienda.medios (nombre, web, orden) values ('Efectivo', 'efectivo', 1), ('Transferencia', 'transferencia', 2);

-- Lo que entra. Un reintegro es plata que se devolvió. Sin venta: otro ingreso.
-- `usado` y `aplicado` van de a dos y no mueven la caja: lo que una clienta tenía a favor en una venta pasa a otra suya. Por eso no tienen medio de pago.
create table tienda.pagos (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid references tienda.pedidos,
  fecha date not null default tienda.hoy(),
  tipo text not null check (tipo in ('sena', 'saldo', 'total', 'reintegro', 'usado', 'aplicado', 'otro')),
  monto bigint not null check (monto > 0),
  -- Cuánto le suma a lo cobrado de su venta. Es el único lugar que dice qué suma y qué resta.
  neto bigint not null generated always as (case when tipo in ('reintegro', 'usado') then -monto else monto end) stored,
  medio_id uuid references tienda.medios,
  -- Lo que se anotó de una sola vez en más de una venta: un pago que cubrió varias, o lo que pasó de una a otra. Se quita entero.
  junto uuid,
  detalle text not null default '' check (length(detalle) <= 200),
  quien uuid,
  creado_en timestamptz not null default now(),
  check ((tipo = 'otro') = (pedido_id is null)),
  check ((medio_id is null) = (tipo in ('usado', 'aplicado'))),
  check (junto is not null or tipo not in ('usado', 'aplicado'))
);
create index pagos_pedido on tienda.pagos (pedido_id);
create index pagos_fecha on tienda.pagos (fecha);
create index pagos_junto on tienda.pagos (junto) where junto is not null;

create table tienda.gastos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default tienda.hoy(),
  categoria text not null default '' check (length(categoria) <= 40),
  detalle text not null check (length(btrim(detalle)) between 1 and 200),
  monto bigint not null check (monto > 0),
  medio_id uuid not null references tienda.medios,
  quien uuid,
  creado_en timestamptz not null default now(),
  cambiado_en timestamptz not null default now()
);
create index gastos_fecha on tienda.gastos (fecha);

-- Cada vez que se cierra la caja: cuánto efectivo tenía que haber y cuánto se contó. La diferencia y lo que se retiró van a `caja`, como cualquier otro movimiento.
create table tienda.cierres (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default tienda.hoy(),
  medio_id uuid not null references tienda.medios,
  esperado bigint not null,
  contado bigint not null check (contado >= 0),
  retirado bigint not null default 0 check (retirado between 0 and contado),
  nota text not null default '' check (length(nota) <= 200),
  quien uuid,
  creado_en timestamptz not null default now()
);
create index cierres_ultimos on tienda.cierres (creado_en desc);

-- Lo que mueve la caja sin ser venta ni gasto. Un ajuste es la diferencia cuando contaron y no coincidía.
create table tienda.caja (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default tienda.hoy(),
  tipo text not null check (tipo in ('retiro', 'aporte', 'ajuste')),
  monto bigint not null check (monto <> 0),
  medio_id uuid not null references tienda.medios,
  nota text not null default '' check (length(nota) <= 200),
  -- Si salió de cerrar la caja.
  cierre_id uuid references tienda.cierres,
  quien uuid,
  creado_en timestamptz not null default now(),
  check (tipo <> 'retiro' or monto < 0),
  check (tipo <> 'aporte' or monto > 0)
);

-- Lo que ya se hizo. Si la respuesta no llegó y la pantalla lo manda de nuevo, contesta lo mismo sin repetirlo.
-- `huella` es lo que se había pedido: si al reintentar cambió algo, no se da por hecho.
create table tienda.hechas (
  intento uuid primary key,
  huella text not null,
  resultado jsonb not null,
  cuando timestamptz not null
);

----------------------------------------------------------- Personas y servicios

create table tienda.clientas (
  id uuid primary key references cuentas.personas on delete cascade,
  -- Esta fila la escribe ella misma, así que los topes van en la tabla.
  nombre text not null default '' check (length(nombre) <= 120),
  telefono text not null default '' check (telefono ~ '^[0-9]{0,15}$'),
  direccion jsonb check (length(direccion::text) <= 4000),
  creada_en timestamptz not null default now()
);

-- `ventas` carga prendas, ventas y clientas. `administradora`, además, ve las finanzas y la caja, y maneja los ajustes y el equipo.
create table tienda.equipo (
  id uuid primary key references cuentas.personas on delete cascade,
  nombre text not null check (length(btrim(nombre)) between 1 and 80),
  rol text not null default 'ventas' check (rol in ('administradora', 'ventas'))
);

---------------------------------------------------------------------- Las citas

-- Los días y las horas los carga el equipo. Mientras no diga cuánto dura cada cita, la tienda no ofrece ninguna.
create table tienda.agenda (
  id smallint primary key default 1 check (id = 1),
  minutos smallint check (minutos between 10 and 240),
  -- Cuántas clientas a la vez.
  lugares smallint not null default 1 check (lugares between 1 and 10),
  -- Con cuánta anticipación se puede pedir, y hasta cuántos días para adelante.
  antes_horas smallint not null default 2 check (antes_horas between 0 and 168),
  dias smallint not null default 30 check (dias between 1 and 120),
  -- Citas por venir con un mismo teléfono y, desde una misma conexión, por venir o pedidas en el último día.
  max_por_persona smallint not null default 2 check (max_por_persona > 0),
  max_por_conexion smallint not null default 10 check (max_por_conexion > 0),
  cambiada_en timestamptz not null default now()
);
insert into tienda.agenda default values;

-- El horario de todas las semanas. El día 1 es lunes y el 7, domingo.
create table tienda.agenda_semana (
  dia smallint not null check (dia between 1 and 7),
  desde time not null,
  hasta time not null check (hasta > desde),
  primary key (dia, desde)
);
-- Un día con horario propio, en lugar del de la semana. Sin horas, ese día no hay citas.
create table tienda.agenda_dias (
  dia date not null,
  desde time,
  hasta time,
  check ((desde is null) = (hasta is null)),
  check (hasta > desde),
  unique nulls not distinct (dia, desde)
);

create table tienda.citas (
  id uuid primary key default gen_random_uuid(),
  -- Con esto entra la clienta a su cita, para verla o cancelarla. No se puede adivinar.
  codigo text not null unique default replace(gen_random_uuid()::text, '-', ''),
  intento uuid unique,
  inicio timestamptz not null,
  minutos smallint not null check (minutos between 10 and 240),
  -- Si entran varias a la vez, cuál de los lugares ocupa.
  lugar smallint not null,
  nombre text not null check (length(btrim(nombre)) between 1 and 80),
  telefono text not null default '' check (telefono ~ '^[0-9]{0,15}$'),
  telefono_corto text generated always as (tienda.telefono_corto(telefono)) stored,
  canal text not null check (canal in ('web', 'showroom', 'whatsapp', 'instagram', 'otro')),
  -- La que quiere probarse. La cita no la reserva.
  prenda_id uuid references tienda.prendas on delete set null,
  -- Lo que escribió la clienta y lo que anota el equipo.
  mensaje text not null default '' check (length(mensaje) <= 300),
  notas text not null default '' check (length(notas) <= 1000),
  clienta_id uuid references cuentas.personas on delete set null,
  -- Huella de la conexión, para ese tope. Se borra cuando la cita pasa o se cancela.
  conexion text,
  -- Si vino o no. Vacío: no se anotó.
  vino boolean,
  creada_en timestamptz not null default now(),
  cambiada_en timestamptz not null default now(),
  cancelada_en timestamptz,
  cancelo text check (cancelo in ('clienta', 'equipo')),
  check ((cancelada_en is null) = (cancelo is null))
);
-- La que impide dar dos veces el mismo lugar, pase lo que pase.
create unique index citas_una_por_lugar on tienda.citas (inicio, lugar) where cancelada_en is null;
create index citas_telefono on tienda.citas (telefono_corto) where telefono_corto <> '';

create table tienda.arrepentimientos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  pedido text not null default '',
  nombre text not null,
  mail text not null,
  telefono text not null default '',
  detalle text not null default '',
  creado_en timestamptz not null default now(),
  resuelto_en timestamptz,
  -- La dueña del mail borró su cuenta: cuando se resuelva, sus datos se borran.
  olvidar boolean not null default false,
  -- La del formulario que se mandó: si la respuesta no llegó y lo manda de nuevo, es el mismo pedido y no otro.
  huella text unique
);

-- Mails por mandar. Se anotan en la misma operación que el pedido: si uno falla, se reintenta.
create table tienda.avisos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('confirmado', 'pagado', 'enviado', 'listo', 'arrepentimiento', 'arrepentimiento_equipo', 'cita', 'cita_cancelada')),
  pedido_id uuid references tienda.pedidos on delete cascade,
  arrepentimiento_id uuid references tienda.arrepentimientos on delete cascade,
  cita_id uuid references tienda.citas on delete cascade,
  creado_en timestamptz not null default now(),
  enviado_en timestamptz,
  intentos integer not null default 0,
  -- Vacío: sale en la próxima pasada.
  proximo_en timestamptz,
  problema text not null default '',
  check (num_nonnulls(pedido_id, arrepentimiento_id, cita_id) = 1)
);
create index avisos_pendientes on tienda.avisos (creado_en) where enviado_en is null;

-- Freno para quien prueba contraseñas o manda formularios sin parar.
create table tienda.intentos (
  clave text not null,
  ventana timestamptz not null,
  cuantos integer not null default 1,
  primary key (clave, ventana)
);

-- Quién cambió qué y cuándo. No se edita ni se borra.
create table tienda.registro (
  id bigint generated always as identity primary key,
  cuando timestamptz not null default now(),
  quien uuid,
  que text not null,
  sobre uuid,
  datos jsonb
);
create index registro_sobre on tienda.registro (sobre, id desc);

create function tienda.registro_intocable() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp
as $$ begin raise exception 'El registro no se modifica.'; end $$;
create trigger registro_intocable before update or delete or truncate on tienda.registro
for each statement execute function tienda.registro_intocable();

------------------------------------------------------------------------ Permisos
-- Nadie llega a las tablas directamente: todo pasa por las funciones de las migraciones que siguen, y 0009 dice quién puede correr cada una.
-- La excepción son los datos propios de cada clienta, con una regla por fila.

alter table tienda.ajustes enable row level security;
alter table tienda.zonas enable row level security;
alter table tienda.viajes enable row level security;
alter table tienda.codigos enable row level security;
alter table tienda.prendas enable row level security;
alter table tienda.talles enable row level security;
alter table tienda.fotos enable row level security;
alter table tienda.referencias enable row level security;
alter table tienda.combina enable row level security;
alter table tienda.pedidos enable row level security;
alter table tienda.pedido_prendas enable row level security;
alter table tienda.reservas enable row level security;
alter table tienda.pasos enable row level security;
alter table tienda.fichas enable row level security;
alter table tienda.medios enable row level security;
alter table tienda.pagos enable row level security;
alter table tienda.gastos enable row level security;
alter table tienda.caja enable row level security;
alter table tienda.cierres enable row level security;
alter table tienda.hechas enable row level security;
alter table tienda.clientas enable row level security;
alter table tienda.equipo enable row level security;
alter table tienda.agenda enable row level security;
alter table tienda.agenda_semana enable row level security;
alter table tienda.agenda_dias enable row level security;
alter table tienda.citas enable row level security;
alter table tienda.arrepentimientos enable row level security;
alter table tienda.avisos enable row level security;
alter table tienda.intentos enable row level security;
alter table tienda.registro enable row level security;

create policy pedidos_propios on tienda.pedidos for select to tienda_persona using (clienta_id = cuentas.yo());
create policy prendas_de_pedidos_propios on tienda.pedido_prendas for select to tienda_persona
  using (exists (select 1 from tienda.pedidos p where p.id = pedido_id and p.clienta_id = cuentas.yo()));
create policy perfil_propio on tienda.clientas for all to tienda_persona
  using (id = cuentas.yo()) with check (id = cuentas.yo());

revoke all on schema tienda from public;
grant usage on schema tienda to tienda_publica, tienda_persona, tienda_servidor;
-- Del pedido, solo lo que muestra "Mis pedidos": ni el mail, ni el teléfono, ni la dirección.
grant select (id, clienta_id, numero, codigo, estado, total, vence_en, creado_en) on tienda.pedidos to tienda_persona;
-- Sin el costo ni cómo volvió: eso es del equipo.
grant select (id, pedido_id, nombre, color, talle, precio, foto, orden, devuelta_el) on tienda.pedido_prendas to tienda_persona;
grant select, insert, update on tienda.clientas to tienda_persona;
