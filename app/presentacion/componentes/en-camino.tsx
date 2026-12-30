import { useFetchers, useNavigation } from 'react-router';

/** Si una respuesta tarda, un filete se va dibujando: el toque anduvo y está en camino. Si llega enseguida no se llega a ver.
    Este es el de arriba de la página. Con una hoja abierta o una barra abajo sale ahí, más cerca del dedo: lo resuelve `base.css`, por el botón que está ocupado. */
export function EnCamino() {
  const cambia = useNavigation().state !== 'idle';
  const manda = useFetchers().some((f) => f.formData); // Lo que se manda sin cambiar de página, como sumar a la bolsa.
  return cambia || manda ? <div className="en-camino" aria-hidden="true" /> : null;
}
