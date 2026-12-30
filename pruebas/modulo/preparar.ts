// Lo que comparten las pruebas de módulo: una base nueva, con datos inventados solo para probar.
import { randomUUID } from 'node:crypto';
import { crearBase, type Base, type Conexion } from '../../app/infraestructura/base.server.ts';
import { abrirPglite } from '../../app/infraestructura/pglite.server.ts';
import type { Falla } from '../../app/dominio/falla.ts';
import { crearEn, type Abierta } from './postgres.ts';

export interface Mundo {
  base: Base;
  conexion: Conexion;
  /** La que usa el sitio: con lo que las cuentas y los permisos tienen que alcanzar. */
  web: Conexion;
  duena: { id: string };
  /** Adelanta el reloj de la base. */
  hora(cuando: Date | null): Promise<void>;
  persona(mail?: string): Promise<{ id: string }>;
  prenda(datos?: DatosPrenda): Promise<{ id: string; slug: string; talles: string[] }>;
  cerrar(): Promise<void>;
}
interface DatosPrenda { nombre?: string; precio?: number | null; talles?: (string | null)[]; unidades?: number; publicar?: boolean; combina?: string[] }

export async function mundo({ conexion, web, cerrar }: Abierta): Promise<Mundo> {
  const base = crearBase(web);
  const persona = async (mail = `${randomUUID().slice(0, 8)}@prueba.test`) =>
    (await conexion.consultar<{ id: string }>('insert into cuentas.personas (mail, confirmada_en) values ($1, now()) returning id', [mail]))[0]!;
  const duena = await persona();
  // Ya eligió su contraseña: quien todavía no la tiene no cuenta como administradora. Con esta no se puede entrar.
  await conexion.consultar(`update cuentas.personas set clave = 'sin.clave' where id = $1`, [duena.id]);
  await conexion.consultar(`insert into tienda.equipo (id, nombre, rol) values ($1, $2, 'administradora')`, [duena.id, 'Equipo']);
  return {
    base, conexion, web, duena, persona, cerrar,
    async hora(cuando) { for (const c of new Set([conexion, web])) await c.consultar(`select set_config('tienda.ahora', $1, false)`, [cuando?.toISOString() ?? '']); },
    async prenda({ nombre = 'Vestido de prueba', precio = 4_500_000, talles = ['M'], unidades = 1, publicar = true, combina = [] } = {}) {
      const { id, slug } = await base.llamar<{ id: string; slug: string }>('guardar_prenda', {
        slug: nombre.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        nombre, descripcion: '', tipo: 'Vestidos', color: 'Negro', precio, combina,
        talles: talles.map((t) => ({ nombre: t, medidas: '', libres: unidades, libresVistas: 0 })),
      }, duena);
      if (publicar) {
        await base.llamar('sumar_foto', { prenda: id, clave: randomUUID().replaceAll('-', ''), formato: 'webp', ancho: 1080, alto: 1350, anchos: [320, 1080], alternativo: '' }, duena);
        await base.llamar('publicar_prenda', { id }, duena);
      }
      const v = await base.llamar<{ talles: { id: string }[] }>('panel_prenda', { id }, duena);
      return { id, slug, talles: v.talles.map((t) => t.id) };
    },
  };
}

/** En memoria. Con `BASE_DE_PRUEBA`, en ese PostgreSQL (ver pruebas/en-postgres.mjs): son las mismas pruebas sobre la clase de base que hay en internet. */
export async function baseNueva(): Promise<Abierta> {
  const { BASE_DE_PRUEBA } = process.env;
  if (BASE_DE_PRUEBA) { const { hostname: host, port } = new URL(BASE_DE_PRUEBA); return crearEn({ host, port: Number(port) }); }
  const { db, conexion } = await abrirPglite();
  return { conexion, web: conexion, cerrar: () => db.close() };
}
export const mundoLocal = async (): Promise<Mundo> => mundo(await baseNueva());

export const compra = (talles: string[], cambios: Record<string, unknown> = {}) => ({
  intento: randomUUID(), talles, nombre: 'Carla Prueba', mail: `${randomUUID().slice(0, 8)}@prueba.test`,
  telefono: String(3_800_000_000 + Math.floor(Math.random() * 99_999_999)), entrega: 'retiro', pago: 'transferencia', totalVisto: 4_500_000, conexion: randomUUID(), ...cambios,
});

export interface Creado { numero: number; codigo: string; repetido: boolean }

/** Devuelve el motivo de la falla, o 'ok' si no falló. */
export const motivo = async (tarea: Promise<unknown>): Promise<string> => {
  try { await tarea; return 'ok'; } catch (e) { return (e as Falla).motivo ?? `error: ${(e as Error).message}`; }
};
