import { useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode, type RefObject, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

interface Comun { nombre: string; rotulo: string; error?: string | undefined; ayuda?: ReactNode; opcional?: boolean }
type Props = Comun & (
  | ({ como?: 'input' } & Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'name'>)
  | ({ como: 'select'; children: ReactNode } & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'name'>)
  | ({ como: 'textarea' } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id' | 'name'>));

/** Etiqueta a la vista, ayuda y error pegados al campo. */
export function Campo({ nombre, rotulo, error, ayuda, opcional, ...resto }: Props) {
  const id = useId();
  const describe = [ayuda && `${id}-a`, error && `${id}-e`].filter(Boolean).join(' ') || undefined;
  const comun = { id, name: nombre, className: 'entrada', 'aria-invalid': error ? true : undefined, 'aria-describedby': describe, 'aria-required': opcional ? undefined : true };
  const { como = 'input', ...propios } = resto;
  const campo = como === 'select' ? <select {...comun} {...(propios as SelectHTMLAttributes<HTMLSelectElement>)} />
    : como === 'textarea' ? <textarea {...comun} {...(propios as TextareaHTMLAttributes<HTMLTextAreaElement>)} />
    : <input {...comun} {...(propios as InputHTMLAttributes<HTMLInputElement>)} />;
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}{opcional && <span className="opcional"> (opcional)</span>}</label>
      {campo}
      {ayuda && <p id={`${id}-a`} className="ayuda">{ayuda}</p>}
      {error && <p id={`${id}-e`} className="error">{error}</p>}
    </div>
  );
}

/** Lista de opciones donde se elige una. El renglón entero se toca. */
export function Elegir({ titulo, error, children, oculto }: { titulo: string; error?: string | undefined; children: ReactNode; oculto?: boolean }) {
  const id = useId();
  return (
    <fieldset aria-describedby={error ? id : undefined} data-falla={error ? '' : undefined}>
      <legend className={oculto ? 'oculto' : 'rotulo'}>{titulo}</legend>
      <div className="opciones">{children}</div>
      {error && <p id={id} className="error">{error}</p>}
    </fieldset>
  );
}
export function Opcion({ nombre, valor, titulo, precio, children, ...resto }: { nombre: string; valor: string; titulo: string; precio?: string | undefined; children?: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'value' | 'children'>) {
  return (
    <label className="opcion">
      <input type="radio" name={nombre} value={valor} {...resto} />
      <span className="fuerte">{titulo}</span>{precio && <span className="precio">{precio}</span>}
      {children && <span className="detalle">{children}</span>}
    </label>
  );
}

/** Opciones cortas, una al lado de la otra. Se elige una. Sin `alElegir`, la elección viaja con el formulario. */
export function Fichas<T extends string>({ titulo, nombre, opciones, valor, alElegir, error }: { titulo: string; nombre: string; opciones: { valor: T; nombre: string }[]; valor?: T | undefined; alElegir?: (v: T) => void; error?: string | undefined }) {
  const id = useId();
  return (
    <fieldset aria-describedby={error ? id : undefined} data-falla={error ? '' : undefined}>
      <legend className="rotulo">{titulo}</legend>
      <div className="fichas">
        {opciones.map((o) => (
          <label key={o.valor} className="ficha-op">
            <input type="radio" name={nombre} value={o.valor} {...(alElegir ? { checked: valor === o.valor, onChange: () => alElegir(o.valor) } : { defaultChecked: valor === o.valor })} /><span>{o.nombre}</span>
          </label>
        ))}
      </div>
      {error && <p id={id} className="error">{error}</p>}
    </fieldset>
  );
}
export function Tilde({ nombre, titulo, puesto, error, children, ...resto }: { nombre: string; titulo: string; puesto?: boolean; error?: string | undefined; children?: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'children'>) {
  return (
    <div>
      <label className="opcion"><input type="checkbox" name={nombre} value="si" {...(puesto === undefined ? {} : { defaultChecked: puesto })} aria-invalid={error ? true : undefined} {...resto} /><span className="fuerte">{titulo}</span>{children && <span className="detalle">{children}</span>}</label>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Qué pasó al guardar: lo que falló, lo que hay que revisar o, si no hay nada de eso, lo que diga la página.
    Si quedó vieja ofrece leerla de nuevo. No se recarga sola, porque se pierde lo escrito. */
export function AlGuardar({ r, errores, children }: { r: { tipo: string; aviso?: string; recargar?: boolean } | undefined; errores: Record<string, string>; children?: ReactNode }) {
  const aviso = r?.tipo === 'aviso' ? r.aviso : undefined;
  return (
    <>
      <p role="status" className={aviso ? 'error' : 'suave'}>{aviso ?? (Object.keys(errores).length ? 'Falta revisar lo marcado.' : children)}</p>
      {r?.recargar && <p className="como-quedo"><a className="texto-boton" href="?">Ver cómo quedó</a></p>}
    </>
  );
}

/** La respuesta a un botón que puede estar lejos: el botón va fijo abajo y el aviso arriba de todo, o entra justo en una hoja. Recibe el foco, así la pantalla
    va hasta él; si no, quien tocó no ve que pasó algo. `por` es la respuesta: con otra nueva vuelve a ir, aunque diga lo mismo. */
export function AvisoALaVista({ por, clase = 'aviso', children }: { por: unknown; clase?: string; children: ReactNode }) {
  const aca = useRef<HTMLDivElement>(null);
  // Un instante después: si se tocó en una hoja, al cerrarse le devuelve el foco al botón que la abrió.
  useEffect(() => { const id = requestAnimationFrame(() => aca.current?.focus()); return () => cancelAnimationFrame(id); }, [por]);
  return <div ref={aca} className={clase} role="alert" tabIndex={-1}>{children}</div>;
}

/** Los errores que llegan del servidor: lleva el foco al primero y los borra a medida que se corrige cada campo. */
export function useErrores(form: RefObject<HTMLFormElement | null>, llegaron: Record<string, string> | undefined) {
  const [errores, setErrores] = useState<Record<string, string>>(llegaron ?? {});
  const [vistos, setVistos] = useState(llegaron);
  // Se cambian acá y no en un efecto: así el campo ya está marcado cuando se busca a dónde llevar el foco.
  if (llegaron !== vistos) { setVistos(llegaron); setErrores(llegaron ?? {}); }
  useFocoEnError(form, llegaron);
  const alCorregir = (e: FormEvent) => {
    const campo = e.target as HTMLInputElement;
    // El error de un grupo de campos se borra al tocar cualquiera de ellos.
    const corregidos = [campo.name, campo.closest<HTMLElement>('[data-grupo]')?.dataset.grupo ?? ''];
    setErrores((antes) => (corregidos.some((k) => antes[k]) ? Object.fromEntries(Object.entries(antes).filter(([k]) => !corregidos.includes(k))) : antes));
  };
  return { errores, alCorregir };
}

/** Lleva el foco al primer campo con error, para no tener que buscarlo. */
export function useFocoEnError(form: RefObject<HTMLFormElement | null>, errores: object | undefined) {
  useEffect(() => {
    if (errores && Object.keys(errores).length) form.current?.querySelector<HTMLElement>("[aria-invalid='true'], [data-falla] input")?.focus();
  }, [errores, form]);
}
