// El único lugar donde se decide quién implementa cada puerto.
import { createHmac } from 'node:crypto';
import { mandarAvisos } from '../aplicacion/cartas.ts';
import { copiar, type Copias } from '../aplicacion/copiar.ts';
import type { Avisos, Citas, Correo, DepositoFotos, Identidad, Inventario, MiCuenta, Pedidos, Tienda } from '../aplicacion/puertos.ts';
import type { Panel } from '../aplicacion/puertos-panel.ts';
import { avisosDe, citasDe, copiaDe, inventarioDe, miCuentaDe, pedidosDe, tiendaDe } from './almacen-sql.server.ts';
import { crearBase, type Conexion } from './base.server.ts';
import type { CartaGuardada } from './disco.server.ts';
import { identidadDe } from './identidad.server.ts';
import { panelDe } from './panel-sql.server.ts';

export interface Servicios {
  inventario: Inventario; pedidos: Pedidos; citas: Citas; tienda: Tienda; avisos: Avisos; fotos: DepositoFotos; identidad: Identidad;
  /** Si hay quien mande los mails. Sin eso, ninguna pantalla dice que mandó uno (R44). */
  conMails: boolean;
  cuenta(id: string): MiCuenta;
  panel(id: string): Panel;
  /** Una huella de la conexión, para poner topes sin guardar la dirección de nadie. */
  huella(conexion: string): string;
  /** Limpieza y mails pendientes. Se corre cada tanto y después de cada cambio. */
  mantenimiento(sitio: string): Promise<void>;
  /** La copia de seguridad del día (RNF14). Vacío: en esta computadora no se hace. */
  copiaDelDia: (() => Promise<void>) | null;
  /** Solo en esta computadora: los mails que se habrían mandado y la cuenta para probar el panel. Con datos reales no hay cuenta para probar. */
  prueba: { bandeja(): CartaGuardada[]; equipo: { mail: string; clave: string } | null } | null;
}

/** Lo que cambia entre esta computadora e internet. */
export interface Piezas { conexion: Conexion; fotos: DepositoFotos; correo: Correo | null; llave: string; copias?: Copias; prueba?: Servicios['prueba'] }

export function armar({ conexion, fotos, correo, llave, copias, prueba = null }: Piezas): Servicios {
  const base = crearBase(conexion);
  const [avisos, tienda, pedidos] = [avisosDe(base), tiendaDe(base), pedidosDe(base)];
  return {
    inventario: inventarioDe(base), pedidos, citas: citasDe(base), tienda, avisos, fotos, identidad: identidadDe(conexion, correo), conMails: !!correo, prueba,
    cuenta: (id) => miCuentaDe(base, id),
    panel: (id) => panelDe(base, id),
    huella: (c) => createHmac('sha256', llave).update(c).digest('hex').slice(0, 32),
    async mantenimiento(sitio) {
      await pedidos.liberarVencidas();
      if (correo) await mandarAvisos({ avisos, correo }, await tienda.ajustes(), sitio, Date.now());
    },
    copiaDelDia: copias ? () => copiar({ origen: copiaDe(base), copias }, Date.now()) : null,
  };
}

/** `TIENDA_MODO` se fija al construir: la tienda publicada no lleva la base de esta computadora ni las cuentas de prueba, y la de prueba no sabe conectarse a internet. */
const abrir = async (): Promise<Servicios> => (process.env.TIENDA_MODO === 'publica'
  ? (await import('./servicios-en-linea.server.ts')).abrirEnLinea()
  : (await import('./servicios-locales.server.ts')).abrirLocales());

// La base de esta computadora admite un solo programa y una sola apertura: se guarda acá para que recargar el código no la abra dos veces.
const global_ = globalThis as { __froda?: Promise<Servicios> | undefined };
/** Si no se pudo conectar, la próxima visita prueba de nuevo. */
export const servicios = (): Promise<Servicios> => (global_.__froda ??= abrir().catch((e: unknown) => { global_.__froda = undefined; throw e; }));
