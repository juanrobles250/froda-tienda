import { useSyncExternalStore } from 'react';

const ANCHA = '(min-width: 1024px)';
const seguir = (avisar: () => void) => { const m = matchMedia(ANCHA); m.addEventListener('change', avisar); return () => m.removeEventListener('change', avisar); };
/** Una computadora, donde entran dos cosas a la vez. Al armar la página en el servidor no se sabe: por eso el lugar lo reservan los estilos. */
export const useAncha = (): boolean => useSyncExternalStore(seguir, () => matchMedia(ANCHA).matches, () => false);
