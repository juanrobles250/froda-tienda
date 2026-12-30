// La conexión con la base publicada (E9): qué pasa cuando se corta, cuando el sitio estuvo dormido y cuando alguien toca un archivo ya aplicado.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { crearBase, migrar, type Conexion } from '../../app/infraestructura/base.server.ts';
import { abrirPostgres } from '../../app/infraestructura/postgres.server.ts';
import { abrirPglite } from '../../app/infraestructura/pglite.server.ts';
import { compra, motivo, mundo, type Mundo } from './preparar.ts';
import { crearEn, levantar, type Abierta } from './postgres.ts';

let servidor: Awaited<ReturnType<typeof levantar>>, abierta: Abierta, m: Mundo;
beforeAll(async () => { servidor = await levantar(); abierta = await crearEn(servidor, 2); m = await mundo(abierta); }, 60_000);
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => { await m?.cerrar(); await servidor?.apagar(); });

const deQuien = (c: Conexion) => c.consultar<{ pid: number }>('select pg_backend_pid() as pid').then((f) => f[0]!.pid);
const cortar = async (pid: number) => { expect(await abierta.web.consultar(`select pg_terminate_backend($1) as si`, [pid])).toEqual([{ si: true }]); };

describe('RNF11 · la conexión con la base', () => {
  it('los números y las fechas llegan igual que de la base de esta computadora', async () => {
    const sql = `select 9007199254740991::bigint as n, '2026-12-25T10:00:00.123456Z'::timestamptz as t, 7::integer as i, true as b, '{"a": [1, null]}'::jsonb as j, null::bigint as nada`;
    const local = await abrirPglite();
    const [una, otra] = [await abierta.web.consultar<Record<string, unknown>>(`select set_config('TimeZone', 'UTC', true)`).then(() => abierta.web.consultar(sql)), await local.conexion.consultar(sql)];
    await local.db.close();
    expect((una as { n: number; i: number }[])[0]).toMatchObject({ n: 9007199254740991, i: 7, b: true, j: { a: [1, null] }, nada: null });
    const { t: t1, ...x } = una[0] as { t: string }, { t: t2, ...y } = otra[0] as { t: string };
    expect(x).toEqual(y); expect([typeof t1, new Date(t1).getTime()]).toEqual([typeof t2, new Date(t2).getTime()]);
  });

  it('si la base cierra una conexión que estaba quieta, la visita siguiente ni se entera', async () => {
    const c = abrirPostgres({ host: servidor.host, port: servidor.port, user: 'tienda_web', password: 'solo-para-pruebas', database: await nombre(), max: 1 });
    try {
      for (let i = 0; i < 3; i++) { const pid = await deQuien(c.conexion); await cortar(pid); expect(await deQuien(c.conexion)).not.toBe(pid); }
    } finally { await c.cerrar(); }
  });

  it('una conexión que estuvo quieta mientras el sitio dormía no se vuelve a usar', async () => {
    const c = abrirPostgres({ host: servidor.host, port: servidor.port, user: 'tienda_web', password: 'solo-para-pruebas', database: await nombre(), max: 2 });
    try {
      const pid = await deQuien(c.conexion);
      expect(await deQuien(c.conexion)).toBe(pid);
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 25_000 });
      expect(await deQuien(c.conexion)).not.toBe(pid);
    } finally { await c.cerrar(); }
  });

  it('si se corta en el medio, no se guarda nada a medias y no se repite sola: lo decide quien lo pidió', async () => {
    const c = abrirPostgres({ host: servidor.host, port: servidor.port, user: 'tienda_web', password: 'solo-para-pruebas', database: await nombre(), max: 1 });
    try {
      const { talles } = await m.prenda();
      const pedido = compra(talles);
      let veces = 0;
      const cortada: Conexion = { ...c.conexion, transaccion: (tarea) => c.conexion.transaccion(async (t) => { veces += 1; const r = await tarea(t); if (veces === 1) { const pid = await deQuien(t); await cortar(pid); } return r; }) };
      const base = crearBase(cortada);
      expect(await motivo(base.llamar('crear_pedido', pedido, 'servidor'))).toMatch(/terminat|connection error|ECONNRESET/i);
      expect(veces).toBe(1);
      expect(await m.conexion.consultar('select 1 from tienda.pedidos where mail = $1', [pedido.mail])).toEqual([]);
      // El reintento de la clienta lleva el mismo número de intento: entra una sola vez.
      expect(await base.llamar('crear_pedido', pedido, 'servidor')).toMatchObject({ repetido: false });
      expect(await base.llamar('crear_pedido', pedido, 'servidor')).toMatchObject({ repetido: true });
    } finally { await c.cerrar(); }
  });

  it('si la base no contesta, avisa en lugar de quedarse esperando', async () => {
    const c = abrirPostgres({ host: '127.0.0.1', port: 9, user: 'x', database: 'x', connectionTimeoutMillis: 500 });
    await expect(c.conexion.consultar('select 1')).rejects.toThrow();
    await c.cerrar();
  });

  it('el usuario del sitio tiene un tope de tiempo: una operación colgada no frena a las demás', async () => {
    const [t] = await abierta.web.consultar<{ s: string; l: string; i: string }>(`select current_setting('statement_timeout') as s, current_setting('lock_timeout') as l, current_setting('idle_in_transaction_session_timeout') as i`);
    expect(t).toEqual({ s: '20s', l: '10s', i: '20s' });
  });
});

describe('E9 · los cambios de la base', () => {
  it('cada archivo se aplica una sola vez, y uno que ya se aplicó no se puede cambiar', async () => {
    expect(await migrar(m.conexion)).toEqual([]);
    const [antes] = await m.conexion.consultar<{ huella: string }>(`select huella from interno.migraciones where nombre = '0003_panel.sql'`);
    await m.conexion.consultar(`update interno.migraciones set huella = 'otra' where nombre = '0003_panel.sql'`);
    await expect(migrar(m.conexion)).rejects.toThrow('0003_panel.sql');
    await m.conexion.consultar(`update interno.migraciones set huella = $1 where nombre = '0003_panel.sql'`, [antes!.huella]);
    expect(await migrar(m.conexion)).toEqual([]);
  });

  it('si uno falla no queda por la mitad, y dos programas a la vez no lo aplican dos veces', async () => {
    await m.conexion.consultar(`delete from interno.migraciones where nombre = '0009_permisos.sql'`);
    const r = await Promise.allSettled([migrar(m.conexion), migrar(m.conexion)]);
    expect(r.filter((x) => x.status === 'fulfilled').map((x) => x.value)).toContainEqual(['0009_permisos.sql']);
    expect((await m.conexion.consultar(`select 1 from interno.migraciones where nombre = '0009_permisos.sql'`)).length).toBe(1);
  });
});

const nombre = async () => (await m.conexion.consultar<{ n: string }>('select current_database() as n'))[0]!.n;
