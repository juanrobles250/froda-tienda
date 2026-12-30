-- Cuidar la tienda publicada: la copia de seguridad de cada día (RNF14), qué cambios de la base están hechos y qué falló.

-- Los archivos de `base/migraciones` que ya se aplicaron. Un programa nuevo no se publica si a la base le falta alguno (publicar/armar.mjs).
create function tienda.version(p jsonb default '{}') returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select coalesce(jsonb_agg(jsonb_build_object('nombre', m.nombre, 'huella', m.huella) order by m.nombre), '[]') from interno.migraciones m $$;

-- Cuándo se armó esta base. Si todavía no se guardó ninguna copia, los días sin una se cuentan desde acá.
create function tienda.desde() returns timestamptz
language sql stable set search_path = pg_catalog, pg_temp
as $$ select min(m.hecha_en) from interno.migraciones m $$;

-- Todo lo que hay en la tienda, en un solo archivo. Una tabla que se agregue entra sola.
-- `stable`: lee todo como estaba en un mismo instante, aunque en el medio entre una venta.
-- No salen de la base las contraseñas, las sesiones ni los enlaces para entrar: si hay que armar todo de nuevo, cada persona elige otra. Tampoco la cuenta de intentos, que dura un día, ni las fallas, que son del programa.
create function tienda.copia(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ declare t text; filas jsonb; tablas jsonb := '{}'; begin
  for t in select c.relname from pg_catalog.pg_class c where c.relnamespace = 'tienda'::regnamespace and c.relkind = 'r' and c.relname not in ('intentos', 'fallas') order by c.relname loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from tienda.%I x', t) into filas;
    tablas := tablas || jsonb_build_object(t, filas);
  end loop;
  return jsonb_build_object('hecha', tienda.ahora(), 'version', tienda.version(), 'tablas', tablas,
    'numeros', (select coalesce(jsonb_object_agg(s.sequencename, s.last_value), '{}') from pg_catalog.pg_sequences s where s.schemaname = 'tienda' and s.last_value is not null),
    'personas', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'mail', u.mail, 'confirmada_en', u.confirmada_en, 'invitada', u.invitada, 'creada_en', u.creada_en)), '[]') from cuentas.personas u));
end $$;

-- Queda anotado cuándo se guardó la última: el panel avisa si dejaron de hacerse.
create function tienda.copia_hecha(p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ begin
  update tienda.ajustes set ultima_copia = tienda.ahora();
  return to_jsonb(true);
end $$;

-- Lo que falló. Los registros de Vercel duran una hora: esto queda un mes, para poder mirarlo después. Llega sin datos de nadie (ver `anotar`).
create table tienda.fallas (
  dia date not null,
  donde text not null check (char_length(donde) <= 200),
  que text not null check (char_length(que) <= 400),
  veces integer not null default 1,
  ultima timestamptz not null,
  primary key (dia, donde, que)
);
alter table tienda.fallas enable row level security;
revoke all on tienda.fallas from public, tienda_publica, tienda_persona, tienda_servidor;

-- La que se repite suma una vez más. Hasta cien distintas por día: que algo que falla de mil maneras no llene la base.
create function tienda.anotar_falla(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$ declare v_donde text := left(coalesce(p ->> 'donde', ''), 200); v_que text := left(coalesce(p ->> 'que', ''), 400); begin
  update tienda.fallas f set veces = f.veces + 1, ultima = tienda.ahora() where f.dia = tienda.hoy() and f.donde = v_donde and f.que = v_que;
  if not found and (select count(*) from tienda.fallas f where f.dia = tienda.hoy()) < 100 then
    insert into tienda.fallas as f (dia, donde, que, ultima) values (tienda.hoy(), v_donde, v_que, tienda.ahora())
      on conflict (dia, donde, que) do update set veces = f.veces + 1, ultima = excluded.ultima;
  end if;
  return to_jsonb(true);
end $$;
