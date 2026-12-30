// Arma la tienda de prueba desde cero: base, prendas con fotos de la marca y dos cuentas.
// Con `conDatos`, además, precios, talles, clientas, ventas y todo lo que pasa en seis meses. Es todo inventado.
import { join } from 'node:path';
import type { Panel } from '../app/aplicacion/puertos-panel.ts';
import { crearBase, type Base, type Conexion } from '../app/infraestructura/base.server.ts';
import { abrirPglite } from '../app/infraestructura/pglite.server.ts';
import { panelDe } from '../app/infraestructura/panel-sql.server.ts';
import { fotosEnDisco } from '../app/infraestructura/disco.server.ts';
import { cuentasDePrueba } from './cuentas.ts';
import { ponerFotosDe } from './fotos.ts';
import { llenar } from './llenar.ts';
import { cargarPrendas, type PrendaSembrada } from './prendas.ts';
import datos from './prendas.json';

/** Las cuentas, los horarios y la zona de envío: lo que tienen en común las dos tiendas de prueba. */
export async function empezar(conexion: Conexion): Promise<{ base: Base; panel: Panel }> {
  const base = crearBase(conexion);
  const panel = panelDe(base, await cuentasDePrueba(conexion));
  // Horarios inventados, solo para poder probar las citas. Los de verdad los carga el equipo; hasta entonces, la tienda no ofrece ninguno.
  const agenda = await panel.agenda();
  await panel.guardarAgenda({ version: agenda.version, minutos: 45, lugares: 1, antesHoras: 2, dias: 30, semana: [1, 2, 3, 4, 5, 6].map((dia) => (dia === 6 ? { dia, desde: '10:00', hasta: '13:00' } : { dia, desde: '17:00', hasta: '20:00' })), especiales: [] });
  await conexion.consultar(`insert into tienda.zonas (nombre, plazo) values ('[ZONA DE ENVÍO]', '[PLAZO]')`);
  return { base, panel };
}

/** `deFotos` es la que dice `carpetaDeFotos`. */
export async function sembrar(carpeta: string, deFotos: string, conDatos = false): Promise<void> {
  const { db, conexion } = await abrirPglite(join(carpeta, 'base'));
  const hay = await conexion.consultar('select 1 from tienda.prendas limit 1');
  if (hay.length) { await db.close(); throw new Error('La tienda de prueba ya tiene prendas. Para empezar de cero: npm run sembrar -- --de-cero'); }

  const { base, panel } = await empezar(conexion);
  const ponerFotos = ponerFotosDe(deFotos, panel, fotosEnDisco(join(carpeta, 'fotos')));
  const prendas = datos.prendas as PrendaSembrada[];
  if (conDatos) await llenar(base, conexion, panel, prendas, ponerFotos);
  else await cargarPrendas(panel, conexion, prendas, ponerFotos);
  await db.close();
}
