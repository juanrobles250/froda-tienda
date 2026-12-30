// Los puertos de `aplicacion/puertos.ts`, resueltos con las funciones de la base.
import type { ParaCopiar } from '../aplicacion/copiar.ts';
import type { Avisos, Citas, Inventario, MiCuenta, Pedidos, Tienda } from '../aplicacion/puertos.ts';
import type { Base } from './base.server.ts';

export const inventarioDe = (b: Base): Inventario => ({
  catalogo: () => b.llamar('catalogo'),
  ficha: (slug) => b.llamar('ficha', { slug }),
  lineas: (talles) => (talles.length ? b.llamar('lineas', { talles }) : Promise.resolve([])),
  porCodigo: (codigo) => b.llamar('por_codigo', { codigo }),
});

export const pedidosDe = (b: Base): Pedidos => ({
  crear: (p) => b.llamar('crear_pedido', p, 'servidor'),
  delIntento: (intento) => b.llamar('pedido_del_intento', { intento }, 'servidor'),
  ver: (codigo, mail) => b.llamar('ver_pedido', { codigo, ...(mail ? { mail } : {}) }, 'servidor'),
  datosParaPagar: (codigo) => b.llamar('datos_para_pagar', { codigo }, 'servidor'),
  liberarVencidas: () => b.llamar('liberar_vencidas', {}, 'servidor'),
});

export const tiendaDe = (b: Base): Tienda => ({
  ajustes: () => b.llamar('ajustes_publicos'),
  pedirArrepentimiento: (p) => b.llamar('pedir_arrepentimiento', p, 'servidor'),
  permitido: (clave, maximo, segundos) => b.llamar('contar_intento', { clave, maximo, segundos }, 'servidor'),
});

export const citasDe = (b: Base): Citas => ({
  libres: () => b.llamar('citas_libres'),
  pedir: (c) => b.llamar('pedir_cita', c, 'servidor'),
  ver: (codigo) => b.llamar('ver_cita', { codigo }, 'servidor'),
  cancelar: (codigo) => b.llamar('cancelar_cita', { codigo }, 'servidor'),
});

export const avisosDe = (b: Base): Avisos => ({
  tomar: () => b.llamar('tomar_avisos', {}, 'servidor'),
  resultado: (id, problema) => b.llamar('aviso_resultado', { id, ...(problema ? { problema } : {}) }, 'servidor'),
});

export const copiaDe = (b: Base): ParaCopiar => ({
  sacar: () => b.llamar('copia', {}, 'servidor'),
  hecha: () => b.llamar('copia_hecha', {}, 'servidor'),
});

export const miCuentaDe = (b: Base, id: string): MiCuenta => ({
  rol: () => b.llamar('mi_rol', {}, { id }),
  pedidos: () => b.llamar('mis_pedidos', {}, { id }),
  citas: () => b.llamar('mis_citas', {}, { id }),
  perfil: () => b.llamar('mi_perfil', {}, { id }),
  guardarPerfil: (p) => b.llamar('guardar_perfil', p, { id }),
  vincular: async (codigo) => Boolean(await b.llamar('vincular_pedido', { codigo }, { id })),
  olvidarme: () => b.llamar('olvidarme', {}, { id }),
});
