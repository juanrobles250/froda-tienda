import { useEffect } from 'react';
import { useRevalidator } from 'react-router';

/** Al volver a la página y cada minuto, se fija si algo cambió. */
export function useAlDia(activo = true): void {
  const { revalidate } = useRevalidator();
  useEffect(() => {
    if (!activo) return;
    const ver = () => { if (document.visibilityState === 'visible') void revalidate(); };
    document.addEventListener('visibilitychange', ver);
    const reloj = setInterval(ver, 60_000);
    return () => { document.removeEventListener('visibilitychange', ver); clearInterval(reloj); };
  }, [activo, revalidate]);
}
