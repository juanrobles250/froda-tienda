// Los datos de FRODA que están confirmados. Lo demás se completa desde Ajustes, y mientras tanto la tienda lo muestra entre corchetes.
import type { Conexion } from '../app/infraestructura/base.server.ts';

const CAMBIOS = 'Los cambios son dentro de los 10 días corridos desde que recibís la prenda, sin usar y con la etiqueta puesta. Si es por talle, te buscamos algo que te quede bien.';

export const ponerDatosDeFroda = (conexion: Conexion): Promise<unknown> =>
  conexion.consultar(`update tienda.ajustes set whatsapp = '5493865687508', instagram = 'frodaoficial', retiro_direccion = 'Ñuñorco 201, depto 1D', cambio_dias = 10, cambios_texto = $1`, [CAMBIOS]);
