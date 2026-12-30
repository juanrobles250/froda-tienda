// La puesta en marcha de la tienda publicada (E9), entera: de una base vacía a la primera persona que entra. Es el mismo programa que se corre con la de verdad (publicar/base.mjs).
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearBase, type Conexion } from '../../app/infraestructura/base.server.ts';
import { abrirBaseEnLinea } from '../../app/infraestructura/base-en-linea.server.ts';
import { fotosEnLinea } from '../../app/infraestructura/fotos-en-linea.server.ts';
import { identidadDe } from '../../app/infraestructura/identidad.server.ts';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { acceso, cargar, claveDelSitio, guardarCopia, preparar, recuperar, sumarFotos } from '../../publicar/base.ts';
import { controlarBase } from '../../publicar/controlar.ts';
import { depositoDeFotos, LLAVE_DE_FOTOS } from '../deposito-de-prueba.ts';
import { armar, PRODUCTOS, VARIANTES } from './panel-anterior.ts';
import { crearVacia, levantar } from './postgres.ts';

let servidor: Awaited<ReturnType<typeof levantar>>, carpeta: string;
const cerrar: (() => Promise<void>)[] = [];
beforeAll(async () => { servidor = await levantar(); carpeta = mkdtempSync(join(tmpdir(), 'froda-instalar-')); }, 60_000);
afterAll(async () => { for (const c of cerrar.reverse()) await c(); rmSync(carpeta, { recursive: true, force: true }); await servidor?.apagar(); });
const nueva = async (): Promise<{ duena: string; conexion: Conexion }> => {
  const { duena, borrar } = await crearVacia(servidor), abierta = abrirBaseEnLinea(duena);
  cerrar.push(borrar, abierta.cerrar);
  return { duena, conexion: abierta.conexion };
};

