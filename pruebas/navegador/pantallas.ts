// Todas las pantallas del panel, con una venta, una prenda, una cita y una cuenta de cada clase. Las usan las pruebas de márgenes y las de sin señal.
import type { Movida } from './casos.ts';

export const PANTALLAS: Record<string, (m: Movida) => string> = {
  hoy: () => '/panel', ventas: () => '/panel/pedidos', 'ventas buscadas': () => '/panel/pedidos?buscar=prueba', 'ventas de una prenda': (m) => `/panel/pedidos?prenda=${m.prenda}`,
  'venta entregada': (m) => `/panel/pedidos/${m.entregada}`, 'venta con cambio': (m) => `/panel/pedidos/${m.cambiada}`, 'venta cancelada': (m) => `/panel/pedidos/${m.cancelada}`, 'venta enviada': (m) => `/panel/pedidos/${m.enviada}`,
  'venta con seña': (m) => `/panel/pedidos/${m.sena}?recien`, 'venta que deben': (m) => `/panel/pedidos/${m.debe}`, 'venta con una falla': (m) => `/panel/pedidos/${m.conFalla}`, 'venta con un pago que llegó tarde': (m) => `/panel/pedidos/${m.tarde}`, 'venta de la web': (m) => `/panel/pedidos/${m.web}`, 'reserva de la web': (m) => `/panel/pedidos/${m.webReservada}`,
  'cambiar o devolver': (m) => `/panel/pedidos/${m.debe}/cambio`, 'corregir los datos': (m) => `/panel/pedidos/${m.enviada}/corregir`,
  vender: () => '/panel/vender', stock: () => '/panel/prendas', 'stock reservado': () => '/panel/prendas?ver=reservadas', prenda: (m) => `/panel/prendas/${m.prenda}`,
  clientas: () => '/panel/clientas', clienta: (m) => `/panel/clientas/${m.clienta}`, 'clienta nueva': () => '/panel/clientas/nueva',
  'las cuentas': () => '/panel/clientas?ver=cuentas', 'las que tienen cuenta en la web': () => '/panel/clientas?ver=web', 'la cuenta de quien debe y tiene a favor': (m) => `/panel/clientas/${m.clienta}/cuenta`, 'la de quien debe': (m) => `/panel/clientas/${m.cuentaDebe}/cuenta`,
  'la de quien tiene a favor': (m) => `/panel/clientas/${m.cuentaAFavor}/cuenta`, 'la de quien está al día': (m) => `/panel/clientas/${m.cuentaAlDia}/cuenta`, 'venderle a quien tiene a favor': (m) => `/panel/vender?clienta=${m.clienta}`,
  'el resumen del stock': () => '/panel/prendas?ver=resumen', 'lo que no está publicado': () => '/panel/prendas?ver=borrador', 'prenda sin nombre ni color, con su foto de referencia': (m) => `/panel/prendas/${m.sinDatos}`, 'otro color de una prenda': (m) => `/panel/prendas/nueva?color=${m.prenda}`,
  etiquetas: () => '/panel/etiquetas', 'etiquetas de una prenda': (m) => `/panel/etiquetas?prenda=${m.prenda}`, viajes: () => '/panel/viajes', precios: () => '/panel/precios',
  'prenda nueva': () => '/panel/prendas/nueva', devoluciones: () => '/panel/arrepentimientos', ajustes: () => '/panel/ajustes',
  finanzas: () => '/panel/finanzas', 'finanzas de un mes sin nada': () => '/panel/finanzas?mes=2026-01', caja: () => '/panel/caja', más: () => '/panel/mas', medios: () => '/panel/medios', equipo: () => '/panel/equipo',
  citas: () => '/panel/citas', 'citas pasadas': () => '/panel/citas?ver=pasadas', 'citas canceladas': () => '/panel/citas?ver=canceladas', 'cita de la web': (m) => `/panel/citas/${m.cita}`, 'cita de hoy': (m) => `/panel/citas/${m.citaDeHoy}`,
  'cita sin anotar': (m) => `/panel/citas/${m.citaSinAnotar}`, 'cita cancelada': (m) => `/panel/citas/${m.citaCancelada}`, 'cita nueva': () => '/panel/citas/nueva', 'días y horarios': () => '/panel/citas/horarios',
  'el pedido que venció con plata a favor, para la clienta': (m) => `/pedido/${m.codigoTarde}`, 'la cita, para la clienta': (m) => `/cita/${m.codigoDeCita}`, 'la cita cancelada, para la clienta': (m) => `/cita/${m.codigoCancelada}`,
};
