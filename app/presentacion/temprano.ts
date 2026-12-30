import { useEffect, type RefObject } from 'react';

/** Con señal lenta se puede tocar o escribir antes de que el programa termine de bajar. Al arrancar, se toma lo que ya está puesto. */
export function useLoYaEscrito(form: RefObject<HTMLFormElement | null>, tomar: (f: FormData) => void): void {
  useEffect(() => { if (form.current) tomar(new FormData(form.current)); }, []);
}
