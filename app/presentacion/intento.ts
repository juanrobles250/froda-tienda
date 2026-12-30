import { useState } from 'react';

/** Un número que no se repite. `randomUUID` no está cuando se prueba desde un teléfono por la red de la casa, sin https. */
export const nuevoId = (): string => crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0]! & (15 >> (Number(c) / 4)))).toString(16));

/**
 * El número de una operación: el mismo mientras no llegue la respuesta, otro apenas llega. Así, tocar de nuevo porque se cortó internet no la duplica,
 * y lo que se mande después de una respuesta es algo nuevo.
 * La respuesta llega antes que la página nueva, o la página no llega: ahí el que trajo el servidor es el que se acaba de usar, y hace falta otro.
 */
export function useIntento(delServidor: string, respuesta: object | undefined): string {
  const [v, setV] = useState({ intento: delServidor, trajo: delServidor, respuesta });
  if (!respuesta || respuesta === v.respuesta || 'sinRespuesta' in respuesta) return v.intento;
  const intento = delServidor === v.trajo ? nuevoId() : delServidor;
  setV({ intento, trajo: delServidor, respuesta });
  return intento;
}
