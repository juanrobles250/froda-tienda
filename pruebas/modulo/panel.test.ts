import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import type { Panel, PrendaEditada } from '../../app/aplicacion/puertos-panel.ts';
import { compra, motivo, mundoLocal, type Creado, type Mundo } from './preparar.ts';

let m: Mundo; let panel: Panel;
beforeAll(async () => { m = await mundoLocal(); panel = panelDe(m.base, m.duena.id); });
afterAll(() => m.cerrar());

const nueva = (c: Partial<PrendaEditada> = {}): PrendaEditada => ({ id: null, slug: 'blusa', nombre: 'Blusa', descripcion: '', tipo: 'Blusas', color: 'Blanco', precio: 100, combina: [], talles: [{ id: null, nombre: 'M', medidas: '', libres: 1, libresVistas: 0 }], ...c });

describe('guardar dos veces lo mismo', () => {
  it('una prenda nueva cuya respuesta se perdió no se duplica al reintentar', async () => {
    const id = randomUUID();
    const [a, b] = await Promise.all([panel.guardarPrenda(nueva({ nueva: id })), panel.guardarPrenda(nueva({ nueva: id }))]);
    expect(a).toEqual(b);
    expect(a.id).toBe(id);
    expect((await panel.prendas()).filter((p) => p.nombre === 'Blusa')).toHaveLength(1);
    expect((await panel.prenda(id))!.talles).toHaveLength(1);
  });
  it('repetir un cambio con la versión vieja se frena: las unidades no se suman dos veces', async () => {
    const { id } = await panel.guardarPrenda(nueva({ slug: 'top', nombre: 'Top' }));
    const antes = (await panel.prenda(id))!;
    const cambio = nueva({ id, version: antes.version, nombre: 'Top', talles: [{ id: antes.talles[0]!.id, nombre: 'M', medidas: '', libres: 2, libresVistas: 1 }, { id: null, nombre: 'L', medidas: '', libres: 1, libresVistas: 0 }] });
    await panel.guardarPrenda(cambio);
    expect(await motivo(panel.guardarPrenda(cambio))).toBe('cambio_en_el_medio');
    expect((await panel.prenda(id))!.talles.map((t) => [t.nombre, t.unidades])).toEqual([['M', 2], ['L', 1]]);
  });
  it('un pedido que entra mientras se edita no frena el guardado ni se pisa', async () => {
    const g = await m.prenda({ nombre: 'Falda', unidades: 2 });
    const antes = (await panel.prenda(g.id))!;
    await m.base.llamar<Creado>('crear_pedido', compra(g.talles), 'servidor');
    await panel.guardarPrenda(nueva({ id: g.id, version: antes.version, nombre: 'Falda larga', precio: 4_500_000, talles: [{ id: g.talles[0]!, nombre: 'M', medidas: '', libres: 2, libresVistas: 2 }] }));
    expect((await panel.prenda(g.id))!.talles[0]).toMatchObject({ unidades: 2, reservadas: 1 });
  });
});
