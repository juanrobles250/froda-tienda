-- Quién puede correr cada operación. Lista cerrada: lo que no está acá no lo puede correr nadie desde afuera.
-- Una operación nueva trae su permiso en su propio archivo, después de este: los que ya se publicaron no se cambian.

revoke all on all functions in schema tienda from public, tienda_publica, tienda_persona;
do $$
declare f text;
  publicas text[] := array['ajustes_publicos', 'catalogo', 'ficha', 'por_codigo', 'lineas', 'citas_libres'];
  propias text[] := array['mis_pedidos', 'mi_perfil', 'guardar_perfil', 'vincular_pedido', 'olvidarme', 'mi_rol', 'mis_citas'];
  servidor text[] := array['crear_pedido', 'ver_pedido', 'datos_para_pagar', 'liberar_vencidas', 'pedir_arrepentimiento',
    'pedido_del_intento', 'contar_intento', 'tomar_avisos', 'aviso_resultado', 'pedir_cita', 'ver_cita', 'cancelar_cita', 'version', 'copia', 'copia_hecha', 'anotar_falla'];
  equipo text[] := array['panel_prendas', 'panel_prenda', 'guardar_prenda', 'publicar_prenda', 'retirar_prenda', 'borrar_prenda',
    'unir_color', 'separar_color', 'panel_viajes', 'guardar_viaje', 'borrar_viaje',
    'sumar_foto', 'cambiar_foto', 'ordenar_fotos', 'quitar_foto', 'panel_medios', 'panel_arrepentimientos', 'resolver_arrepentimiento',
    'panel_hoy', 'panel_pedidos', 'panel_pedido', 'panel_para_vender', 'registrar_venta', 'cambiar_venta', 'marcar_pagado', 'anotar_pago',
    'avanzar_pedido', 'cambiar_prendas', 'arreglar_falla', 'cancelar_pedido', 'extender_reserva', 'panel_clientas', 'panel_clienta', 'guardar_clienta',
    'panel_cuentas', 'panel_cuenta', 'cobrar_cuenta', 'usar_a_favor', 'panel_cuentas_web',
    'panel_citas', 'panel_cita', 'panel_libres', 'guardar_cita', 'anular_cita', 'marcar_cita', 'panel_agenda', 'guardar_agenda'];
  administradora text[] := array['panel_ajustes', 'guardar_ajustes', 'guardar_medios', 'abrir_tienda', 'panel_equipo', 'guardar_persona', 'dar_acceso', 'sacar_persona', 'borrar_clienta',
    'poner_precios', 'quitar_pago', 'panel_caja', 'mover_caja', 'cerrar_caja', 'guardar_gasto', 'borrar_gasto', 'guardar_ingreso', 'panel_finanzas', 'panel_inversion', 'panel_exportar'];
begin
  foreach f in array publicas loop execute format('grant execute on function tienda.%I(jsonb) to tienda_publica, tienda_persona, tienda_servidor', f); end loop;
  foreach f in array propias || equipo || administradora loop execute format('grant execute on function tienda.%I(jsonb) to tienda_persona', f); end loop;
  foreach f in array servidor loop execute format('grant execute on function tienda.%I(jsonb) to tienda_servidor', f); end loop;
  -- `mis_pedidos` y `guardar_perfil` corren con los permisos de la clienta y usan esta.
  grant execute on function tienda.ahora() to tienda_persona;
end $$;
