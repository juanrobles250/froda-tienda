// La tienda publicada, por fuera: las direcciones, las cabeceras, la tarea de todas las noches y qué pasa cuando algo de afuera no anda.
// Corre lo mismo que se sube a Vercel (publicar/armar.mjs), con las prendas de prueba y cerrada al público, como nace.
import type { RouteConfigEntry } from '@react-router/dev/routes';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import http from 'node:http';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Copia } from '../../app/dominio/copia.ts';
import { seAbreCerrada } from '../../app/dominio/apertura.ts';
import { crearBase } from '../../app/infraestructura/base.server.ts';
import rutas from '../../app/routes.ts';
import { apartado } from '../../publicar/base.ts';
import { restaurar } from '../../publicar/restaurar.ts';
import { esLaTienda, revisar } from '../../publicar/revisar.ts';
import cuentas from '../../semilla/cuentas.json' with { type: 'json' };
import { compra, mundo } from '../modulo/preparar.ts';
import { crearVacia, levantar, puertoLibre } from '../modulo/postgres.ts';
import { abrirBaseEnLinea } from '../../app/infraestructura/base-en-linea.server.ts';
import { LLAVE_DE_FOTOS } from '../deposito-de-prueba.ts';
import { abrirConDatos } from './con-datos.ts';
import { abrirPublicada, type Publicada } from './vercel.ts';

interface Respuesta { estado: number; cabeceras: http.IncomingHttpHeaders; texto: string; bytes: Buffer }
type Mas = { metodo?: string; cabeceras?: Record<string, string>; cuerpo?: string | Buffer };
/** Un pedido armado a mano: con la dirección y las cabeceras que se le quieran poner, y sin seguir a ningún lado. */
const pedir = (p: Publicada, ruta: string, { metodo = 'GET', cabeceras = {}, cuerpo }: Mas = {}) => new Promise<Respuesta>((si, no) => {
  const r = http.request({ host: '127.0.0.1', port: new URL(p.url).port, path: ruta, method: metodo, headers: { Host: p.direccion, ...cabeceras, ...(cuerpo !== undefined ? { 'Content-Length': Buffer.byteLength(cuerpo) } : {}) } }, (x) => {
    const partes: Buffer[] = []; x.on('data', (b: Buffer) => partes.push(b)).on('end', () => { const bytes = Buffer.concat(partes); si({ estado: x.statusCode!, cabeceras: x.headers, texto: bytes.toString(), bytes }); });
  }).on('error', no);
  r.end(cuerpo);
});
const mandar = (p: Publicada, ruta: string, datos: Record<string, string>, cabeceras: Record<string, string> = {}) => pedir(p, ruta, { metodo: 'POST', cabeceras: { Origin: p.url, 'Content-Type': 'application/x-www-form-urlencoded', ...cabeceras }, cuerpo: new URLSearchParams(datos).toString() });
const galletas = (r: Respuesta) => (r.cabeceras['set-cookie'] ?? []).map((g) => g.split(';')[0]).join('; ');
const entrar = async (p: Publicada, quien: 'equipo' | 'clienta') => { const r = await mandar(p, '/cuenta/entrar?volver=/panel', { mail: cuentas[quien].mail, clave: cuentas[quien].clave }); expect(r.estado).toBe(302); return r; };

const enteras = (l: RouteConfigEntry[], de = ''): string[] => l.flatMap((r) => { const yo = r.path ? `${de}/${r.path}` : de; return [...(r.children ? [] : [yo || '/']), ...enteras(r.children ?? [], yo)]; });

/** Un sitio que contesta a todo que sí, sin cuidar nada. */
const sitios: http.Server[] = [];
const otroSitio = (dice: string) => new Promise<string>((si) => { const s = http.createServer((_, r) => r.end(dice)).listen(0, '127.0.0.1', () => { sitios.push(s); si(`http://127.0.0.1:${(s.address() as { port: number }).port}`); }); });
afterAll(() => { for (const s of sitios) s.close(); });

