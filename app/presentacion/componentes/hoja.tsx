import { Component, useEffect, useState, type MouseEvent, type ReactNode } from 'react';

const panel = (id: string) => document.getElementById(id) as HTMLDialogElement | null;
/** El foco va a la hoja y no a su primer botón: en el iPhone ese botón aparecería recuadrado, como si lo hubiera elegido con el teclado. */
export function abrirHoja(id: string): void {
  const hoja = panel(id);
  if (hoja && !hoja.open) hoja.showModal();
  hoja?.focus();
}
export const cerrarHoja = (id: string) => panel(id)?.close();

/**
 * Lo que pasa al cambiar de página. Antes se cierran las hojas: el motor de Safari se cae si la transición empieza con una abierta.
 * Después el foco va al contenido nuevo, para que un lector de pantalla diga dónde está y el teclado siga desde ahí.
 */
export class CambioDePagina extends Component<{ ruta: string }> {
  override getSnapshotBeforeUpdate(antes: { ruta: string }) {
    if (antes.ruta !== this.props.ruta) document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((d) => d.close());
    return null;
  }
  override componentDidUpdate(antes: { ruta: string }) {
    const contenido = antes.ruta !== this.props.ruta && document.getElementById('contenido');
    if (!contenido) return;
    contenido.setAttribute('aria-label', contenido.querySelector('h1')?.textContent ?? document.title);
    contenido.focus({ preventScroll: true });
  }
  override render() { return null; }
}

/** Para un botón. Los navegadores nuevos abren el panel solos, aunque el programa no haya terminado de bajar. Cuando ya bajó, lo abre él: por eso frena al navegador, que si no lo abriría dos veces. */
export const abre = (id: string, ademas?: () => void) => ({ type: 'button', command: 'show-modal', commandfor: id, 'aria-haspopup': 'dialog', onClick: (e: MouseEvent) => { e.preventDefault(); abrirHoja(id); ademas?.(); } }) as const;
export const cierra = (id: string) => ({ type: 'button', command: 'close', commandfor: id, onClick: (e: MouseEvent) => { e.preventDefault(); cerrarHoja(id); } }) as const;

/**
 * Un panel que entra desde su borde. Escape o tocar afuera lo cierran, y el foco vuelve al botón que lo abrió.
 * Mientras se va sigue diciendo lo mismo: lo que se guardó ya le puede haber cambiado los números. Si se abre de nuevo antes de que termine, recibe el foco y dice lo de ahora.
 */
export function Hoja({ id, borde, nombre, clase = '', children }: { id: string; borde: 'izquierda' | 'inferior'; nombre: string; clase?: string; children: ReactNode }) {
  const [alIrse, setAlIrse] = useState<{ nombre: string; children: ReactNode } | null>(null);
  useEffect(() => { const t = alIrse && setTimeout(() => setAlIrse(null), 400); return () => { if (t) clearTimeout(t); }; }, [alIrse]);
  const dice = alIrse ?? { nombre, children };
  return (
    <dialog id={id} className={`hoja ${borde} ${clase}`} aria-label={dice.nombre} tabIndex={-1} onClose={() => setAlIrse({ nombre, children })} onFocus={() => setAlIrse(null)}
      onClick={(e) => { if (e.target === e.currentTarget || (e.target as Element).closest('a[href]')) e.currentTarget.close(); }}>
      {dice.children}
    </dialog>
  );
}
