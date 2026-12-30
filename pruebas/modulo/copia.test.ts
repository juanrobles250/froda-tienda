// RNF14 · La copia de seguridad: que esté todo, que no lleve contraseñas y que con ella se arme la tienda de nuevo, igual.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { copiar } from '../../app/aplicacion/copiar.ts';
import type { Panel } from '../../app/aplicacion/puertos-panel.ts';
import type { Copia } from '../../app/dominio/copia.ts';
import { crearBase, type Base, type Conexion } from '../../app/infraestructura/base.server.ts';
import { huellaDe, identidadDe, nuevoCodigo } from '../../app/infraestructura/identidad.server.ts';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { apartado } from '../../publicar/base.ts';
import { restaurar } from '../../publicar/restaurar.ts';
import datos from '../../semilla/prendas.json';
import { llenar } from '../../semilla/llenar.ts';
import type { PrendaSembrada } from '../../semilla/prendas.ts';
import { empezar } from '../../semilla/sembrar.ts';
import { noCoinciden } from './controles.ts';
import { baseNueva } from './preparar.ts';

const sacar = (base: Base) => base.llamar<Copia>('copia', {}, 'servidor');
/** Lo que se compara: todo, menos el momento en que se sacó y el orden de los renglones. */
const contenido = ({ hecha: _, ...c }: Copia) => ({ ...c, personas: ordenadas(c.personas), tablas: Object.fromEntries(Object.entries(c.tablas).map(([t, f]) => [t, ordenadas(f)])) });
const ordenadas = (l: object[]) => l.map((x) => JSON.stringify(x, Object.keys(x).sort())).sort();

