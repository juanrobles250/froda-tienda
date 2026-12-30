// Lo que se hace con la base publicada desde la computadora de quien cuida el sistema, con la cuenta de la dueña. Lo corre base.mjs (ver LEEME.md).
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Copia } from '../app/dominio/copia.ts';
import { crearBase, faltaAplicar, migrar, type Conexion, type Paso } from '../app/infraestructura/base.server.ts';
import { huellaDe, nuevoCodigo, rutaDeClave } from '../app/infraestructura/identidad.server.ts';
import { panelDe } from '../app/infraestructura/panel-sql.server.ts';
import { leerDelPanel } from '../pase/del-panel.ts';
import { contarPase, de, sumarFotosDeAntes, type FotosDeAntes } from '../pase/contar.ts';
import { ponerDatosDeFroda } from './froda.ts';
import { APARTADO, enUso, restaurar } from './restaurar.ts';

/** Lo que guarda la base para reconocer una contraseña. Se manda ya cifrada: así no queda escrita en el registro de la base. */
function paraReconocer(clave: string): string {
  const sal = randomBytes(16), vueltas = 4096, salada = pbkdf2Sync(clave, sal, vueltas, 32, 'sha256');
  const firmar = (que: string) => createHmac('sha256', salada).update(que).digest();
  return `SCRAM-SHA-256$${vueltas}:${sal.toString('base64')}$${createHash('sha256').update(firmar('Client Key')).digest('base64')}:${firmar('Server Key').toString('base64')}`;
}

/** Le da una contraseña nueva al usuario con el que se conecta el sitio, y devuelve su dirección. La anterior deja de servir. */
export async function claveDelSitio(conexion: Conexion, deLaDuena: string): Promise<string> {
  const clave = randomBytes(24).toString('hex');
  await conexion.consultar(`alter role tienda_web with login password '${paraReconocer(clave)}'`);
  const u = new URL(deLaDuena), proyecto = /\..+$/.exec(decodeURIComponent(u.username))?.[0] ?? '';
  u.username = `tienda_web${proyecto}`; u.password = clave; u.search = '';
  // El sitio abre y cierra conexiones todo el tiempo: en Supabase, para eso está el puerto 6543.
  if (u.hostname.endsWith('.pooler.supabase.com')) u.port = '6543';
  return u.toString();
}

/** Una copia en esta computadora. Tiene datos de las clientas: la carpeta no va a la red. */
export async function guardarCopia(conexion: Conexion, carpeta: string): Promise<string> {
  const copia = await crearBase(conexion).llamar<Copia>('copia', {}, 'servidor');
  mkdirSync(carpeta, { recursive: true });
  const archivo = join(carpeta, `froda-${copia.hecha.replace(/[^\d]/g, '').slice(0, 14)}.json.gz`);
  writeFileSync(archivo, gzipSync(JSON.stringify(copia), { level: 9 }));
  return archivo;
}

/** Aplica los cambios que la base todavía no tiene. Si ya se está usando, antes guarda una copia. */
export async function preparar(conexion: Conexion, carpeta: string): Promise<string> {
  const usada = await enUso(conexion);
  const faltan = usada ? faltaAplicar(await conexion.consultar<Paso>('select nombre, huella from interno.migraciones')) : null;
  if (faltan && !faltan.length) return 'La base ya está al día.';
  const archivo = usada && (await guardarCopia(conexion, carpeta));
  const hechas = await migrar(conexion);
  return [archivo && `Antes de cambiarla se guardó una copia en ${archivo}.`, hechas.length ? `Se aplicaron: ${hechas.join(', ')}.` : 'La base ya está al día.'].filter(Boolean).join('\n');
}

/** El stock del panel anterior, con los datos confirmados de FRODA. Entra todo o no entra nada, y la tienda queda cerrada al público. */
export async function cargar(conexion: Conexion, archivo: string, fotos: FotosDeAntes | null = null): Promise<string> {
  const datos = leerDelPanel(readFileSync(archivo, 'utf8'));
  return conexion.transaccion(async (c) => {
    const renglones = await contarPase(c, datos, fotos);
    await ponerDatosDeFroda(c);
    return renglones;
  });
}

