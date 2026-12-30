-- FRODA · caja que arrastra el saldo
--
-- Lo que hay en cada medio de pago sale de sumar los pagos y restar los gastos de
-- todos los días. Esta tabla guarda lo que mueve la caja sin ser venta ni gasto:
--   retiro: sacaron plata (por ejemplo, para repartir o depositar);
--   aporte: pusieron plata (por ejemplo, cambio para arrancar);
--   ajuste: contaron y no coincidía; se guarda la diferencia.
-- El monto va con signo: positivo suma a la caja, negativo resta.
-- No cuenta como ingreso ni como gasto en Finanzas. Solo la ven y la cambian las administradoras.

create table public.caja_movimientos (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  fecha date not null default public.hoy(),
  medio text,
  tipo text not null check (tipo in ('retiro', 'aporte', 'ajuste')),
  monto numeric(12, 2) not null check (monto <> 0),
  nota text,
  creado timestamptz not null default now(),
  creado_por uuid default auth.uid() references auth.users(id) on delete set null,
  check (tipo <> 'retiro' or monto < 0),
  check (tipo <> 'aporte' or monto > 0)
);

create index on public.caja_movimientos (negocio_id, fecha);

alter table public.caja_movimientos enable row level security;

create policy "admin: caja" on public.caja_movimientos
  for all to authenticated using (negocio_id in (select public.mis_negocios_admin()))
  with check (negocio_id in (select public.mis_negocios_admin()));

grant select, insert, update, delete on public.caja_movimientos to authenticated;