describe('RNF14 · con una copia se vuelve a armar todo', () => {
  let conexion: Conexion, web: Conexion, base: Base, panel: Panel, duena: string, copia: Copia;
  const cerrar: (() => Promise<void>)[] = [];
  beforeAll(async () => {
    const abierta = await baseNueva(); ({ conexion, web } = abierta); cerrar.push(abierta.cerrar);
    ({ base, panel } = await empezar(conexion));
    await llenar(base, conexion, panel, datos.prendas as PrendaSembrada[], async (id, p) => {
      for (const [, plano] of p.fotos) await panel.sumarFoto(id, { clave: randomUUID().replaceAll('-', ''), formato: 'webp', ancho: 1080, alto: 1440, anchos: [320, 1080], alternativo: '', plano });
    });
    duena = (await conexion.consultar<{ id: string }>(`select id from tienda.equipo where rol = 'administradora' limit 1`))[0]!.id;
    await panel.guardarPersona({ mail: 'sumada@prueba.test', nombre: 'Sumada', rol: 'ventas' }); // Una que todavía no entró.
    copia = await sacar(crearBase(web));
    expect(copia.personas).toContainEqual(expect.objectContaining({ mail: 'sumada@prueba.test', invitada: true, confirmada_en: null }));
  }, 90_000);
  afterAll(async () => { for (const c of cerrar) await c(); });

  it('trae todas las tablas, y ninguna viene vacía si tiene algo', async () => {
    const tablas = (await conexion.consultar<{ t: string }>(`select relname as t from pg_class where relnamespace = 'tienda'::regnamespace and relkind = 'r'`)).map((x) => x.t);
    expect(Object.keys(copia.tablas).sort()).toEqual(tablas.filter((t) => !['intentos', 'fallas'].includes(t)).sort());
    for (const t of Object.keys(copia.tablas)) expect([t, copia.tablas[t]!.length]).toEqual([t, (await conexion.consultar<{ n: number }>(`select count(*)::integer as n from tienda.${t}`))[0]!.n]);
    expect(copia.tablas.pedidos!.length).toBeGreaterThan(20);
  });

  it('no lleva contraseñas, sesiones ni enlaces para entrar', async () => {
    const yo = identidadDe(web, null), codigo = nuevoCodigo();
    await panel.darAcceso(duena, huellaDe(codigo));
    const sesion = await yo.elegirClave(codigo, 'una-clave-larga-de-prueba');
    const otra = nuevoCodigo(); await panel.darAcceso(duena, huellaDe(otra));
    const secretos = (await conexion.consultar<{ x: string }>(`select clave as x from cuentas.personas where clave <> '' union select huella from cuentas.sesiones union select huella from cuentas.enlaces`)).map((x) => x.x);
    expect([secretos.length > 2, secretos.includes(huellaDe(sesion!)), secretos.includes(huellaDe(otra))]).toEqual([true, true, true]);
    const texto = JSON.stringify(await sacar(base));
    expect(secretos.filter((s) => texto.includes(s))).toEqual([]);
  });

  it('armada de nuevo en otra base, está todo igual y se puede seguir trabajando', async () => {
    const nueva = await baseNueva(); cerrar.push(nueva.cerrar);
    copia = JSON.parse(JSON.stringify(await sacar(base))) as Copia; // Como sale del archivo.
    const vuelta = await restaurar(nueva.conexion, copia);
    expect([vuelta.entraron.pedidos, vuelta.apartado, vuelta.volvieron]).toEqual([copia.tablas.pedidos!.length, null, []]);
    const [b2, p2] = [crearBase(nueva.web), panelDe(crearBase(nueva.web), duena)];
    expect(contenido(await sacar(b2))).toEqual(contenido(copia));
    expect(await noCoinciden(nueva.conexion)).toEqual({});
    // Lo único distinto es desde cuándo está armada.
    for (const mirar of [async (p: Panel) => ({ ...(await p.hoy()), desde: '' }), (p: Panel) => p.caja(500), (p: Panel) => p.prendas(), (p: Panel) => p.clientas(), (p: Panel) => p.ventas({}), (p: Panel) => p.viajes()]) expect(await mirar(p2)).toEqual(await mirar(panel));
    // La numeración sigue donde estaba, y lo que las tablas hacen solas vuelve a andar.
    const alta = async (p: Panel) => {
      const { id } = await p.guardarPrenda({ id: null, slug: 'prenda-nueva', nombre: 'Prenda nueva', descripcion: '', tipo: 'Camisas', color: 'Blanco', precio: null, talles: [{ id: null, nombre: 'M', medidas: '', libres: 1, libresVistas: 0 }], combina: [] });
      return (await p.prenda(id))!.codigo;
    };
    expect(await alta(p2)).toBe(await alta(panel));
    // El registro de quién hizo qué sigue sin poder tocarse, y nadie entra con la contraseña de antes.
    await expect(nueva.conexion.consultar('delete from tienda.registro')).rejects.toThrow();
    const mail = (copia.personas as { id: string; mail: string }[]).find((x) => x.id === duena)!.mail;
    expect(await identidadDe(nueva.web, null).ingresar(mail, 'una-clave-larga-de-prueba')).toBeNull();
    const codigo = nuevoCodigo(); await p2.darAcceso(duena, huellaDe(codigo));
    expect(await identidadDe(nueva.web, null).elegirClave(codigo, 'otra-clave-larga-de-prueba')).not.toBeNull();
  }, 60_000);

  it('sobre la base que se usa: vuelve a como estaba, lo que había queda apartado donde el sitio no llega, y se borra cuando se diga', async () => {
    const suya = await baseNueva(); cerrar.push(suya.cerrar);
    // Como una copia de antes de que existiera el último cambio de la base: se arma como era, y después se le aplica.
    await restaurar(suya.conexion, { ...copia, version: copia.version.filter((v) => v.nombre !== '0009_permisos.sql') });
    const [b, p, yo] = [crearBase(suya.web), panelDe(crearBase(suya.web), duena), identidadDe(suya.web, null)];
    const mail = (copia.personas as { id: string; mail: string }[]).find((x) => x.id === duena)!.mail, codigo = nuevoCodigo();
    await p.darAcceso(duena, huellaDe(codigo));
    const abierta = (await yo.elegirClave(codigo, 'una-clave-larga-de-prueba'))!;
    const { id: seVa } = await p.guardarClienta({ id: null, nueva: null, version: null, nombre: 'Clienta que se va', telefono: '3815550199', instagram: '', mail: '', localidad: '', talles: '', notas: '', aceptaDatos: false });
    const buena = JSON.parse(JSON.stringify(await sacar(b))) as Copia;
    // Después de la copia alguien carga algo por error, y una clienta pide que borren sus datos.
    await p.guardarPrenda({ id: null, slug: 'por-error', nombre: 'Cargada por error', descripcion: '', tipo: 'Camisas', color: 'Blanco', precio: null, talles: [{ id: null, nombre: 'M', medidas: '', libres: 1, libresVistas: 0 }], combina: [] });
    await p.borrarClienta(seVa);

    const vuelta = await restaurar(suya.conexion, buena, { reemplazar: true, ahora: Date.parse('2026-12-25T15:04:05Z') });
    expect([vuelta.apartado, vuelta.volvieron]).toEqual(['antes_20261225150405', ['Clienta que se va']]);
    expect(contenido(await sacar(b))).toEqual(contenido(buena));
    expect(await noCoinciden(suya.conexion)).toEqual({});
    // Se entra con la contraseña de siempre; lo que estaba abierto se cerró.
    expect([await yo.quien(abierta), (await yo.ingresar(mail, 'una-clave-larga-de-prueba')) === null]).toEqual([null, false]);

    expect(await suya.conexion.consultar(`select nombre from tienda_antes_20261225150405.prendas where slug = 'por-error'`)).toEqual([{ nombre: 'Cargada por error' }]);
    const como = (rol: string, sql: string) => suya.web.transaccion(async (c) => { await c.consultar(`select set_config('tienda.quien', $1, true), set_config('role', $2, true)`, [duena, rol]); return c.consultar(sql); });
    for (const rol of ['tienda_web', 'tienda_publica', 'tienda_persona', 'tienda_servidor']) for (const que of ['tienda_antes_20261225150405.prendas', 'cuentas_antes_20261225150405.personas', 'interno_antes_20261225150405.migraciones']) {
      await expect(como(rol, `select 1 from ${que}`), `${rol} en ${que}`).rejects.toThrow('permission denied for schema');
    }
    expect(await apartado(suya.conexion)).toMatch(/^Está apartado, .*tienda_antes_20261225150405\. Tiene datos de clientas\. .*--borrar$/);
    expect(await apartado(suya.conexion, true)).toBe('Se borró lo que estaba apartado: cuentas_antes_20261225150405, interno_antes_20261225150405, tienda_antes_20261225150405.');
    expect(await apartado(suya.conexion, true)).toBe('No hay nada apartado.');
    expect(contenido(await sacar(b)).tablas).toEqual(contenido(buena).tablas);
    // Si algo falla en el medio, queda todo como estaba y no hay nada apartado.
    await expect(restaurar(suya.conexion, { ...buena, tablas: { ...buena.tablas, prendas: [] } }, { reemplazar: true })).rejects.toThrow();
    expect([contenido(await sacar(b)).tablas, await apartado(suya.conexion)]).toEqual([contenido(buena).tablas, 'No hay nada apartado.']);
  }, 60_000);

  it('no pisa una base que ya tiene datos, ni acepta una copia de otra versión o tocada', async () => {
    const [antes] = [contenido(await sacar(base))];
    await expect(restaurar(conexion, copia)).rejects.toThrow('Esa base ya tiene datos. Para poner la copia en su lugar, agregá --reemplazar');
    expect(contenido(await sacar(base))).toEqual(antes);
    const nueva = await baseNueva(); cerrar.push(nueva.cerrar);
    await expect(restaurar(nueva.conexion, { ...copia, version: copia.version.map((v, i) => (i === 3 ? { ...v, huella: 'otra' } : v)) })).rejects.toThrow('otra versión');
    await expect(restaurar(nueva.conexion, { ...copia, tablas: { ...copia.tablas, 'x; drop schema tienda': [] } })).rejects.toThrow('tablas que esta versión no tiene');
    await expect(restaurar(nueva.conexion, { ...copia, tablas: { ...copia.tablas, gastos: [{ 'id) select 1; --': 1 }] } })).rejects.toThrow('nombre que no es de la tienda');
    await expect(restaurar(nueva.conexion, { ...copia, tablas: { ...copia.tablas, prendas: [] } })).rejects.toThrow();
    // Falló en el medio: quedó vacía, y se puede probar de nuevo.
    expect(await nueva.conexion.consultar('select 1 from tienda.fichas union all select 1 from cuentas.personas')).toEqual([]);
    expect((await restaurar(nueva.conexion, copia)).entraron.prendas).toBe(copia.tablas.prendas!.length);
  }, 60_000);

  it('queda anotado cuándo se guardó, solo si se guardó de verdad', async () => {
    const origen = { sacar: () => sacar(base), hecha: () => base.llamar<void>('copia_hecha', {}, 'servidor') };
    const guardadas: [string, number][] = [];
    const ultima = async () => (await panel.ajustes()).ultimaCopia;
    expect(await ultima()).toBeNull();
    await expect(copiar({ origen, copias: { guardar: () => Promise.reject(new Error('no anda')) } }, Date.now())).rejects.toThrow('no anda');
    expect(await ultima()).toBeNull();
    const copias = { guardar: async (n: string, c: Copia, dias: number) => { expect(c.tablas.pedidos!.length).toBeGreaterThan(0); guardadas.push([n, dias]); } };
    await copiar({ origen, copias }, Date.now());
    expect(Date.now() - Date.parse((await ultima())!)).toBeLessThan(60_000);
    await copiar({ origen, copias }, Date.now() + 1000);
    // La primera del mes dura más de un año; las demás, cinco semanas. Aunque se hagan el mismo día, ninguna pisa a la otra.
    expect(guardadas.map(([, d]) => d)).toEqual([400, 35]);
    expect(guardadas[0]![0]).toMatch(/^copias\/froda-\d{4}-\d{2}-\d{2}-\d{6}\.json\.gz$/);
    expect(guardadas[1]![0]).not.toBe(guardadas[0]![0]);
  });
});
