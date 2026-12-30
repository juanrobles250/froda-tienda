-- Saca los datos de froda-sistema para pasarlos a la tienda. Se pega en su editor SQL, en Supabase, y el resultado se guarda como un archivo .json.
-- Solo lee: no cambia ni borra nada. No trae contraseñas ni claves, y del equipo salen solo el nombre y el permiso.
-- El archivo tiene datos de clientas de verdad: no va al repositorio ni a un chat, y se borra cuando el pase está hecho.
with n as (select id from public.negocios where prefijo = 'FR')
select jsonb_build_object(
  'negocios', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.negocios t where t.id in (select id from n)),
  'equipo', (select coalesce(jsonb_agg(jsonb_build_object('nombre', t.nombre, 'rol', t.rol) order by t.creado), '[]') from public.miembros t where t.negocio_id in (select id from n)),
  'listas', (select coalesce(jsonb_agg(to_jsonb(t) order by t.tipo, t.orden, t.nombre), '[]') from public.listas t where t.negocio_id in (select id from n)),
  'prendas', (select coalesce(jsonb_agg(to_jsonb(t) order by t.numero), '[]') from public.prendas t where t.negocio_id in (select id from n)),
  'clientas', (select coalesce(jsonb_agg(to_jsonb(t) order by t.creado, t.id), '[]') from public.clientas t where t.negocio_id in (select id from n)),
  'ventas', (select coalesce(jsonb_agg(to_jsonb(t) order by t.numero), '[]') from public.ventas t where t.negocio_id in (select id from n)),
  'items', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.venta_items t where t.negocio_id in (select id from n)),
  'pagos', (select coalesce(jsonb_agg(to_jsonb(t) order by t.creado, t.id), '[]') from public.pagos t where t.negocio_id in (select id from n)),
  'gastos', (select coalesce(jsonb_agg(to_jsonb(t) order by t.creado, t.id), '[]') from public.gastos t where t.negocio_id in (select id from n)),
  'caja', (select coalesce(jsonb_agg(to_jsonb(t) order by t.creado, t.id), '[]') from public.caja_movimientos t where t.negocio_id in (select id from n))
) as datos;
