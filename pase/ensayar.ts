import { randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Conexion } from '../app/infraestructura/base.server.ts';
import { abrirPglite } from '../app/infraestructura/pglite.server.ts';
import { DATOS_REALES, fotosEnDisco } from '../app/infraestructura/disco.server.ts';
import cuentas from '../semilla/cuentas.json';
import { cuentaDelEquipo } from '../semilla/cuentas.ts';
import { contarPase, de } from './contar.ts';
import { esDelPanel, leerDelPanel } from './del-panel.ts';
import { leerDatos, pasar } from './pasar.ts';

type Renglones = (string | number | false)[];

/** Se puede dictar y copiar a mano: sin letras que se confundan. */
const claveNueva = () => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('')).join('-');

async function desdeFrodaSistema(conexion: Conexion, texto: string, entregadasHasta: string | null): Promise<Renglones> {
  const r = await pasar(conexion, leerDatos(texto), entregadasHasta);
  const falta = Object.entries(r.falta).filter(([, n]) => n).map(([que, n]) => `${que} (${n})`).join(', ');
  return [
    `Pasó todo y las cuentas dan igual: ${de(r.prendas, 'prenda', 'prendas')} (${de(r.paraVender, 'unidad', 'unidades')} para vender), ${de(r.clientas, 'clienta', 'clientas')}, ${de(r.ventas, 'venta', 'ventas')}, ${de(r.cobros, 'cobro', 'cobros')}, ${de(r.gastos, 'gasto', 'gastos')} y ${de(r.caja, 'movimiento', 'movimientos')} de caja.`,
    r.paraEntregar && `${de(r.paraEntregar, 'venta paga quedó', 'ventas pagas quedaron')} para entregar. Si ya se entregaron, se arma de nuevo con --entregadas-hasta y la fecha.`,
    falta && `Prendas a las que les falta un dato: ${falta}.`,
    r.colores.length && `Quedaron como un mismo modelo en varios colores: ${r.colores.join('; ')}. Si alguna no lo es, se separa desde su ficha.`,
    r.fotos.length && `${de(r.fotos.length, 'prenda tenía', 'prendas tenían')} foto. Las fotos no viajan: se suben desde el panel.`,
    r.equipo.length && `Cuentas para crear: ${r.equipo.map((e) => `${e.nombre ?? 'sin nombre'} (${e.rol === 'admin' ? 'administradora' : 'ventas'})`).join(', ')}.`,
    ...r.revisar.map((x) => `Venta ${x.venta}: ${x.por}`),
  ];
}

/** Una tienda en `carpeta` con lo que trae el archivo, y una cuenta del equipo para entrar a mirarla. Devuelve qué pasó, para leer. El archivo puede ser el del panel anterior o el de froda-sistema.
    Ahí hay datos de verdad: la contraseña se inventa cada vez y se dice una sola, y la carpeta queda marcada antes de que entre nada. */
export async function ensayar(carpeta: string, archivo: string, { entregadasHasta = null, fotos = null }: { entregadasHasta?: string | null; fotos?: string | null } = {}): Promise<string> {
  const texto = readFileSync(archivo, 'utf8'), datos = esDelPanel(texto) ? leerDelPanel(texto) : null; // Si el archivo no sirve, se sabe antes de armar nada.
  mkdirSync(carpeta, { recursive: true }); writeFileSync(join(carpeta, DATOS_REALES), 'Esta carpeta tiene datos de verdad. No va a OneDrive ni a la red.\n');
  const { db, conexion } = await abrirPglite(join(carpeta, 'base'));
  try {
    const que = datos ? [await contarPase(conexion, datos, fotos ? { carpeta: fotos, deposito: fotosEnDisco(join(carpeta, 'fotos')) } : null)] : await desdeFrodaSistema(conexion, texto, entregadasHasta);
    const clave = claveNueva(); await cuentaDelEquipo(conexion, clave);
    return [...que, '', 'Para mirarla, en esta ventana de PowerShell:', `$env:TIENDA_DATOS='${carpeta}'; npm start`,
      `Para entrar al panel: ${cuentas.equipo.mail}, contraseña ${clave}. No queda guardada: si se pierde, se arma de nuevo con --de-cero.`].filter((x) => typeof x === 'string').join('\n');
  } finally { await db.close(); }
}
