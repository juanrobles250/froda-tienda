import type { Visita } from '../../visita.server.ts';

export type Respuesta = { tipo: 'errores'; errores: Record<string, string> } | { tipo: 'aviso'; aviso: string } | { tipo: 'listo'; mail: string };

const mailDe = ({ servicios: s }: Visita, mail: string) => s.huella(mail.trim().toLowerCase());

/** Topes para entrar, cada 15 minutos, para que nadie pruebe contraseñas de a miles. El mail se guarda como huella.
 *  El más corto es para el mail y la conexión juntos. El de todo el mail puede llenarlo otra persona: por eso el aviso ofrece el enlace, que no pasa por acá.
 *  El de la conexión va primero: una que ya se pasó no le gasta intentos a nadie ni deja más renglones anotados. */
export async function frenarIngreso(v: Visita, mail: string): Promise<string | null> {
  const suyo = `entrar:mail:${mailDe(v, mail)}`;
  const salida = v.servicios.conMails ? ' o tocá «No me acuerdo la contraseña»: te mandamos un enlace para entrar.' : ' y probá de nuevo.';
  for (const [clave, maximo] of [[`entrar:con:${v.conexion}`, 30], [`${suyo}:${v.conexion}`, 8], [suyo, 60]] as const) {
    if (!(await v.servicios.tienda.permitido(clave, maximo, 900))) return `Hubo muchos intentos seguidos. Esperá unos minutos${salida}`;
  }
  return null;
}

/** Topes para pedir un enlace, al crear la cuenta o al elegir otra contraseña. `aviso`: esta conexión pidió demasiados.
 *  `mandar` en falso: a ese mail ya le llegaron cinco en la hora. Se contesta igual y no se manda otro, y los que tiene le sirven:
 *  duran una hora o más. Así nadie le llena la casilla a otra ni la deja sin forma de entrar. */
export async function frenarEnlace(v: Visita, mail: string): Promise<{ aviso: string } | { mandar: boolean }> {
  if (!(await v.servicios.tienda.permitido(`enlace:con:${v.conexion}`, 20, 3600))) return { aviso: 'Pediste muchos enlaces seguidos. Esperá un rato y probá de nuevo.' };
  return { mandar: await v.servicios.tienda.permitido(`enlace:mail:${mailDe(v, mail)}`, 5, 3600) };
}
/** Crear una cuenta o pedir otra contraseña necesita quien mande los mails. */
export function exigirMails(v: Visita): void { if (!v.servicios.conMails) throw new Response('No está', { status: 404 }); }
export const campo = (f: FormData, k: string, n = 200): string => String(f.get(k) ?? '').slice(0, n);