/** Las fotos que tenía el panel anterior, si aparecen después de cargar el stock. */
export const sumarFotos = (conexion: Conexion, archivo: string, fotos: FotosDeAntes): Promise<string> => sumarFotosDeAntes(conexion, leerDelPanel(readFileSync(archivo, 'utf8')), fotos);

/** El enlace con el que alguien que administra elige su contraseña. Es para la primera persona, o para la última si nadie más puede entrar: las demás se suman desde Equipo. */
export async function acceso(conexion: Conexion, { mail, nombre }: { mail: string; nombre: string }): Promise<string> {
  const suMail = mail.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(suMail)) throw new Error('Ese mail no es válido.');
  if (!nombre.trim()) throw new Error('Falta el nombre.');
  return conexion.transaccion(async (c) => {
    await c.consultar('insert into cuentas.personas (mail, invitada) values ($1, true) on conflict (mail) do update set invitada = true', [suMail]);
    const [{ id }] = await c.consultar<{ id: string }>(`insert into tienda.equipo (id, nombre, rol) select id, $2, 'administradora' from cuentas.personas where mail = $1
      on conflict (id) do update set nombre = excluded.nombre, rol = excluded.rol returning id`, [suMail, nombre.trim()]) as [{ id: string }];
    const codigo = nuevoCodigo();
    await panelDe(crearBase(c), id).darAcceso(id, huellaDe(codigo));
    return `/cuenta/${rutaDeClave(codigo)}?volver=/panel`;
  });
}

/** Lo que falló en el último mes, empezando por lo más nuevo. */
export async function fallas(conexion: Conexion): Promise<string> {
  const l = await conexion.consultar<{ cuando: string; donde: string; que: string; veces: number }>(`select to_char(ultima at time zone 'America/Argentina/Tucuman', 'DD/MM HH24:MI') as cuando, donde, que, veces from tienda.fallas order by ultima desc limit 100`);
  return l.length ? l.map((f) => `${f.cuando}  ${f.donde}${f.veces > 1 ? `  (${f.veces} veces ese día)` : ''}\n    ${f.que}`).join('\n') : 'No falló nada en el último mes.';
}

/** Vuelve la tienda a como estaba en una copia de seguridad. Con `reemplazar`, también si la base ya se usa. */
export async function recuperar(conexion: Conexion, archivo: string, reemplazar = false): Promise<string> {
  const copia = JSON.parse(gunzipSync(readFileSync(archivo)).toString()) as Copia;
  const { entraron: { prendas = 0, pedidos = 0, fichas = 0 }, apartado: sello, volvieron } = await restaurar(conexion, copia, { reemplazar });
  return [
    `Quedó como estaba el ${copia.hecha.slice(0, 16).replace('T', ' a las ')} (hora universal): ${de(prendas, 'prenda', 'prendas')}, ${de(pedidos, 'venta', 'ventas')} y ${de(fichas, 'clienta', 'clientas')}.`,
    sello ? 'Las contraseñas siguen siendo las mismas. Hay que entrar de nuevo.' : 'Las contraseñas no están en la copia: cada persona del equipo elige otra con un enlace.',
    sello && 'Lo que había quedó apartado, sin borrar. Cuando esté todo bien: npm run publicar:base -- apartado --borrar',
    volvieron.length > 0 && `Después de esa copia se habían borrado los datos de ${volvieron.join(', ')}, y con ella volvieron. Hay que borrarlos otra vez.`,
  ].filter(Boolean).join('\n');
}

/** Lo que quedó al lado después de recuperar una copia. */
export async function apartado(conexion: Conexion, borrar = false): Promise<string> {
  const partes = (await conexion.consultar<{ nombre: string }>(APARTADO)).map((x) => x.nombre);
  if (!partes.length) return 'No hay nada apartado.';
  if (!borrar) return `Está apartado, de antes de recuperar una copia: ${partes.join(', ')}. Tiene datos de clientas. Para borrarlo: npm run publicar:base -- apartado --borrar`;
  await conexion.transaccion(async (c) => { for (const p of partes) await c.consultar(`drop schema ${p} cascade`); });
  return `Se borró lo que estaba apartado: ${partes.join(', ')}.`;
}
