import { useMemo } from 'react';
import { soloNumeros } from '../../dominio/contacto.ts';
import { Campo } from './campos.tsx';

export interface ClientaCorta { id: string; nombre: string; telefono: string; instagram: string }
export interface DatosDeClienta { ficha: string; nombre: string; telefono: string; instagram: string; aceptaDatos: boolean }

const llano = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Por el principio de cualquiera de sus nombres, el Instagram, el mail o una parte del teléfono. */
export function buscarClientas<T extends { nombre: string; telefono: string; instagram?: string; mail?: string }>(clientas: T[], texto: string): T[] {
  const [t, n] = [llano(texto.trim()).replace(/^@/, ''), soloNumeros(texto)];
  if (t.length < 2) return [];
  return clientas.filter((c) => (n.length >= 4 && soloNumeros(c.telefono).includes(n)) || llano(c.instagram ?? '').startsWith(t) || llano(c.mail ?? '').startsWith(t) || ` ${llano(c.nombre)}`.includes(` ${t}`));
}

/** Se escribe el nombre: si ya está cargada, se la elige; si no, queda cargada con la venta. */
export function ElegirClienta({ clientas, v, cambiar, errores }: { clientas: ClientaCorta[]; v: DatosDeClienta; cambiar(c: Partial<DatosDeClienta>): void; errores: Record<string, string> }) {
  const elegida = v.ficha ? clientas.find((c) => c.id === v.ficha) : undefined;
  const parecidas = useMemo(() => buscarClientas(clientas, v.nombre).slice(0, 4), [clientas, v.nombre]);
  if (elegida) {
    return (
      <div className="clienta-elegida">
        <p><span className="fuerte">{elegida.nombre}</span>{elegida.telefono && <span className="suave">{elegida.telefono}</span>}</p>
        <button type="button" className="texto-boton" onClick={() => cambiar({ ficha: '', nombre: '' })}>Cambiar</button>
      </div>
    );
  }
  return (
    <div className="grupo">
      <div>
        <Campo nombre="nombre" rotulo="Nombre" opcional value={v.nombre} onChange={(e) => cambiar({ nombre: e.currentTarget.value })} maxLength={120} autoComplete="off" autoCapitalize="words" error={errores.nombre} ayuda="Si ya compró, buscala por nombre o teléfono." />
        {parecidas.length > 0 && (
          <ul className="parecidas" aria-label="Clientas cargadas">
            {parecidas.map((c) => <li key={c.id}><button type="button" onClick={() => cambiar({ ficha: c.id, nombre: '', telefono: '', instagram: '', aceptaDatos: false })}><span className="fuerte">{c.nombre}</span><span className="suave">{c.telefono || (c.instagram && `@${c.instagram}`)}</span></button></li>)}
          </ul>
        )}
      </div>
      {v.nombre.trim() && (
        <>
          <Campo nombre="telefono" rotulo="Teléfono" opcional type="tel" inputMode="tel" value={v.telefono} onChange={(e) => cambiar({ telefono: e.currentTarget.value })} maxLength={30} autoComplete="off" error={errores.telefono} />
          <Campo nombre="instagram" rotulo="Instagram" opcional value={v.instagram} onChange={(e) => cambiar({ instagram: e.currentTarget.value })} maxLength={40} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          <label className="opcion"><input type="checkbox" name="aceptaDatos" checked={v.aceptaDatos} onChange={(e) => cambiar({ aceptaDatos: e.currentTarget.checked })} /><span className="combina-nombre">Aceptó que guardemos sus datos para contactarla</span></label>
        </>
      )}
    </div>
  );
}
