/** Los códigos que van en las direcciones, los mails, y lo que alguien escribió y la base repite al rechazarlo. */
const sinDatos = (t: string) => t.replace(/\/(pedido|cita|cuenta\/\w+)\/[^/\s?#"')]+/gi, '/$1/…').replace(/[\w.+%-]+(?:@|%40)[\w-]+(?:\.[\w-]+)+/gi, '…')
  .replace(/(invalid input (?:syntax|value) for [^:]+: )".*"/gi, '$1"…"');

type Guardar = (donde: string, que: string) => void;
let guardar: Guardar | null = null;
/** En la tienda publicada, además queda en la base: lo que se escribe en la consola se borra a la hora. */
export const guardarFallasEn = (donde: Guardar | null) => { guardar = donde; };

/** Anota una falla sin datos de nadie: ni el código que va en la dirección, ni un mail que traiga el error, ni lo que se le mandó a la base, que la librería cuelga del error. */
export function anotar(donde: string, e: unknown): void {
  const [d, que] = [sinDatos(donde), e instanceof Error ? sinDatos(e.stack ?? e.message) : 'falla sin detalle'];
  console.error(d, que);
  // De la base se lee con los ojos: alcanza con qué dijo y las dos primeras líneas de dónde.
  guardar?.(d, que.split('\n').slice(0, 3).map((l) => l.trim().replace(/^(at .*?)(?:file:\/\/)?[^\s()]*[\\/]/, '$1')).join(' · ').slice(0, 400));
}
