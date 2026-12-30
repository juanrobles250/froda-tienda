// La tienda publicada con las prendas y las cuentas de prueba, y cerrada al público, como nace.
import { fotosEnLinea } from '../../app/infraestructura/fotos-en-linea.server.ts';
import { carpetaDeFotos } from '../../semilla/carpeta-de-fotos.ts';
import { ponerFotosDe } from '../../semilla/fotos.ts';
import { cargarPrendas, type PrendaSembrada } from '../../semilla/prendas.ts';
import datos from '../../semilla/prendas.json' with { type: 'json' };
import { empezar } from '../../semilla/sembrar.ts';
import { LLAVE_DE_FOTOS } from '../deposito-de-prueba.ts';
import { abrirPublicada, type Publicada } from './vercel.ts';

export async function abrirConDatos(puerto?: number): Promise<Publicada> {
  const p = await abrirPublicada({ ...(puerto ? { puerto } : {}) });
  try {
    const { panel } = await empezar(p.conexion);
    await cargarPrendas(panel, p.conexion, datos.prendas as PrendaSembrada[], ponerFotosDe(await carpetaDeFotos(), panel, fotosEnLinea({ url: p.fotos.url, llave: LLAVE_DE_FOTOS })));
    // Con un precio inventado: sin precio, una prenda no se puede reservar.
    await p.conexion.consultar('update tienda.prendas set precio = 4500000');
    await p.conexion.consultar('update tienda.ajustes set modo_prueba = false, abierta = false, max_sin_pagar_conexion = 500');
    return p;
  } catch (e) { await p.cerrar(); throw e; }
}
