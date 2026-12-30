// Vuelve la tienda a como estaba en una copia de seguridad (RNF14). Si la base ya se usa, lo que hay no se borra: queda apartado al lado.
import { migrar, type Conexion } from '../app/infraestructura/base.server.ts';
import type { Copia } from '../app/dominio/copia.ts';

const PARTES = ['tienda', 'cuentas', 'interno'] as const;
/** Lo que quedó al lado después de recuperar una copia. Tiene datos de clientas: cuando está todo bien, se borra. */
export const APARTADO = `select nspname as nombre from pg_catalog.pg_namespace where nspname ~ '^(${PARTES.join('|')})_antes_[0-9]{14}$' order by 1`;

const nombre = (n: string) => { if (!/^[a-z_][a-z0-9_]*$/.test(n)) throw new Error(`La copia trae un nombre que no es de la tienda: ${n}`); return n; };

/** Primero las tablas de las que dependen otras. */
async function enOrden(c: Conexion): Promise<string[]> {
  const tablas = (await c.consultar<{ t: string }>(`select relname as t from pg_catalog.pg_class where relnamespace = 'tienda'::regnamespace and relkind = 'r' order by relname`)).map((x) => x.t);
  const dependen = await c.consultar<{ de: string; a: string }>(`select h.relname as de, m.relname as a from pg_catalog.pg_constraint r join pg_catalog.pg_class h on h.oid = r.conrelid join pg_catalog.pg_class m on m.oid = r.confrelid
    where r.contype = 'f' and r.connamespace = 'tienda'::regnamespace and m.relnamespace = 'tienda'::regnamespace and h.oid <> m.oid`);
  const lista: string[] = [];
  while (lista.length < tablas.length) {
    const listas = tablas.filter((t) => !lista.includes(t) && dependen.every((d) => d.de !== t || lista.includes(d.a)));
    if (!listas.length) throw new Error('Hay tablas que dependen una de la otra: no se puede armar en orden.');
    lista.push(...listas);
  }
  return lista;
}

/** Cada renglón entra con las columnas que trae, menos las que la base calcula sola. */
async function poner(c: Conexion, tabla: string, filas: object[]): Promise<void> {
  if (!filas.length) return;
  const calculadas = new Set((await c.consultar<{ k: string }>(`select attname as k from pg_catalog.pg_attribute where attrelid = $1::regclass and attgenerated <> ''`, [tabla])).map((x) => x.k));
  const columnas = Object.keys(filas[0]!).filter((k) => !calculadas.has(k)).map(nombre).join(', ');
  await c.consultar(`insert into ${tabla} (${columnas}) overriding system value select ${columnas} from jsonb_populate_recordset(null::${tabla}, $1::text::jsonb)`, [JSON.stringify(filas)]);
}

/** Si alguien ya trabajó ahí. Todo lo que se hace queda en el registro, y para entrar hace falta una cuenta. */
export async function enUso(c: Conexion): Promise<boolean> {
  const [hay] = await c.consultar<{ si: boolean }>(`select to_regclass('tienda.registro') is not null as si`);
  return hay!.si && (await c.consultar<{ si: boolean }>('select exists (select 1 from tienda.registro) or exists (select 1 from cuentas.personas) as si'))[0]!.si;
}

export interface Vuelta {
  /** Cuántos renglones entraron en cada tabla. */
  entraron: Record<string, number>;
  /** Con qué nombre quedó lo que había, si había algo. */
  apartado: string | null;
  /** Quiénes habían pedido que se borren sus datos después de esa copia. Con ella volvieron, y hay que borrarlos de nuevo. */
  volvieron: string[];
}

/** Entra todo o no entra nada, y mientras tanto el sitio sigue con lo que había. La base se arma siempre de cero: primero como era cuando se hizo la copia, y al final lo que cambió después.
 *  Las contraseñas no están en la copia. Si la base es la misma, siguen siendo las que eran; en otra, cada persona elige una con un enlace. */
export async function restaurar(conexion: Conexion, copia: Copia, { reemplazar = false, ahora = Date.now() } = {}): Promise<Vuelta> {
  return conexion.transaccion(async (c) => {
    const usada = await enUso(c);
    if (usada && !reemplazar) throw new Error('Esa base ya tiene datos. Para poner la copia en su lugar, agregá --reemplazar: lo que hay no se borra, queda apartado.');
    const sello = `antes_${new Date(ahora).toISOString().replace(/\D/g, '').slice(0, 14)}`;
    for (const { p } of await c.consultar<{ p: string }>('select nspname as p from pg_catalog.pg_namespace where nspname = any ($1)', [PARTES])) {
      if (!usada) { await c.consultar(`drop schema ${nombre(p)} cascade`); continue; }
      await c.consultar(`alter schema ${nombre(p)} rename to ${p}_${sello}`);
      if (p !== 'interno') await c.consultar(`revoke all on schema ${p}_${sello} from public, tienda_publica, tienda_persona, tienda_servidor, tienda_web`);
    }
    await migrar(c, copia.version);
    const tablas = await enOrden(c);
    const sobran = Object.keys(copia.tablas).filter((t) => !tablas.includes(t));
    if (sobran.length) throw new Error(`La copia trae tablas que esta versión no tiene: ${sobran.join(', ')}`);
    // Lo que las tablas hacen solas al cargar, como dar un código nuevo o anotar quién fue, ya está en la copia.
    for (const t of tablas) await c.consultar(`alter table tienda.${nombre(t)} disable trigger user`);
    await c.consultar(`truncate ${tablas.map((t) => `tienda.${nombre(t)}`).join(', ')}`);
    await poner(c, 'cuentas.personas', copia.personas);
    const cuantos: Record<string, number> = {};
    for (const t of tablas) {
      const filas = copia.tablas[t] ?? [];
      await poner(c, `tienda.${t}`, filas);
      cuantos[t] = (await c.consultar<{ n: number }>(`select count(*)::integer as n from tienda.${t}`))[0]!.n;
      if (cuantos[t] !== filas.length) throw new Error(`En ${t} entraron ${cuantos[t]} de ${filas.length}.`);
    }
    for (const [n, ultimo] of Object.entries(copia.numeros)) await c.consultar('select setval($1::regclass, $2)', [`tienda.${nombre(n)}`, ultimo]);
    for (const t of tablas) await c.consultar(`alter table tienda.${t} enable trigger user`);
    await migrar(c);
    if (!usada) return { entraron: cuantos, apartado: null, volvieron: [] };
    await c.consultar(`update cuentas.personas n set clave = v.clave from cuentas_${sello}.personas v where v.id = n.id and v.mail = n.mail`);
    const volvieron = await c.consultar<{ quien: string }>(`select nombre as quien from tienda.fichas f where not exists (select 1 from tienda_${sello}.fichas v where v.id = f.id)
      union select mail from cuentas.personas u where not exists (select 1 from cuentas_${sello}.personas v where v.id = u.id) order by 1`);
    return { entraron: cuantos, apartado: sello, volvieron: volvieron.map((x) => x.quien) };
  });
}
