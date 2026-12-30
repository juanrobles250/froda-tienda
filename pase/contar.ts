// El pase desde el panel anterior, contado para leer: qué entró, qué falta completar y qué conviene mirar. Lo usan el ensayo y la carga de la base publicada.
import type { DepositoFotos } from '../app/aplicacion/puertos.ts';
import { enLista } from '../app/dominio/texto.ts';
import type { Conexion } from '../app/infraestructura/base.server.ts';
import { ponerReferencias, traerDelPanel, type DelPanel } from './del-panel.ts';
import { guardarReferencias } from './referencias.ts';

/** La carpeta con las fotos que tenía el panel anterior, y dónde se guardan. */
export interface FotosDeAntes { carpeta: string; deposito: DepositoFotos }
export const de = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`;

/** Los códigos de a muchos se leen mejor por tramos: FR-012, FR-014 a FR-017. */
function porTramos(codigos: string[]): string {
  const partes: [string, string][] = [];
  for (const c of codigos) {
    const anterior = partes.at(-1)?.[1].split('-'), [letras, numero] = c.split('-');
    if (anterior && anterior.length === 2 && c.split('-').length === 2 && anterior[0] === letras && Number(numero) === Number(anterior[1]) + 1) partes.at(-1)![1] = c; else partes.push([c, c]);
  }
  return partes.map(([a, b]) => (a === b ? a : `${a} a ${b}`)).join(', ');
}

/** Trae el stock y cuenta qué pasó, para leer. */
export async function contarPase(conexion: Conexion, datos: DelPanel, fotos: FotosDeAntes | null): Promise<string> {
  const { referencias, sinFoto } = fotos ? await guardarReferencias(datos, fotos.carpeta, fotos.deposito) : { referencias: undefined, sinFoto: [] };
  const r = await traerDelPanel(conexion, datos, referencias);
  const conFoto = datos.productos.filter((p) => p.active === 1 && p.photo).length;
  return [
    `Pasó todo y da igual, etiqueta por etiqueta: ${de(r.modelos, 'modelo', 'modelos')}, que con cada color son ${de(r.prendas, 'prenda', 'prendas')}, ${de(r.etiquetas, 'etiqueta', 'etiquetas')} y ${de(r.unidades, 'unidad', 'unidades')} para vender.`,
    ...r.viajes.map((v) => `${v.nombre}: ${de(v.modelos, 'modelo', 'modelos')} y ${de(v.unidades, 'unidad', 'unidades')}. No dice la fecha: se pone desde Viajes.`),
    `Los códigos son los mismos. La próxima prenda que se cargue es ${r.proximo}.`,
    '', 'Quedaron sin publicar. Lo que falta completar, por código:',
    ...Object.entries(r.faltan).filter(([, l]) => l.length).map(([que, l]) => `- ${que.charAt(0).toUpperCase()}${que.slice(1)}, en ${l.length}: ${porTramos(l)}`),
    '', r.seLlamanIgual.length && `Se llaman igual con códigos distintos: ${r.seLlamanIgual.map(enLista).join('; ')}. Si son el mismo modelo en otro color, se unen desde su ficha.`,
    r.inactivas.length && `Estaban desactivadas y no pasaron, aunque su código queda reservado: ${r.inactivas.join(', ')}.`,
    fotos ? `Fotos de referencia: ${r.referencias} de ${conFoto}.${noEstan(sinFoto)}` : conFoto > 0 && `${de(conFoto, 'modelo tenía', 'modelos tenían')} foto y el archivo no las trae. Con la carpeta de las fotos, se suma --fotos y la carpeta.`,
  ].filter((x) => typeof x === 'string').join('\n');
}

const noEstan = (sinFoto: string[]) => (sinFoto.length ? ` No están en la carpeta o no se pueden abrir: ${porTramos(sinFoto)}.` : '');

/** Las mismas fotos, si aparecen después de haber cargado el stock. Van solo a las prendas que no tienen la suya. */
export async function sumarFotosDeAntes(conexion: Conexion, datos: DelPanel, { carpeta, deposito }: FotosDeAntes): Promise<string> {
  const tienen = new Set((await conexion.consultar<{ codigo: string }>('select distinct g.codigo from tienda.referencias r join tienda.prendas g on g.id = r.prenda_id')).map((x) => x.codigo));
  const { referencias, sinFoto } = await guardarReferencias({ ...datos, productos: datos.productos.filter((p) => !tienen.has(p.code)) }, carpeta, deposito);
  await ponerReferencias(conexion, referencias);
  return `Se ${referencias.size === 1 ? 'sumó' : 'sumaron'} ${de(referencias.size, 'foto', 'fotos')} de referencia.${tienen.size ? ` ${de(tienen.size, 'modelo ya tenía la suya', 'modelos ya tenían la suya')}.` : ''}${noEstan(sinFoto)}`;
}
