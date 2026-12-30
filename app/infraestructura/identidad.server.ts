// Cuentas con mail y contraseña. Son propias: viven en la misma base que lo demás y se mudan con ella.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { cartaCrear, cartaRecuperar, cartaYaExiste } from '../aplicacion/cartas.ts';
import type { Correo, Identidad } from '../aplicacion/puertos.ts';
import type { Conexion } from './base.server.ts';

export const huellaDe = (t: string) => createHash('sha256').update(t).digest('hex');
export const nuevoCodigo = () => randomBytes(32).toString('base64url');
export const rutaDeClave = (codigo: string) => `clave/${codigo}`;
const derivar = (clave: string, sal: Buffer) => new Promise<Buffer>((ok, mal) =>
  scrypt(clave.normalize('NFKC'), sal, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? mal(e) : ok(k))));

export async function cifrar(clave: string): Promise<string> {
  const sal = randomBytes(16);
  return `${sal.toString('base64')}.${(await derivar(clave, sal)).toString('base64')}`;
}
async function coincide(clave: string, guardada: string): Promise<boolean> {
  const [sal, hash] = guardada.split('.').map((x) => Buffer.from(x, 'base64')) as [Buffer, Buffer];
  return timingSafeEqual(await derivar(clave, sal), hash);
}

interface Fila { id: string; mail: string; clave: string; confirmada: boolean; invitada: boolean }
/** La sumó el equipo y nadie confirmó que esa dirección sea suya: si se anotó mal, es la casilla de otra persona, y con un enlace entraría al panel. */
const soloEnMano = (u: Fila) => u.invitada && !u.confirmada;

/** Sin `correo` no hay a dónde mandar un enlace: las pantallas que lo piden no se ofrecen, y el del equipo se pasa en mano (`darAcceso`, en el panel). */
export function identidadDe(c: Conexion, correo: Correo | null): Identidad {
  // Con un mail que no existe se hace la misma cuenta, para que el tiempo de respuesta no lo delate. No sale de ninguna contraseña: ninguna coincide.
  const falsa = `${randomBytes(16).toString('base64')}.${randomBytes(32).toString('base64')}`;
  const casilla = () => { if (!correo) throw new Error('No hay un servicio de mails conectado'); return correo; };
  const buscar = async (mail: string) => (await c.consultar<Fila>('select id, mail, clave, confirmada_en is not null as confirmada, invitada from cuentas.personas where mail = $1', [mail.trim().toLowerCase()]))[0];
  const abrirSesion = async (t: Conexion, id: string) => {
    const s = nuevoCodigo();
    await t.consultar(`insert into cuentas.sesiones (huella, persona_id, vence_en) values ($1, $2, now() + interval '30 days')`, [huellaDe(s), id]);
    return s;
  };
  // Los que ya se mandaron siguen sirviendo hasta que vencen o se usa uno. Si cada pedido anulara el anterior,
  // cualquiera que sepa un mail podría dejar sin efecto el enlace que su dueña está por abrir.
  const crearEnlace = async (id: string, horas: number) => {
    const codigo = nuevoCodigo();
    await c.consultar(`insert into cuentas.enlaces (huella, persona_id, por_mail, vence_en) values ($1, $2, true, now() + make_interval(hours => $3))`, [huellaDe(codigo), id, horas]);
    return rutaDeClave(codigo);
  };
  const deQuien = async (codigo: string) => {
    const [u] = await c.consultar<{ mail: string }>('select u.mail from cuentas.enlaces l join cuentas.personas u on u.id = l.persona_id where l.huella = $1 and l.vence_en > now()', [huellaDe(codigo)]);
    return u?.mail ?? null;
  };

  return {
    async registrar(mail, enlace) {
      const [para, porMail] = [mail.trim().toLowerCase(), casilla()];
      await c.consultar('insert into cuentas.personas (mail) values ($1) on conflict (mail) do nothing', [para]);
      const u = (await buscar(para))!;
      if (soloEnMano(u)) return;
      await porMail.enviar(u.confirmada ? cartaYaExiste(para, enlace(await crearEnlace(u.id, 1))) : cartaCrear(para, enlace(await crearEnlace(u.id, 24))));
    },
    async pedirRecupero(mail, enlace) {
      const [u, porMail] = [await buscar(mail), casilla()];
      if (u && !soloEnMano(u)) await porMail.enviar(cartaRecuperar(u.mail, enlace(await crearEnlace(u.id, 1))));
    },
    deQuien,
    async elegirClave(codigo, clave) {
      // Cifrar una contraseña cuesta mucho, a propósito. Con un enlace que no sirve no se empieza: si no, cualquiera podría tener ocupada la tienda.
      if (!(await deQuien(codigo))) return null;
      const cifrada = await cifrar(clave);
      // Todo o nada: si se corta en el medio, el enlace sigue sirviendo.
      return c.transaccion(async (t) => {
        const [e] = await t.consultar<{ id: string; por_mail: boolean }>('delete from cuentas.enlaces where huella = $1 and vence_en > now() returning persona_id as id, por_mail', [huellaDe(codigo)]);
        if (!e) return null;
        await t.consultar('delete from cuentas.enlaces where persona_id = $1', [e.id]);
        await t.consultar('update cuentas.personas set clave = $2, confirmada_en = case when $3 then coalesce(confirmada_en, now()) else confirmada_en end where id = $1', [e.id, cifrada, e.por_mail]);
        // Quien tuviera la cuenta abierta con la contraseña vieja queda afuera.
        await t.consultar('delete from cuentas.sesiones where persona_id = $1', [e.id]);
        return abrirSesion(t, e.id);
      });
    },
    async ingresar(mail, clave) {
      const u = await buscar(mail);
      const bien = await coincide(clave, u?.clave || falsa);
      return u && bien ? abrirSesion(c, u.id) : null;
    },
    async quien(sesion) {
      const [u] = await c.consultar<{ id: string; mail: string }>(`select u.id, u.mail from cuentas.sesiones s join cuentas.personas u on u.id = s.persona_id
        where s.huella = $1 and s.vence_en > now()`, [huellaDe(sesion)]);
      return u ?? null;
    },
    async salir(sesion) { await c.consultar('delete from cuentas.sesiones where huella = $1', [huellaDe(sesion)]); },
    async borrar(id) { await c.consultar('delete from cuentas.personas where id = $1', [id]); },
  };
}
