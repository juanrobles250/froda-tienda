import { Outlet, useRouteError } from 'react-router';
import { AlgoFallo } from '../presentacion/componentes/fallo.tsx';

/** Si una página falla, el encabezado y el pie siguen en su lugar. */
export default function Contenido() { return <Outlet />; }
export function ErrorBoundary() { return <AlgoFallo error={useRouteError()} />; }
