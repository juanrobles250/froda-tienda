// Lo que hace el equipo desde el panel, con los datos de siempre ya puestos.
import { randomUUID } from 'node:crypto';
import type { CambioDePrendas, ClientaNueva, Panel, PrendaDelPanel, PrendaEditada, VentaCorregida, VentaNueva } from '../../app/aplicacion/puertos-panel.ts';
import type { Falla } from '../../app/dominio/falla.ts';
import { libres as libresDe } from '../../app/dominio/prenda.ts';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { compra, type Creado, type Mundo } from './preparar.ts';

export const PRECIO = 4_500_000;
/** Una clienta cualquiera, para lo que queda pendiente. */
export const CUALQUIERA: ClientaNueva = { nombre: 'Una clienta', telefono: '', instagram: '', aceptaDatos: false };

export async function equipoDe(m: Mundo) {
  const panel = panelDe(m.base, m.duena.id);
  const medios = await panel.medios();
  const [efectivo, transferencia] = [medios.find((x) => x.web === 'efectivo')!.id, medios.find((x) => x.web === 'transferencia')!.id];
  // Sin clienta mientras quede paga. Si queda debiendo hace falta una, y se pone sola (R27).
  const venta = (talles: string[], c: Partial<VentaNueva> = {}): VentaNueva => {
    const v: VentaNueva = {
      intento: randomUUID(), canal: 'showroom', fecha: null, lineas: talles.map((talle) => ({ talle, precio: PRECIO })), descuento: 0, entrega: 'llevada', envio: null, envioForma: '',
      direccion: null, notas: '', ficha: null, clienta: null, pagos: [{ monto: PRECIO * talles.length, medio: efectivo }], hasta: null, ...c,
    };
    const suma = (n: number[]) => n.reduce((a, b) => a + b, 0);
    const debe = suma(v.lineas.map((l) => l.precio)) - v.descuento + (v.entrega === 'envio' ? v.envio ?? 0 : 0) - suma(v.pagos.map((p) => p.monto)) - (v.aFavor ?? 0);
    return debe > 0 && !v.ficha && !('clienta' in c) ? { ...v, clienta: CUALQUIERA } : v;
  };
  // Lo que se manda junto con cada botón es lo que mostraba la pantalla: la versión de la venta y lo que tenía cobrado.
  const vista = async (id: string) => (await panel.venta(id))!;
  const cambio = async (id: string, c: Partial<CambioDePrendas>): Promise<CambioDePrendas> => ({ intento: randomUUID(), id, version: (await vista(id)).version, devueltas: [], nuevas: [], sale: 'llevada', cobro: null, reintegro: null, ...c });
  return {
    panel, efectivo, transferencia, venta, vista, cambio,
    cambiar: async (id: string, c: Partial<CambioDePrendas>) => panel.cambiarPrendas(await cambio(id, c)),
    cancelar: async (id: string, reintegro: { monto: number; medio: string } | null = null, fallas: string[] = []) => panel.cancelar({ intento: randomUUID(), id, cobrado: (await vista(id)).cobrado, fallas, reintegro }),
    cobrar: async (id: string, monto: number, c: object = {}) => panel.cobrar({ intento: randomUUID(), id, cobrado: (await vista(id)).cobrado, monto, medio: efectivo, fecha: null, ...c }),
    corregir: async (id: string, c: Partial<VentaCorregida>) => {
      const v = await vista(id);
      return panel.corregir({ id, version: v.version, canal: v.canal, fecha: null, descuento: v.descuento, envio: v.envio, envioForma: v.envioForma, notas: v.notas, entregadaEl: null, ficha: v.ficha?.id ?? null, clienta: null, ...c });
    },
    enLaWeb: (talles: string[], c: object = {}) => m.base.llamar<Creado>('crear_pedido', compra(talles, { totalVisto: PRECIO * talles.length, ...c }), 'servidor'),
    idWeb: async (numero: number) => (await panel.ventas({ buscar: String(numero) }))[0]!.id,
    libres: async (prenda: string) => (await panel.prenda(prenda))!.talles.map(libresDe),
    seOfrece: async (prenda: string) => (await m.base.llamar<{ id: string }[]>('catalogo')).some((p) => p.id === prenda),
    /** El formulario de una prenda, como queda al abrirlo. */
    formulario: (p: PrendaDelPanel, c: Partial<PrendaEditada> = {}): PrendaEditada => ({
      id: p.id, nueva: null, version: p.version, slug: p.slug, nombre: p.nombre, descripcion: p.descripcion, tipo: p.tipo, color: p.color, precio: p.precio, combina: p.combina,
      proveedor: p.proveedor, viaje: p.viaje?.id ?? null, costo: p.costo, notas: p.notas,
      talles: p.talles.map((t) => ({ id: t.id, nombre: t.nombre, medidas: t.medidas, libres: libresDe(t), libresVistas: libresDe(t) })), ...c,
    }),
    otraPersona: async (nombre: string): Promise<Panel> => {
      const mail = `${randomUUID().slice(0, 8)}@prueba.test`;
      const { id } = await m.persona(mail);
      await panel.guardarPersona({ mail, nombre, rol: 'administradora' });
      return panelDe(m.base, id);
    },
    hayEn: async (medio: string) => (await panel.caja()).medios.find((x) => x.id === medio)?.hay ?? 0,
  };
}

export const falla = async (t: Promise<unknown>) => { try { await t; return null; } catch (e) { return e as Falla; } };
