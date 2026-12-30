-- Lo mínimo de Supabase que necesita el esquema para correr en PGlite
-- (modo de prueba en el navegador y pruebas automáticas). En Supabase no se usa.

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key,
  email text
);

-- Igual que auth.uid() de Supabase: lee el usuario del token de la sesión.
create or replace function auth.uid() returns uuid
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end $$;

grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
