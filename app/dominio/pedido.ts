export type Estado = 'reservado' | 'pagado' | 'preparado' | 'enviado' | 'listo' | 'entregado' | 'vencido' | 'cancelado';
export type Entrega = 'retiro' | 'zona' | 'coordinar';
export type Pago = 'transferencia' | 'efectivo';

/** Qué cambio de estado se permite. La base repite esta lista en `tienda.pasos` y una prueba controla que sean iguales. */
export const PASOS: Record<Estado, { hacia: Estado; solo?: Entrega[] }[]> = {
  reservado: [{ hacia: 'pagado' }, { hacia: 'entregado' }, { hacia: 'cancelado' }, { hacia: 'vencido' }],
  vencido: [{ hacia: 'pagado' }],
  pagado: [{ hacia: 'preparado' }, { hacia: 'entregado' }, { hacia: 'cancelado' }],
  preparado: [{ hacia: 'enviado', solo: ['zona', 'coordinar'] }, { hacia: 'listo', solo: ['retiro'] }, { hacia: 'entregado' }, { hacia: 'cancelado' }],
  enviado: [{ hacia: 'entregado' }, { hacia: 'cancelado' }],
  listo: [{ hacia: 'entregado' }, { hacia: 'cancelado' }],
  entregado: [{ hacia: 'cancelado' }],
  cancelado: [],
};

export const NOMBRE_ESTADO: Record<Estado, string> = {
  reservado: 'Reservado', pagado: 'Pagado', preparado: 'Preparado', enviado: 'Enviado',
  listo: 'Listo para retirar', entregado: 'Entregado', vencido: 'Vencido', cancelado: 'Cancelado',
};

export const puedePasar = (desde: Estado, hacia: Estado, entrega: Entrega): boolean =>
  PASOS[desde].some((p) => p.hacia === hacia && (!p.solo || p.solo.includes(entrega)));

export const enCurso = (e: Estado): boolean => !['entregado', 'vencido', 'cancelado'].includes(e);

/** El paso que sigue en el recorrido normal, para ofrecer un solo botón principal en el panel. */
export function pasoSiguiente(desde: Estado, entrega: Entrega): Estado | null {
  return PASOS[desde].find((p) => p.hacia !== 'cancelado' && p.hacia !== 'vencido' && (!p.solo || p.solo.includes(entrega)))?.hacia ?? null;
}

/** El recorrido completo que ve la clienta. */
export const recorrido = (entrega: Entrega): Estado[] =>
  ['reservado', 'pagado', 'preparado', entrega === 'retiro' ? 'listo' : 'enviado', 'entregado'];

/** Solo el número: ni nombre, ni mail, ni dirección salen hacia WhatsApp. */
export function enlaceWhatsApp(telefono: string, texto: string): string {
  return `https://wa.me/${telefono}?text=${encodeURIComponent(texto)}`;
}
export const textoComprobante = (numero: number) => `Hola, hice el pedido ${numero} en la tienda. Les paso el comprobante.`;