let p: Publicada, prenda: { id: string; slug: string; nombre: string; codigo: string; foto: string }, nombres: string[];
beforeAll(async () => {
  p = await abrirConDatos();
  prenda = (await p.conexion.consultar<typeof prenda>(`select g.id, g.slug, g.nombre, g.codigo, (select f.clave || '-' || f.anchos[1] || '.' || f.formato from tienda.fotos f where f.prenda_id = g.id order by f.orden limit 1) as foto from tienda.prendas g where g.estado = 'publicada' order by g.codigo limit 1`))[0]!;
  nombres = (await p.conexion.consultar<{ nombre: string }>('select distinct nombre from tienda.prendas')).map((x) => x.nombre);
});
afterAll(async () => { const dijo = p?.anotado(); await p?.cerrar(); expect(dijo).toBe(''); });
const lugar = () => ({ sitio: p.url, fotos: p.fotos.url, llave: LLAVE_DE_FOTOS });
/** Cambia algo de la base mientras dura una prueba. */
const con = async (sql: string, volver: string, hacer: () => Promise<unknown>) => { await p.conexion.consultar(sql); try { await hacer(); } finally { await p.conexion.consultar(volver); } };
const tareaDelDia = () => pedir(p, '/tareas/del-dia', { cabeceras: { authorization: `Bearer ${p.claveDeTareas}` } });

