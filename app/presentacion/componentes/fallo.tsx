import { isRouteErrorResponse, Link } from 'react-router';
import { Vacio } from './escena.tsx';

/** Si algo falla, una página de la marca con salida. Nunca un texto técnico. */
export function AlgoFallo({ error }: { error: unknown }) {
  const r = isRouteErrorResponse(error) ? error : null;
  const sinRed = error instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false);
  const [titulo, texto] = r?.status === 404 ? ['No encontramos esta página', 'Puede que el enlace haya cambiado.']
    : r?.status === 403 ? ['No podés entrar acá', typeof r.data === 'string' && r.data ? r.data : 'Esta parte es solo para el equipo.']
    : sinRed ? ['No pudimos cargar la página', 'Revisá tu conexión y probá de nuevo.']
    : ['Algo no anduvo', 'Ya quedó registrado. Probá de nuevo en un momento.'];
  return (
    <Vacio titulo={titulo}>
      <title>{`${titulo} · FRODA`}</title>
      <p>{texto}</p>
      {r ? <Link className="boton principal" to="/prendas">Ver la selección</Link> : <button type="button" className="boton principal" onClick={() => location.reload()}>Probar de nuevo</button>}
    </Vacio>
  );
}