describe('E9 · poner en marcha la tienda publicada', () => {
  let duena: string, conexion: Conexion, web: Conexion, direccion: string, archivo: string;
  const copias = () => { try { return readdirSync(join(carpeta, 'copias')); } catch { return []; } };
  beforeAll(async () => {
    ({ duena, conexion } = await nueva());
    archivo = join(carpeta, 'exportado.md'); writeFileSync(archivo, armar(PRODUCTOS, VARIANTES));
  });

  it('prepara una base vacía, y la segunda vez no hay nada que hacer', async () => {
    expect(await preparar(conexion, join(carpeta, 'copias'))).toMatch(/^Se aplicaron: 0000_cuentas\.sql, 0001_tablas\.sql, /);
    expect(await preparar(conexion, join(carpeta, 'copias'))).toBe('La base ya está al día.');
    expect(copias()).toEqual([]); // Vacía no hay nada que copiar.
  });

  it('el sitio se conecta con su usuario, que por su cuenta no lee nada de la tienda', async () => {
    direccion = await claveDelSitio(conexion, duena);
    const u = new URL(direccion);
    expect([u.username, u.password.length, u.pathname === new URL(duena).pathname]).toEqual(['tienda_web', 48, true]);
    expect(await controlarBase(direccion)).toEqual([]);
    const abierta = abrirBaseEnLinea(direccion); cerrar.push(abierta.cerrar); web = abierta.conexion;
    await expect(web.consultar('select * from tienda.clientas')).rejects.toThrow('permission denied');
    await expect(web.consultar('select * from tienda.ajustes')).rejects.toThrow('permission denied');
    // La contraseña no queda a la vista en la base, y con una nueva la anterior no sirve.
    const otra = await claveDelSitio(conexion, duena);
    await expect(controlarBase(direccion)).rejects.toThrow('password authentication failed');
    expect(await controlarBase(otra)).toEqual([]);
    const segunda = abrirBaseEnLinea(otra); cerrar.push(segunda.cerrar); web = segunda.conexion; direccion = otra;
  });

  it('en Supabase, el usuario lleva el nombre del proyecto y el sitio va por el puerto de las conexiones cortas', async () => {
    const mandado: string[] = [];
    const espia = { consultar: async (sql: string) => { mandado.push(sql); return []; } } as unknown as Conexion;
    const u = new URL(await claveDelSitio(espia, 'postgresql://postgres.abcdefgh:x%25y@aws-1-sa-east-1.pooler.supabase.com:5432/postgres'));
    expect([u.username, u.host, u.pathname]).toEqual(['tienda_web.abcdefgh', 'aws-1-sa-east-1.pooler.supabase.com:6543', '/postgres']);
    // A la base le llega ya cifrada: así no queda escrita en su registro.
    expect(mandado).toHaveLength(1); expect(mandado[0]).toMatch(/^alter role tienda_web with login password 'SCRAM-SHA-256\$4096:/); expect(mandado[0]).not.toContain(u.password);
  });

  it('carga el stock con los datos confirmados, y la tienda nace cerrada y sin nada publicado', async () => {
    const dijo = await cargar(conexion, archivo);
    expect(dijo).toMatch(/^Pasó todo y da igual, etiqueta por etiqueta: 7 modelos/);
    const ajustes = await crearBase(web).llamar<Record<string, unknown>>('ajustes_publicos');
    expect(ajustes).toMatchObject({ abierta: false, modoPrueba: false, whatsapp: '5493865687508', instagram: 'frodaoficial', retiroDireccion: 'Ñuñorco 201, depto 1D', cambiosTexto: expect.stringMatching(/^Los cambios son dentro de los 10 días corridos/) });
    expect(await crearBase(web).llamar('catalogo')).toEqual([]);
    // Con datos adentro no se carga de nuevo, y lo que había queda igual.
    await expect(cargar(conexion, archivo)).rejects.toThrow('ya tiene datos');
    expect(await conexion.consultar('select count(*)::integer as n from tienda.codigos')).toEqual([{ n: PRODUCTOS.length }]);
  });

  it('un archivo cortado no deja nada a medias', async () => {
    const { conexion: c } = await nueva(); await preparar(c, carpeta);
    const cortado = join(carpeta, 'cortado.md'); writeFileSync(cortado, armar(PRODUCTOS, VARIANTES, (a) => { a.tables.products!.rows.pop(); }));
    await expect(cargar(c, cortado)).rejects.toThrow('No se pasó nada');
    expect(await c.consultar(`select whatsapp, (select count(*)::integer from tienda.prendas) as n from tienda.ajustes`)).toEqual([{ whatsapp: '', n: 0 }]);
  });

  it('la primera persona elige su contraseña con un enlace de un solo uso, y administra', async () => {
    const enlace = await acceso(conexion, { mail: ' Alguien@Prueba.test ', nombre: 'Alguien' });
    const codigo = /^\/cuenta\/clave\/([\w-]{43})\?volver=\/panel$/.exec(enlace)![1]!;
    const yo = identidadDe(web, null);
    expect(await yo.deQuien(codigo)).toBe('alguien@prueba.test');
    const sesion = await yo.elegirClave(codigo, 'una-clave-larga-de-prueba');
    expect([await yo.deQuien(codigo), await yo.elegirClave(codigo, 'otra-clave-larga-de-prueba')]).toEqual([null, null]);
    const quien = (await yo.quien(sesion!))!;
    const panel = panelDe(crearBase(web), quien.id);
    expect(await panel.equipo()).toMatchObject([{ nombre: 'Alguien', mail: 'alguien@prueba.test', rol: 'administradora', yo: true, entra: true }]);
    expect((await panel.prendas()).length).toBeGreaterThan(7);
    await expect(acceso(conexion, { mail: 'no-es-un-mail', nombre: 'X' })).rejects.toThrow('no es válido');
    await expect(acceso(conexion, { mail: 'x@prueba.test', nombre: ' ' })).rejects.toThrow('Falta el nombre');
    // Si se olvida la contraseña y nadie más administra, se le da otro enlace. La persona es la misma.
    await acceso(conexion, { mail: 'alguien@prueba.test', nombre: 'Alguien' });
    expect(await panel.equipo()).toHaveLength(1);
  });

  it('las fotos del panel anterior se pueden sumar después, sin repetir las que ya están', async () => {
    const d = await depositoDeFotos(); cerrar.push(d.cerrar);
    const suyas = join(carpeta, 'fotos'); mkdirSync(suyas);
    const sacar = (codigo: string) => sharp({ create: { width: 500, height: 640, channels: 3, background: '#C9B394' } }).jpeg().toFile(join(suyas, `${codigo}.jpg`));
    const fotos = { carpeta: suyas, deposito: fotosEnLinea({ url: d.url, llave: LLAVE_DE_FOTOS }) };
    await sacar('FR-001');
    expect(await sumarFotos(conexion, archivo, fotos)).toBe('Se sumó 1 foto de referencia. No están en la carpeta o no se pueden abrir: CHA-002, FR-003 a FR-005, REM-001.');
    const guardadas = d.guardadas.size;
    await sacar('FR-003');
    expect(await sumarFotos(conexion, archivo, fotos)).toMatch(/^Se sumó 1 foto de referencia\. 1 modelo ya tenía la suya\./);
    expect(d.guardadas.size).toBe(guardadas * 2);
    // La de un modelo sirve para todos sus colores.
    expect(await conexion.consultar('select g.codigo, count(*)::integer as n from tienda.referencias r join tienda.prendas g on g.id = r.prenda_id group by 1 order by 1')).toEqual([{ codigo: 'FR-001', n: 2 }, { codigo: 'FR-003', n: 1 }]);
  });

  it('antes de cambiar una base que ya se usa guarda una copia, y con ella se arma todo en otra', async () => {
    // Como si faltara un cambio: uno que no toca nada, para poder aplicarlo de nuevo.
    await conexion.consultar(`delete from interno.migraciones where nombre = '0009_permisos.sql'`);
    const dijo = await preparar(conexion, join(carpeta, 'copias')).catch((e: Error) => e.message);
    expect(copias()).toHaveLength(1);
    expect(dijo).toContain('0009_permisos.sql');
    const suya = await guardarCopia(conexion, join(carpeta, 'copias'));
    const otra = await nueva();
    expect(await recuperar(otra.conexion, suya)).toMatch(/^Quedó como estaba el \d{4}-\d\d-\d\d a las \d\d:\d\d \(hora universal\): \d+ prendas, 0 ventas y 0 clientas\.\nLas contraseñas no están en la copia: [^\n]+$/);
    const contar = (c: Conexion) => c.consultar('select (select count(*)::integer from tienda.prendas) as prendas, (select count(*)::integer from tienda.talles) as etiquetas, (select sum(unidades)::integer from tienda.talles) as unidades, (select nombre from tienda.equipo) as equipo');
    expect(await contar(otra.conexion)).toEqual(await contar(conexion));
    await expect(recuperar(conexion, suya)).rejects.toThrow('ya tiene datos');
  });
});

it('E9 · los comandos, como se escriben en la terminal: no muestran contraseñas ni enlaces, y dicen qué falta', async () => {
  const { duena, borrar } = await crearVacia(servidor); cerrar.push(borrar);
  const datos = join(carpeta, 'conexion.env'), archivo = join(carpeta, 'comando.md');
  writeFileSync(archivo, armar(PRODUCTOS, VARIANTES));
  const comando = (...args: string[]) => new Promise<{ codigo: number; dice: string }>((listo) => { execFile(process.execPath, ['publicar/base.mjs', ...args], { env: { ...process.env, PUBLICADA: datos, BROWSER: process.execPath } }, (e, sale, error) => listo({ codigo: e ? Number(e.code) : 0, dice: sale + error })); });
  expect(await comando('preparar')).toMatchObject({ codigo: 1, dice: expect.stringContaining('publicar/LEEME.md') });
  writeFileSync(datos, `DUENA=${duena}\nTIENDA_FOTOS=http://127.0.0.1:1\n`);
  expect(await comando('preparar')).toMatchObject({ codigo: 1, dice: expect.stringContaining('le falta: TIENDA_FOTOS_LLAVE, SITIO') });
  writeFileSync(datos, `DUENA=${duena}\nTIENDA_FOTOS=http://127.0.0.1:1\nTIENDA_FOTOS_LLAVE=nada\nSITIO=https://tienda.test\n`);
  expect(await comando()).toMatchObject({ codigo: 1, dice: expect.stringContaining('Falta decir qué: preparar, cargar') });
  expect(await comando('preparar')).toMatchObject({ codigo: 0, dice: expect.stringContaining('Se aplicaron: 0000_cuentas.sql') });
  expect(await comando('cargar', join(carpeta, 'no-esta.md'))).toMatchObject({ codigo: 1, dice: expect.stringContaining('Falta el archivo') });
  expect(await comando('cargar', archivo)).toMatchObject({ codigo: 0, dice: expect.stringContaining('10 etiquetas y 14 unidades para vender') });

  // Con ese enlace se administra la tienda. Si en la dirección contesta otra cosa, no se crea: se lo estaría dando a otra persona.
  const sitio = async (cabeceras: Record<string, string>, texto: string) => {
    const s = createServer((_, r) => r.writeHead(200, cabeceras).end(texto)).listen(0, '127.0.0.1');
    await new Promise((listo) => s.once('listening', listo)); cerrar.push(() => new Promise((listo) => { s.close(() => listo()); s.closeAllConnections(); }));
    writeFileSync(datos, `DUENA=${duena}\nTIENDA_FOTOS=http://127.0.0.1:1\nTIENDA_FOTOS_LLAVE=nada\nSITIO=http://127.0.0.1:${(s.address() as { port: number }).port}\n`);
  };
  const abierta = abrirBaseEnLinea(duena); cerrar.push(abierta.cerrar);
  const equipo = () => abierta.conexion.consultar('select nombre from tienda.equipo');
  await sitio({}, '<title>FRODA</title>');
  expect(await comando('acceso', 'alguien@prueba.test', 'Alguien')).toMatchObject({ codigo: 1, dice: expect.stringContaining('no contesta la tienda') });
  expect(await equipo()).toEqual([]);
  await sitio({ 'Content-Security-Policy': "default-src 'none'; script-src 'nonce-abc'" }, '<title>FRODA</title>');
  const { codigo, dice } = await comando('acceso', 'alguien@prueba.test', 'Alguien', 'de', 'Prueba');
  expect([codigo, dice.includes('Se abrió en el navegador'), /clave\/|127\.0\.0\.1|alguien@/.test(dice)]).toEqual([0, true, false]);
  expect(await equipo()).toEqual([{ nombre: 'Alguien de Prueba' }]);

  // Una copia no pisa lo que hay sin que se lo digan, y lo que había se puede mirar antes de borrarlo.
  expect(await comando('apartado')).toMatchObject({ codigo: 0, dice: 'No hay nada apartado.\n' });
  const copia = await guardarCopia(abierta.conexion, join(carpeta, 'de-los-comandos'));
  expect(await comando('recuperar', copia)).toMatchObject({ codigo: 1, dice: expect.stringContaining('agregá --reemplazar') });
  expect(await comando('recuperar', '--reemplazar', copia)).toMatchObject({ codigo: 0, dice: expect.stringMatching(/^Quedó como estaba el .*\nLas contraseñas siguen siendo las mismas\. .*\nLo que había quedó apartado, sin borrar\. .*\n$/) });
  expect(await comando('apartado')).toMatchObject({ codigo: 0, dice: expect.stringMatching(/^Está apartado, .*tienda_antes_\d{14}\./) });
  expect(await comando('apartado', '--borrar')).toMatchObject({ codigo: 0, dice: expect.stringMatching(/^Se borró lo que estaba apartado: cuentas_antes_\d{14}, interno_antes_\d{14}, tienda_antes_\d{14}\.\n$/) });
  expect(await comando('apartado')).toMatchObject({ codigo: 0, dice: 'No hay nada apartado.\n' });
  expect(await equipo()).toEqual([{ nombre: 'Alguien de Prueba' }]);
}, 120_000);