describe('R42 · cerrada al público', () => {
  const ejemplo = (r: string) => r.replace(':slug', prenda.slug).replace(/^\/e\/:codigo/, `/e/${prenda.codigo}`).replaceAll(/:\w+/g, 'a'.repeat(32)).replace('*', 'algo-que-no-esta');

  it('quien no es del equipo termina siempre en la tapa, pida la página o solo sus datos', async () => {
    const cerradas = enteras(rutas as RouteConfigEntry[]).map(ejemplo).filter((r) => !seAbreCerrada(r));
    expect(cerradas.length).toBeGreaterThan(8);
    for (const r of [...cerradas, '/PRENDAS', '//prendas', '/prendas/', '/prendas?ver=todo']) {
      const e = await pedir(p, r);
      expect([r, e.estado, e.cabeceras.location, e.texto]).toEqual([r, 302, '/pronto', '']);
      if (/[?/]$|\?|^\/\//.test(r)) continue;
      const d = await pedir(p, `${r}.data`);
      expect([r, d.estado, d.texto.includes('/pronto'), nombres.filter((n) => d.texto.includes(n))]).toEqual([r, 202, true, []]);
    }
  });

  it('lo que se abre igual no cuenta nada de las prendas', async () => {
    for (const r of ['/pronto', '/cuenta/entrar', '/cuenta/olvide', '/cambios', '/arrepentimiento', '/consultas', '/privacidad', `/pedido/${'a'.repeat(32)}`, `/cita/${'a'.repeat(32)}`, `/cuenta/clave/${'a'.repeat(43)}`]) for (const sufijo of ['', '.data']) {
      const e = await pedir(p, r + sufijo);
      expect([r, [200, 404, 410].includes(e.estado), nombres.filter((n) => e.texto.includes(n)), e.texto.includes('/prendas/')]).toEqual([r, true, [], false]);
      if (!sufijo) expect([r, /<meta name="robots" content="noindex/.test(e.texto)]).toEqual([r, true]);
    }
  });

  it('quien ya tenía una cita la ve y la puede cancelar, sin la prenda que se quería probar', async () => {
    const b = crearBase(p.conexion);
    const { dias } = await b.llamar<{ dias: { horas: string[] }[] }>('citas_libres');
    const { codigo } = await b.llamar<{ codigo: string }>('pedir_cita', { intento: randomUUID(), inicio: dias.at(-1)!.horas[0], nombre: 'Carla Prueba', telefono: '3815550001', prenda: prenda.slug, conexion: 'prueba' }, 'servidor');
    const ver = async (sufijo = '', cabeceras = {}) => { const { estado, texto } = await pedir(p, `/cita/${codigo}${sufijo}`, { cabeceras }); return { estado, texto, prendas: [...nombres, '/prendas/', '/fotos/'].filter((n) => texto.includes(n)) }; };
    for (const sufijo of ['', '.data']) expect(await ver(sufijo)).toMatchObject({ estado: 200, texto: expect.stringContaining('Carla'), prendas: [] });
    expect((await ver('', { Cookie: galletas(await entrar(p, 'equipo')) })).texto).toContain(prenda.nombre);
    expect((await mandar(p, `/cita/${codigo}`, {})).estado).toBe(302);
    const { texto, prendas } = await ver();
    // Desde acá no se puede pedir otra: se arregla por WhatsApp.
    expect([texto.includes('Escribinos y buscamos otro día'), texto.includes('href="/cita"'), prendas]).toEqual([true, false, []]);
    await p.terminar(); await p.conexion.consultar('delete from tienda.avisos'); await p.conexion.consultar('delete from tienda.citas');
  });

  it('comprar, llenar la bolsa o pedir una cita tampoco se puede a mano', async () => {
    const [{ talle }] = await p.conexion.consultar<{ talle: string }>('select id as talle from tienda.talles where prenda_id = $1 limit 1', [prenda.id]) as [{ talle: string }];
    const antes = await p.conexion.consultar('select (select count(*) from tienda.pedidos) as pedidos, (select count(*) from tienda.citas) as citas');
    for (const [r, d] of [['/bolsa', { accion: 'sumar', talle }], [`/prendas/${prenda.slug}`, { talle }], ['/compra', { nombre: 'Carla Prueba', mail: 'carla@prueba.test', telefono: '3815550000', entrega: 'retiro', pago: 'transferencia' }], ['/cita', { nombre: 'Carla Prueba', telefono: '3815550000' }]] as const) {
      const e = await mandar(p, r, d);
      expect([r, e.estado, e.cabeceras.location, e.cabeceras['set-cookie']]).toEqual([r, 302, '/pronto', undefined]);
    }
    expect(await p.conexion.consultar('select (select count(*) from tienda.pedidos) as pedidos, (select count(*) from tienda.citas) as citas')).toEqual(antes);
  });

  it('el equipo la ve, y una clienta con cuenta no', async () => {
    const equipo = await entrar(p, 'equipo'), clienta = await entrar(p, 'clienta');
    expect(equipo.cabeceras['set-cookie']!.every((g) => /; Secure/.test(g) && /; HttpOnly/i.test(g))).toBe(true);
    const suya = await pedir(p, '/', { cabeceras: { Cookie: galletas(equipo) } });
    expect([suya.estado, suya.texto.includes('Cerrada al público')]).toEqual([200, true]);
    // Con la cámara del teléfono, la etiqueta la lleva a vender esa prenda.
    expect((await pedir(p, `/e/${prenda.codigo}`, { cabeceras: { Cookie: galletas(equipo) } })).cabeceras.location).toBe(`/panel/vender?sumar=${prenda.codigo}`);
    expect((await pedir(p, '/', { cabeceras: { Cookie: galletas(clienta) } })).cabeceras.location).toBe('/pronto');
    expect((await pedir(p, '/panel', { cabeceras: { Cookie: galletas(clienta) } })).estado).toBe(403);
  });

  it('se abre y se cierra desde Ajustes, en el momento', async () => {
    const Cookie = galletas(await entrar(p, 'equipo'));
    const abrir = await mandar(p, '/panel/ajustes', { accion: 'abrir' }, { Cookie });
    expect([abrir.estado, p.anotado()]).toEqual([200, '']);
    const abierta = await pedir(p, '/prendas');
    expect([abierta.estado, abierta.texto.includes(prenda.nombre)]).toEqual([200, true]);
    expect((await pedir(p, '/pronto')).cabeceras.location).toBe('/');
    expect((await mandar(p, '/panel/ajustes', { accion: 'cerrar' }, { Cookie })).estado).toBe(200);
    expect((await pedir(p, '/prendas')).cabeceras.location).toBe('/pronto');
    // Sin permiso, ni una cosa ni la otra.
    expect((await mandar(p, '/panel/ajustes', { accion: 'abrir' })).cabeceras.location).toMatch(/^\/cuenta\/entrar/);
    expect((await pedir(p, '/prendas')).estado).toBe(302);
  });
});

describe('las direcciones y las cabeceras', () => {
  it('tiene una sola dirección: por la de cada versión no se entra', async () => {
    for (const [ruta, a] of [['/prendas?color=rosa', '/prendas?color=rosa'], ['//malo.test/x', '/'], ['/%2F/malo.test', '/%2F/malo.test']]) {
      const e = await pedir(p, ruta!, { cabeceras: { Host: 'froda-tienda-abc123.vercel.app' } });
      expect([e.estado, e.cabeceras.location]).toEqual([308, `https://${p.direccion}${a}`]);
    }
    expect((await pedir(p, '/cuenta/entrar', { metodo: 'POST', cabeceras: { Host: 'malo.test', Origin: 'https://malo.test' }, cuerpo: 'mail=x' })).estado).toBe(421);
  });

  it('las páginas van con sus cabeceras y no quedan guardadas en ningún lado', async () => {
    for (const r of ['/pronto', '/cuenta/entrar', '/', '/panel']) {
      const { cabeceras: c } = await pedir(p, r);
      expect(c).toMatchObject({ 'strict-transport-security': 'max-age=63072000; includeSubDomains', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin' });
      expect(c['cache-control']).toMatch(/^(private|no-store)/);
      expect(Object.keys(c).filter((k) => /^(server|x-powered-by|cdn-cache-control|vercel-cdn-cache-control)$/.test(k))).toEqual([]);
    }
    expect((await pedir(p, '/pronto')).cabeceras['content-security-policy']).toContain("default-src 'none'");
  });

  it('los archivos con nombre propio duran un año; uno que ya no está no se guarda', async () => {
    const js = readdirSync('.vercel/output/static/assets').find((f) => f.endsWith('.js'))!;
    expect((await pedir(p, `/assets/${js}`)).cabeceras).toMatchObject({ 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
    expect((await pedir(p, '/icono.svg')).cabeceras['cache-control']).toBe('public, max-age=3600');
    // Una página que quedó abierta desde la versión anterior pide un archivo que ya no existe.
    const falta = await pedir(p, '/assets/de-otra-version.js');
    expect([falta.estado, falta.cabeceras['cache-control'], falta.texto]).toEqual([404, 'no-store', 'No está']);
  });

  it('de dónde viene cada visita lo dice Vercel, y no quien entra', async () => {
    const huellas = () => p.conexion.consultar<{ clave: string }>('select distinct clave from tienda.intentos order by clave').then((l) => l.map((x) => x.clave));
    const probar = (mas: Record<string, string>) => mandar(p, '/cuenta/entrar', { mail: 'nadie@prueba.test', clave: 'una-clave-inventada' }, { 'x-prueba-desde': '181.10.20.30', ...mas });
    await probar({}); const una = await huellas();
    for (const mas of [{ 'x-forwarded-for': '1.2.3.4' }, { 'x-real-ip': '1.2.3.4' }, { 'x-conexion': '1.2.3.4' }, { forwarded: 'for=1.2.3.4' }, { 'X-Vercel-Forwarded-For': '1.2.3.4' }]) await probar(mas as unknown as Record<string, string>);
    expect(await huellas()).toEqual(una);
    await probar({ 'x-prueba-desde': '181.10.99.30' });
    const otras = (await huellas()).filter((x) => !una.includes(x));
    expect(otras.length).toBeGreaterThan(0);
    expect(JSON.stringify([una, otras])).not.toMatch(/181\.10|nadie@prueba/); // Se guarda una huella, no la dirección.
  });

  it('lo que manda un formulario tiene un tope', async () => {
    const e = await pedir(p, '/arrepentimiento', { metodo: 'POST', cabeceras: { Origin: p.url, 'Content-Type': 'application/x-www-form-urlencoded' }, cuerpo: Buffer.alloc(4_420_000, 97) });
    expect(e.estado).toBe(413);
  });

  it('las fotos salen del depósito privado y quedan en la red de Vercel', async () => {
    const e = await pedir(p, `/fotos/${prenda.foto}`);
    expect([e.estado, e.bytes.subarray(8, 12).toString()]).toEqual([200, 'WEBP']);
    expect(e.cabeceras).toMatchObject({ 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable', 'vercel-cdn-cache-control': 'max-age=31536000' });
    expect(e.cabeceras['set-cookie']).toBeUndefined();
    const no = await pedir(p, `/fotos/${'a'.repeat(32)}-320.webp`);
    expect([no.estado, no.cabeceras['cache-control'], no.cabeceras['vercel-cdn-cache-control']]).toEqual([404, 'no-store', undefined]);
    // Con algo agregado atrás sería otra dirección para la red de Vercel, y cada una bajaría la foto de nuevo del depósito.
    const conAgregado = await pedir(p, `/fotos/${prenda.foto}?x=1`);
    expect([conAgregado.estado, conAgregado.cabeceras['vercel-cdn-cache-control']]).toEqual([404, undefined]);
    expect((await pedir(p, '/fotos/..%2F..%2Fpackage.json')).estado).toBe(404);
  });
});

describe('RNF14 · la tarea de todas las noches', () => {
  it('la corre solo Vercel, con su clave', async () => {
    for (const cabeceras of [{}, { authorization: 'Bearer ' }, { authorization: 'Bearer undefined' }, { authorization: `Bearer ${p.claveDeTareas}x` }, { authorization: p.claveDeTareas }]) expect((await pedir(p, '/tareas/del-dia', { cabeceras: cabeceras as Record<string, string> })).estado).toBe(404);
    expect(p.copias.guardadas.size).toBe(0);
  });

  it('guarda la copia en otro servicio, y con ella se arma la tienda de nuevo', async () => {
    const e = await tareaDelDia();
    expect([e.estado, e.texto]).toEqual([200, 'Hecho.']);
    const [nombre, { bytes }] = [...p.copias.guardadas][0]!;
    expect(nombre).toMatch(/^copias\/froda-\d{4}-\d\d-\d\d-\d{6}\.json\.gz$/);
    const copia = JSON.parse(gunzipSync(bytes).toString()) as Copia;
    expect(JSON.stringify(copia)).not.toContain('"clave":"$'); expect(copia.tablas.prendas!.length).toBe((await p.conexion.consultar('select 1 from tienda.prendas')).length);
    const servidor = await levantar();
    try {
      const { duena } = await crearVacia(servidor), otra = abrirBaseEnLinea(duena);
      try { expect((await restaurar(otra.conexion, copia)).entraron.prendas).toBe(copia.tablas.prendas!.length); } finally { await otra.cerrar(); }
    } finally { await servidor.apagar(); }
    const [{ hace }] = await p.conexion.consultar<{ hace: number }>('select extract(epoch from now() - ultima_copia)::integer as hace from tienda.ajustes') as [{ hace: number }];
    expect(hace).toBeLessThan(60);
  }, 60_000);

  it('si falla lo otro que se hace cada noche, la copia se guarda igual y Vercel se entera', async () => {
    const [antes] = [p.copias.guardadas.size, await p.conexion.consultar('update tienda.ajustes set ultima_copia = null')];
    await con('alter function tienda.liberar_vencidas(jsonb) rename to no_esta', 'alter function tienda.no_esta(jsonb) rename to liberar_vencidas', async () => expect((await tareaDelDia()).estado).toBe(500));
    expect(p.copias.guardadas.size).toBe(antes + 1);
    expect(await p.conexion.consultar('select ultima_copia is not null as hay from tienda.ajustes')).toEqual([{ hay: true }]);
    expect(p.anotado()).toContain('La copia se guardó, pero falló el mantenimiento.');
    await p.terminar(); p.olvidar(); await p.conexion.consultar('delete from tienda.fallas');
  });

  it('se vuelve a una copia con el sitio andando: sigue contestando, y se entra con la contraseña de siempre', async () => {
    const Cookie = galletas(await entrar(p, 'equipo'));
    const copia = JSON.parse(JSON.stringify(await crearBase(p.conexion).llamar('copia', {}, 'servidor'))) as Copia;
    await p.conexion.consultar(`update tienda.prendas set nombre = 'Cambiada por error' where id = $1`, [prenda.id]);
    expect((await restaurar(p.conexion, copia, { reemplazar: true })).apartado).toMatch(/^antes_\d{14}$/);
    // Lo que estaba abierto se cerró: se entra de nuevo.
    expect((await pedir(p, '/panel', { cabeceras: { Cookie } })).cabeceras.location).toMatch(/^\/cuenta\/entrar/);
    const ficha = await pedir(p, `/prendas/${prenda.slug}`, { cabeceras: { Cookie: galletas(await entrar(p, 'equipo')) } });
    expect([ficha.estado, ficha.texto.includes(prenda.nombre), ficha.texto.includes('Cambiada por error')]).toEqual([200, true, false]);
    // Lo que había quedó al lado, con datos de clientas: la revisión lo recuerda hasta que se borra.
    expect((await revisar(p.conexion, lugar())).mal).toEqual([expect.stringContaining('Quedó apartado lo que había antes de recuperar una copia')]);
    expect(await apartado(p.conexion, true)).toMatch(/^Se borró lo que estaba apartado/);
    expect((await revisar(p.conexion, lugar())).mal).toEqual([]);
  });
});

describe('la revisión que se corre después de cada publicación', () => {
  it('reconoce a la tienda, y no la confunde con el sitio de otra persona', async () => {
    expect([await esLaTienda(p.url), await esLaTienda(await otroSitio('<title>FRODA</title>')), await esLaTienda('http://127.0.0.1:1')]).toEqual([true, false, false]);
  });

  it('cerrada o abierta, está todo bien', async () => {
    const cerrada = await revisar(p.conexion, lugar());
    expect(cerrada.mal).toEqual([]); expect(cerrada.bien).toContain('Cerrada al público: de afuera se ve solo la tapa.'); expect(cerrada.bien).toContain('Las fotos se ven.');
    await con('update tienda.ajustes set abierta = true', 'update tienda.ajustes set abierta = false', async () => { const r = await revisar(p.conexion, lugar()); expect([r.mal, r.bien.includes('Abierta al público: las páginas contestan.')]).toEqual([[], true]); });
  });

  it('dice qué está mal, y no cambia nada', async () => {
    const mal = async () => (await revisar(p.conexion, lugar())).mal;
    await con(`insert into interno.migraciones (nombre, huella) values ('0000_otra.sql', 'x')`, `delete from interno.migraciones where nombre = '0000_otra.sql'`, async () => expect(await mal()).toEqual([expect.stringContaining('se armó con otra versión de la tienda (0000_otra.sql)')]));
    const [{ huella }] = await p.conexion.consultar<{ huella: string }>(`delete from interno.migraciones where nombre = '0007_copia.sql' returning huella`) as [{ huella: string }];
    try { expect(await mal()).toEqual(['A la base le falta: 0007_copia.sql.']); } finally { await p.conexion.consultar(`insert into interno.migraciones (nombre, huella) values ('0007_copia.sql', $1)`, [huella]); }
    await con(`update tienda.ajustes set ultima_copia = now() - interval '4 days'`, 'update tienda.ajustes set ultima_copia = now()', async () => expect(await mal()).toEqual(['Hace más de tres días que no se guarda una copia de seguridad.']));
    await con('update tienda.ajustes set ultima_copia = null', 'update tienda.ajustes set ultima_copia = now()', async () => expect(await mal()).toEqual(['Todavía no hay ninguna copia de seguridad.']));
    await con(`insert into tienda.fallas (dia, donde, que, veces, ultima) values (tienda.hoy(), '/x', 'y', 3, now())`, 'delete from tienda.fallas', async () => expect(await mal()).toEqual(['Desde ayer quedaron anotadas 3 fallas. Se leen con: npm run publicar:base -- fallas']));
    // Si en la base dice que está cerrada y el sitio muestra algo, es una versión vieja o algo se rompió.
    const [{ slug }] = await p.conexion.consultar<{ slug: string }>(`select slug from tienda.prendas limit 1`) as [{ slug: string }];
    const abierto = await revisar(p.conexion, { ...lugar(), sitio: await otroSitio(slug) });
    expect(abierto.mal.join('\n')).toMatch(/se ve algo más que la tapa[\s\S]*El panel contestó 200[\s\S]*le contestó 200 a cualquiera[\s\S]*sin strict-transport-security/);
  });
});

describe('cuando algo de afuera no anda', () => {
  it('sin el depósito de fotos, la tienda sigue: falta la foto y nada más', async () => {
    p.fotos.roto = true;
    try {
      const e = await pedir(p, `/fotos/${prenda.foto}`);
      expect([e.estado, e.cabeceras['vercel-cdn-cache-control']]).toEqual([500, undefined]); expect(e.cabeceras['cache-control']).not.toContain('immutable');
      expect((await pedir(p, '/pronto')).estado).toBe(200);
    } finally { p.fotos.roto = false; }
    expect(p.anotado()).toContain('el depósito contestó 503'); p.olvidar(); await p.terminar();
    // Vercel borra lo que se escribe en su consola a la hora: queda en la base, sin decir de quién era el pedido.
    const [f] = await p.conexion.consultar<{ donde: string; que: string; veces: number }>('select donde, que, veces from tienda.fallas');
    expect(f).toMatchObject({ donde: `/fotos/${prenda.foto}`, veces: 1 }); expect(f!.que).toMatch(/^Error: No se pudo leer la foto: el depósito contestó 503 · at /);
    expect((await pedir(p, `/fotos/${prenda.foto}`)).estado).toBe(200);
  });

  it('si no se pudo guardar la copia, no queda anotada como hecha y se avisa a Vercel', async () => {
    const ultima = () => p.conexion.consultar('select ultima_copia from tienda.ajustes');
    const antes = await ultima(); p.copias.roto = true;
    try { expect((await tareaDelDia()).estado).toBe(500); } finally { p.copias.roto = false; }
    expect(await ultima()).toEqual(antes);
    expect(p.anotado()).toContain('/tareas/del-dia'); p.olvidar();
  });

  it('sin la base contesta algo que se entiende, y no muestra ni anota la contraseña', async () => {
    const sola = await abrirPublicada({ extra: { TIENDA_BASE: 'postgresql://tienda_web:clave-secreta-de-la-base@127.0.0.1:1/froda' } });
    try {
      const e = await pedir(sola, '/pronto');
      expect(e.estado).toBeGreaterThanOrEqual(500); expect(e.cabeceras['cache-control']).not.toMatch(/public|max-age=[1-9]/);
      for (const x of [e.texto, sola.anotado()]) expect(x).not.toMatch(/clave-secreta|tienda_web/);
      expect(e.texto).not.toMatch(/ECONNREFUSED|at .*\.mjs/); expect(e.texto).toMatch(/Probá de nuevo|Algo/);
      expect((await pedir(sola, '/icono.svg')).estado).toBe(200);
    } finally { await sola.cerrar(); }
  });

  it('si no se sabe cuál es su dirección no se arma, y sigue andando la versión anterior', async () => {
    const { VERCEL_PROJECT_PRODUCTION_URL: _, TIENDA_DIRECCION: __, ...env } = process.env;
    const dice = await new Promise<string>((si) => { execFile(process.execPath, ['publicar/armar.mjs'], { env: { ...env, VERCEL: '1', TIENDA_BASE: 'postgresql://nadie@127.0.0.1:1/x' } }, (e, sale, error) => si(`${e?.code} ${sale}${error}`)); });
    expect(dice).toMatch(/^1 Falta la dirección de la tienda\. /);
    expect(existsSync('.vercel/output/functions/tienda.func/index.mjs')).toBe(true);
  });

  it('vence las reservas después de contestar, sin hacer esperar a la visita', async () => {
    // Y con la dirección que se le anotó, por si Vercel no la dice.
    const puerto = await puertoLibre();
    const otra = await abrirPublicada({ puerto, extra: { VERCEL_PROJECT_PRODUCTION_URL: '', TIENDA_DIRECCION: `localhost:${puerto}` } });
    try {
      const m = await mundo({ conexion: otra.conexion, web: otra.conexion, cerrar: async () => {} });
      const { talles } = await m.prenda();
      await otra.conexion.consultar(`select set_config('tienda.ahora', $1, false)`, [new Date(Date.now() - 3 * 3_600_000).toISOString()]);
      const { codigo } = await crearBase({ consultar: otra.conexion.consultar, transaccion: (t) => otra.conexion.transaccion(async (c) => { await c.consultar(`select set_config('tienda.ahora', $1, true)`, [new Date(Date.now() - 3 * 3_600_000).toISOString()]); return t(c); }) }).llamar<{ codigo: string }>('crear_pedido', compra(talles), 'servidor');
      const estado = async () => (await otra.conexion.consultar<{ estado: string }>('select estado from tienda.pedidos where codigo = $1', [codigo]))[0]!.estado;
      expect(await estado()).toBe('reservado');
      expect((await pedir(otra, '/pronto')).estado).toBe(200); await otra.terminar();
      expect(await estado()).toBe('vencido');
      expect(otra.anotado()).toBe('');
    } finally { await otra.cerrar(); }
  });
});
