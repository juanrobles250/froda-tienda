/** De qué red llega una visita, para contar juntas las que salen del mismo lugar.
 *  En IPv6 cada casa tiene millones de direcciones propias: cuentan los primeros 64 bits, que son los de la casa. Sin una dirección que se entienda, comparten todas un mismo tope. */
export function redDe(ip: string | null): string {
  const d = (ip ?? '').trim().toLowerCase().replace(/%.*$/, '');
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(d)?.[1];
  if (v4) return v4;
  const lados = d.split('::').map((x) => (x ? x.split(':') : []));
  const escritos = lados.flat();
  const completa = lados.length === 1 ? escritos.length === 8 : lados.length === 2 && escritos.length < 8;
  if (!completa || !escritos.every((x) => /^[0-9a-f]{1,4}$/.test(x))) return 'desconocida';
  const todo = [...lados[0]!, ...Array<string>(8 - escritos.length).fill('0'), ...(lados[1] ?? [])];
  return todo.slice(0, 4).map((x) => Number.parseInt(x, 16).toString(16)).join(':');
}
