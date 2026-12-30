import type { Conexion } from '../app/infraestructura/base.server.ts';
import { cifrar } from '../app/infraestructura/identidad.server.ts';
import { ponerDatosDeFroda } from '../publicar/froda.ts';
import cuentas from './cuentas.json';

const crear = async (conexion: Conexion, mail: string, clave: string): Promise<string> =>
  (await conexion.consultar<{ id: string }>('insert into cuentas.personas (mail, clave, confirmada_en) values ($1, $2, now()) returning id', [mail, await cifrar(clave)]))[0]!.id;

/** La cuenta del equipo y los datos confirmados de FRODA. Devuelve quién es. */
export async function cuentaDelEquipo(conexion: Conexion, clave: string): Promise<string> {
  const id = await crear(conexion, cuentas.equipo.mail, clave);
  await conexion.consultar(`insert into tienda.equipo (id, nombre, rol) values ($1, $2, 'administradora')`, [id, cuentas.equipo.nombre]);
  await ponerDatosDeFroda(conexion);
  await conexion.consultar('update tienda.ajustes set modo_prueba = true, abierta = true');
  return id;
}

/** Las dos cuentas de prueba, con contraseñas que están a la vista. Solo para una tienda con datos inventados. */
export async function cuentasDePrueba(conexion: Conexion): Promise<string> {
  await crear(conexion, cuentas.clienta.mail, cuentas.clienta.clave);
  return cuentaDelEquipo(conexion, cuentas.equipo.clave);
}
