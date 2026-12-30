-- Las cuentas y los permisos: lo primero que se crea.
-- La base es PostgreSQL común y no usa nada propio de ningún proveedor. Corre igual en esta computadora (PGlite), en las pruebas y en internet, y se puede mudar.

-- Tres permisos: lo que puede cualquiera que entra a la tienda, lo que puede una persona con su cuenta y lo que hace el servidor.
-- Con `tienda_web` se conecta el sitio. En cada operación toma uno de los tres, y nada más: no toca las tablas por su cuenta ni cambia cómo están hechas.
-- No por eso su clave deja de ser delicada: con ella se hace todo lo que hace el sitio, a nombre de cualquiera, y se leen los mails y las huellas de las contraseñas.
do $$
declare r text;
begin
  foreach r in array array['tienda_publica', 'tienda_persona', 'tienda_servidor', 'tienda_web'] loop
    -- Los permisos son de todo el servidor: si ya están, los creó otra base de la tienda.
    begin execute format('create role %I nologin noinherit', r); exception when duplicate_object or unique_violation then null; end;
  end loop;
end $$;
grant tienda_publica, tienda_persona, tienda_servidor to tienda_web;
-- La dueña de la base también los puede tomar: así se cargan los datos por las mismas operaciones que usa el sitio.
do $$ begin execute format('grant tienda_publica, tienda_persona, tienda_servidor to %I', current_user); end $$;
-- Una operación que se cuelga no deja esperando a las demás.
alter role tienda_web set statement_timeout = '20s';
alter role tienda_web set lock_timeout = '10s';
alter role tienda_web set idle_in_transaction_session_timeout = '20s';

-- Todas las operaciones dicen dónde se buscan los nombres: primero lo propio de PostgreSQL y al final lo temporal. Si no se aclara, lo temporal va primero,
-- y quien se conecta podría dejar ahí un tipo llamado `uuid` con un programa adentro, para que lo corra la dueña.
create schema cuentas;
revoke all on schema cuentas from public;

create table cuentas.personas (
  id uuid primary key default gen_random_uuid(),
  mail text not null unique check (mail = lower(mail)),
  -- De la contraseña se guarda solo una huella. Vacía: todavía no eligió una.
  clave text not null default '',
  -- Vacío: nadie probó que esa dirección sea suya.
  confirmada_en timestamptz,
  -- La sumó el equipo. Mientras no esté confirmada entra solo con los enlaces que le pasan en mano: si el mail se anotó mal, por ahí le llegarían a otra persona.
  invitada boolean not null default false,
  creada_en timestamptz not null default now()
);
-- De la sesión y de los enlaces para elegir la contraseña, también solo una huella.
create table cuentas.sesiones (
  huella text primary key,
  persona_id uuid not null references cuentas.personas on delete cascade,
  vence_en timestamptz not null
);
create index sesiones_de on cuentas.sesiones (persona_id);
create table cuentas.enlaces (
  huella text primary key,
  persona_id uuid not null references cuentas.personas on delete cascade,
  -- Si llegó a su casilla, usarlo prueba que la dirección es suya. El que pasa en mano alguien del equipo no prueba nada.
  por_mail boolean not null,
  vence_en timestamptz not null
);
create index enlaces_de on cuentas.enlaces (persona_id);

-- Quién hace la operación. Lo dice el servidor en cada una, después de reconocer la sesión.
create function cuentas.yo() returns uuid language sql stable set search_path = pg_catalog, pg_temp
as $$ select nullif(current_setting('tienda.quien', true), '')::uuid $$;
revoke all on function cuentas.yo() from public;

grant usage on schema cuentas to tienda_persona, tienda_web;
grant execute on function cuentas.yo() to tienda_persona;
grant select, insert, update, delete on cuentas.personas, cuentas.sesiones, cuentas.enlaces to tienda_web;
