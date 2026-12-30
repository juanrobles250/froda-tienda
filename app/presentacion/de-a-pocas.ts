import { useState } from 'react';
import { useLocation } from 'react-router';

const vistas = new Map<string, number>();

/** Cuántas filas de una lista larga se dibujan. Una de cientos deja al teléfono sin responder un rato.
    Al volver de una ficha están las mismas que antes, para que la página quede donde estaba. */
export function useDeAPocas(paso: number): [cuantas: number, mas: () => void] {
  const { key } = useLocation();
  const [v, setV] = useState({ key, n: vistas.get(key) ?? paso });
  if (v.key !== key) setV({ key, n: vistas.get(key) ?? paso });
  return [v.n, () => { vistas.set(key, v.n + paso); setV({ key, n: v.n + paso }); }];
}
