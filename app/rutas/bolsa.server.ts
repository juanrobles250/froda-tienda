import { data, type RouterContextProvider } from 'react-router';
import { quitarDeLaBolsa, sumarALaBolsa } from '../dominio/bolsa.ts';
import { guardarBolsa, visitaDe } from '../visita.server.ts';

export type Respuesta = { tipo: 'sumada' } | { tipo: 'aviso'; aviso: string } | { tipo: 'quitada'; talle: string; nombre: string };

/** Suma o quita una prenda. Lo usan la bolsa y la ficha, cada una desde su página. */
export async function cambiarBolsa(request: Request, context: Readonly<RouterContextProvider>) {
  const { servicios: s, bolsa, ajustes } = visitaDe(context);
  const f = await request.formData();
  const [accion, talle] = [String(f.get('accion')), String(f.get('talle'))];
  const linea = (await s.inventario.lineas([talle].filter((t) => /^[0-9a-f-]{36}$/.test(t))))[0];
  if (accion === 'quitar') {
    return data<Respuesta>({ tipo: 'quitada', talle, nombre: linea?.prenda.nombre ?? 'La prenda' }, { headers: { 'Set-Cookie': await guardarBolsa(context, quitarDeLaBolsa(bolsa, [talle])) } });
  }
  const t = linea?.prenda.talles.find((x) => x.id === talle);
  if (!linea || !t) return data<Respuesta>({ tipo: 'aviso', aviso: 'Elegí el talle.' }, { status: 400 });
  if (t.libres === 0) return data<Respuesta>({ tipo: 'aviso', aviso: 'Esta prenda se acaba de reservar.' }, { status: 409 });
  const { maxPrendas } = await ajustes();
  const { bolsa: nueva, resultado } = sumarALaBolsa(bolsa, talle, maxPrendas);
  if (resultado === 'llena') return data<Respuesta>({ tipo: 'aviso', aviso: `Podés llevar hasta ${maxPrendas} prendas por pedido. Si querés más, escribinos.` }, { status: 409 });
  return data<Respuesta>({ tipo: 'sumada' }, { headers: { 'Set-Cookie': await guardarBolsa(context, nueva) } });
}
