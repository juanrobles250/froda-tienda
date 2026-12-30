// Fotos y mails del modo local, en una carpeta de esta computadora.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Carta, Correo, DepositoFotos } from '../aplicacion/puertos.ts';
import { NOMBRE_DE_FOTO } from '../dominio/foto.ts';

export function fotosEnDisco(carpeta: string): DepositoFotos {
  const ruta = (n: string) => { if (!NOMBRE_DE_FOTO.test(n)) throw new Error('Nombre de foto no válido'); return join(carpeta, n); };
  return {
    async guardar(nombre, bytes) { await mkdir(carpeta, { recursive: true }); await writeFile(ruta(nombre), bytes); },
    async leer(nombre) { return NOMBRE_DE_FOTO.test(nombre) ? readFile(ruta(nombre)).catch(() => null) : null; },
    async borrar(nombres) { await Promise.all(nombres.map((n) => rm(ruta(n), { force: true }))); },
  };
}

export type CartaGuardada = Carta & { cuando: string };
/** El archivo que marca una carpeta con datos de clientas de verdad. Ahí no hay cuentas con contraseña conocida, y la tienda no se abre a la red. */
export const DATOS_REALES = 'datos-reales';

/** Los mails no salen de esta computadora: quedan guardados para poder leerlos en el panel. */
export function correoEnMemoria(maximo = 60): Correo & { bandeja(): CartaGuardada[] } {
  const cartas: CartaGuardada[] = [];
  return {
    async enviar(c) { cartas.unshift({ ...c, cuando: new Date().toISOString() }); cartas.length = Math.min(cartas.length, maximo); },
    bandeja: () => cartas,
  };
}
