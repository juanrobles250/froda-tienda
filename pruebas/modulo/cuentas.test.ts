import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compra, motivo, mundoLocal, type Mundo } from './preparar.ts';
import { cifrar, huellaDe, identidadDe, nuevoCodigo } from '../../app/infraestructura/identidad.server.ts';
import { correoEnMemoria } from '../../app/infraestructura/disco.server.ts';
import type { Identidad } from '../../app/aplicacion/puertos.ts';

let m: Mundo, yo: Identidad;
const correo = correoEnMemoria();
const enlace = (r: string) => `http://x/cuenta/${r}`;
const ultimo = () => correo.bandeja()[0]!.boton!.url.split('/').at(-1)!;
const [CLAVE, OTRA] = ['una clave de prueba', 'otra clave distinta'];
beforeAll(async () => { m = await mundoLocal(); yo = identidadDe(m.web, correo); });
afterAll(() => m.cerrar());

const alta = async (mail: string, clave = CLAVE) => { await yo.registrar(mail, enlace); return (await yo.elegirClave(ultimo(), clave))!; };
const vencer = () => m.conexion.consultar(`update cuentas.enlaces set vence_en = now() - interval '1 second'`);

describe('R4 · cuenta', () => {
  it('crear, elegir la contraseña desde el mail, entrar y salir', async () => {
    await yo.registrar(' Ana@Prueba.test ', enlace);
    expect(correo.bandeja()[0]).toMatchObject({ para: 'ana@prueba.test', asunto: 'Terminá de crear tu cuenta en FRODA' });
    expect(correo.bandeja()[0]!.boton!.url).toMatch(/^http:\/\/x\/cuenta\/clave\/[\w-]+$/);
    expect(await yo.ingresar('ana@prueba.test', '')).toBeNull();
    expect(await yo.ingresar('ana@prueba.test', CLAVE)).toBeNull();
    const primera = await yo.elegirClave(ultimo(), CLAVE);
    expect(await yo.quien(primera!)).toMatchObject({ mail: 'ana@prueba.test' }); // Queda adentro: no la vuelve a escribir.
    const s = (await yo.ingresar('ANA@prueba.test', CLAVE))!;
    expect(await yo.quien(s)).toMatchObject({ mail: 'ana@prueba.test' });
    await yo.salir(s);
    expect(await yo.quien(s)).toBeNull();
  });

  it('si otra persona pide una cuenta con mi mail, no consigue nada: la contraseña se elige con el enlace, y me llega a mí', async () => {
    await yo.registrar('dani@prueba.test', enlace); // Lo pide la intrusa. No hay dónde poner una contraseña.
    expect(await yo.ingresar('dani@prueba.test', CLAVE)).toBeNull();
    // Tampoco la deja lista para entrar al panel: aunque el equipo sume ese mail, sin el enlace nadie puede ponerle una contraseña.
    const sumada = await m.base.llamar<{ id: string }>('guardar_persona', { mail: 'dani@prueba.test', nombre: 'Dani', rol: 'administradora' }, m.duena);
    expect(sumada).toMatchObject({ entra: false });
    expect(await yo.ingresar('dani@prueba.test', CLAVE)).toBeNull();
    const mia = await yo.elegirClave(ultimo(), OTRA);
    expect(await yo.quien(mia!)).toMatchObject({ mail: 'dani@prueba.test' });
    await m.base.llamar('sacar_persona', { id: sumada.id }, m.duena);
  });

  it('no dice si un mail tiene cuenta: ni al entrar, ni al crear, ni al recuperar', async () => {
    await alta('bea@prueba.test');
    expect(await yo.ingresar('bea@prueba.test', 'equivocada del todo')).toEqual(await yo.ingresar('nadie@prueba.test', CLAVE));
    expect(await yo.registrar('bea@prueba.test', enlace)).toEqual(await yo.registrar('nueva@prueba.test', enlace));
    expect(correo.bandeja()[1]!.asunto).toBe('Ya tenés una cuenta en FRODA');
    expect(await yo.ingresar('bea@prueba.test', CLAVE)).not.toBeNull(); // Que alguien pida crearla otra vez no la cambia.
    expect(await yo.pedirRecupero('nadie@prueba.test', enlace)).toBeUndefined();
  });

  it('tarda parecido exista o no la cuenta', async () => {
    const medir = async (mail: string) => { const t = performance.now(); for (let i = 0; i < 4; i++) await yo.ingresar(mail, 'equivocada del todo'); return performance.now() - t; };
    const [con, sin, sinTerminar] = [await medir('bea@prueba.test'), await medir('nadie@prueba.test'), await medir('nueva@prueba.test')];
    expect(Math.max(con, sin, sinTerminar) / Math.min(con, sin, sinTerminar)).toBeLessThan(2.5);
  });

  it('recuperar cierra las sesiones viejas y el enlace sirve una sola vez', async () => {
    const vieja = await alta('caro@prueba.test');
    await yo.pedirRecupero('caro@prueba.test', enlace);
    const codigo = ultimo();
    const nueva = await yo.elegirClave(codigo, OTRA);
    expect(await yo.quien(nueva!)).toMatchObject({ mail: 'caro@prueba.test' });
    expect(await yo.quien(vieja)).toBeNull();
    expect(await yo.elegirClave(codigo, CLAVE)).toBeNull();
    expect(await yo.ingresar('caro@prueba.test', CLAVE)).toBeNull();
  });

  it('que otra persona pida un enlace con mi mail no me anula el que me llegó; cuando uso uno, los demás no sirven más', async () => {
    await alta('lola@prueba.test');
    await yo.pedirRecupero('lola@prueba.test', enlace); const mio = ultimo();
    await yo.pedirRecupero('lola@prueba.test', enlace); await yo.registrar('lola@prueba.test', enlace); const otro = ultimo();
    expect(await yo.elegirClave(mio, OTRA)).not.toBeNull();
    expect(await yo.elegirClave(otro, CLAVE)).toBeNull();
    expect(await yo.ingresar('lola@prueba.test', OTRA)).not.toBeNull();
  });

  it('un enlace vencido no sirve, y se puede pedir otro', async () => {
    await yo.registrar('eva@prueba.test', enlace);
    const codigo = ultimo(); await vencer();
    expect(await yo.elegirClave(codigo, OTRA)).toBeNull();
    await yo.pedirRecupero('eva@prueba.test', enlace);
    expect(await yo.elegirClave(ultimo(), OTRA)).not.toBeNull();
  });

  it('con un enlace que no sirve no se cifra nada: cifrar cuesta mucho, y cualquiera podría tener ocupada la tienda', async () => {
    const tarda = async (que: () => Promise<unknown>) => { const t = performance.now(); for (let i = 0; i < 6; i++) await que(); return performance.now() - t; };
    await tarda(() => yo.elegirClave(nuevoCodigo(), CLAVE));
    expect(await tarda(() => yo.elegirClave(nuevoCodigo(), CLAVE))).toBeLessThan((await tarda(() => cifrar(CLAVE))) / 2);
  });

  it('el mail de quien la pidió y nunca abrió el enlace no queda guardado', async () => {
    const hay = async (mail: string) => (await m.conexion.consultar('select 1 from cuentas.personas where mail = $1', [mail])).length;
    await yo.registrar('fina@prueba.test', enlace);
    await yo.registrar('gala@prueba.test', enlace);
    const equipo = await m.base.llamar<{ id: string }>('guardar_persona', { mail: 'iris@prueba.test', nombre: 'Iris', rol: 'ventas' }, m.duena);
    await m.conexion.consultar(`update cuentas.personas set creada_en = now() - interval '8 days' where mail <> 'gala@prueba.test'`);
    await vencer(); await m.base.llamar('liberar_vencidas', {}, 'servidor');
    // Quedan la que tiene su cuenta, la que la pidió recién y la que sumó el equipo, aunque todavía no haya entrado.
    expect([await hay('fina@prueba.test'), await hay('bea@prueba.test'), await hay('gala@prueba.test'), await hay('iris@prueba.test')]).toEqual([0, 1, 1, 1]);
    await m.base.llamar('sacar_persona', { id: equipo.id }, m.duena);
  });

  it('ni la contraseña ni la sesión quedan guardadas a la vista', async () => {
    const s = (await yo.ingresar('bea@prueba.test', CLAVE))!;
    await yo.pedirRecupero('bea@prueba.test', enlace);
    const todo = JSON.stringify([await m.conexion.consultar('select * from cuentas.personas'), await m.conexion.consultar('select * from cuentas.sesiones'), await m.conexion.consultar('select * from cuentas.enlaces')]);
    expect(todo).toContain('bea@prueba.test');
    expect(todo).not.toContain(CLAVE); expect(todo).not.toContain(s); expect(todo).not.toContain(ultimo());
  });
});

describe('R43 · el acceso del equipo, sin mails', () => {
  const sumar = (mail: string, rol = 'ventas') => m.base.llamar<{ id: string; entra: boolean }>('guardar_persona', { mail, nombre: 'Prueba', rol }, m.duena);
  const dar = async (id: string, quien = m.duena) => { const codigo = nuevoCodigo(); await m.base.llamar('dar_acceso', { id, huella: huellaDe(codigo) }, quien); return codigo; };
  const enElEquipo = async (id: string) => (await m.base.llamar<{ id: string; entra: boolean }[]>('panel_equipo', {}, m.duena)).find((x) => x.id === id);

  it('quien administra suma a alguien que no tenía cuenta, le pasa el enlace, y con él elige su contraseña y entra', async () => {
    const { id, entra } = await sumar(' Mora@Prueba.test ');
    expect(entra).toBe(false);
    expect(await enElEquipo(id)).toMatchObject({ mail: 'mora@prueba.test', entra: false });
    expect(await yo.ingresar('mora@prueba.test', CLAVE)).toBeNull();
    const codigo = await dar(id);
    const sesion = await yo.elegirClave(codigo, CLAVE);
    expect(await yo.quien(sesion!)).toEqual({ id, mail: 'mora@prueba.test' });
    expect(await enElEquipo(id)).toMatchObject({ entra: true });
    expect(await yo.ingresar('mora@prueba.test', CLAVE)).not.toBeNull();
    expect(await yo.elegirClave(codigo, OTRA)).toBeNull(); // Una sola vez.
  });

  it('usar ese enlace no da el mail por confirmado: no pasó por su casilla', async () => {
    const [p] = await m.conexion.consultar<{ confirmada_en: string | null }>(`select confirmada_en from cuentas.personas where mail = 'mora@prueba.test'`);
    expect(p!.confirmada_en).toBeNull();
    // Lo que alguien compró sin cuenta con ese mail no se le muestra: nadie probó que sea suyo.
    const talles = (await m.prenda()).talles;
    await m.base.llamar('crear_pedido', compra(talles, { mail: 'mora@prueba.test' }), 'servidor');
    const { id } = (await yo.quien((await yo.ingresar('mora@prueba.test', CLAVE))!))!;
    expect(await m.base.llamar('mis_pedidos', {}, { id })).toEqual([]);
  });

  it('un enlace nuevo deja sin efecto el anterior, dura tres días y no toca los que llegaron por mail', async () => {
    await yo.registrar('nora@prueba.test', enlace); const porMail = ultimo();
    const { id } = await sumar('nora@prueba.test');
    const [uno, dos] = [await dar(id), await dar(id)];
    expect(await yo.elegirClave(uno, CLAVE)).toBeNull();
    const [v] = await m.conexion.consultar<{ dias: number }>(`select round(extract(epoch from vence_en - now()) / 86400)::integer as dias from cuentas.enlaces where persona_id = $1 and not por_mail`, [id]);
    expect(v!.dias).toBe(3);
    expect((await m.conexion.consultar('select 1 from cuentas.enlaces where huella = $1', [huellaDe(porMail)])).length).toBe(1);
    expect(await yo.elegirClave(dos, CLAVE)).not.toBeNull();
    expect(await yo.elegirClave(porMail, OTRA)).toBeNull(); // Ya eligió: los demás no sirven más.
  });

  it('sirve también para quien se olvidó la contraseña, y cierra lo que tenía abierto', async () => {
    const { id } = await sumar('mora@prueba.test');
    const vieja = (await yo.ingresar('mora@prueba.test', CLAVE))!;
    expect(await yo.elegirClave(await dar(id), OTRA)).not.toBeNull();
    expect([await yo.quien(vieja), await yo.ingresar('mora@prueba.test', CLAVE)]).toEqual([null, null]);
  });

  it('sacar a alguien le cierra lo que tenía abierto y anula su enlace: si después vuelve, no entra nadie con lo de antes', async () => {
    const { id } = await sumar('olga@prueba.test');
    const abierta = (await yo.elegirClave(await dar(id), CLAVE))!, sinUsar = await dar(id);
    expect([await yo.quien(abierta), await yo.deQuien(sinUsar)]).toEqual([{ id, mail: 'olga@prueba.test' }, 'olga@prueba.test']);
    await m.base.llamar('sacar_persona', { id }, m.duena);
    const nada = async () => [await yo.quien(abierta), await yo.deQuien(sinUsar), await yo.elegirClave(sinUsar, OTRA)];
    expect(await nada()).toEqual([null, null, null]);
    expect((await sumar('olga@prueba.test')).id).toBe(id);
    expect(await nada()).toEqual([null, null, null]);
    // La cuenta sigue siendo suya: con su contraseña entra.
    expect(await yo.ingresar('olga@prueba.test', CLAVE)).not.toBeNull();
    await m.base.llamar('sacar_persona', { id }, m.duena);
  });

  it('a un mail que anotó el equipo y nadie confirmó no se le manda nada: si está mal escrito, es la casilla de otra persona, y con ese enlace entraría al panel', async () => {
    const mail = 'mal-escrito@prueba.test', mandados = () => correo.bandeja().filter((c) => c.para === mail).length;
    const pedir = async () => [await yo.registrar(mail, enlace), await yo.pedirRecupero(mail, enlace)];
    const { id } = await sumar(mail);
    expect([await pedir(), mandados()]).toEqual([[undefined, undefined], 0]);
    await yo.elegirClave(await dar(id), CLAVE); // Quien trabaja entra igual, con el enlace que le pasaron en mano.
    expect([await pedir(), mandados()]).toEqual([[undefined, undefined], 0]);
    // Fuera del equipo es un mail cualquiera, y quien lo tiene puede hacerse su cuenta.
    await m.base.llamar('sacar_persona', { id }, m.duena);
    await yo.registrar(mail, enlace);
    expect(mandados()).toBe(1);
    await yo.elegirClave(ultimo(), OTRA);
    // Ya lo confirmó: aunque el equipo la sume, sigue pudiendo recuperar su contraseña.
    await sumar(mail); await yo.pedirRecupero(mail, enlace);
    expect(mandados()).toBe(2);
    await m.base.llamar('sacar_persona', { id }, m.duena);
  });

  it('quien todavía no eligió su contraseña no cuenta como la que queda administrando', async () => {
    const otra = await sumar('pia@prueba.test', 'administradora');
    const irme = () => motivo(m.base.llamar('guardar_persona', { id: m.duena.id, nombre: 'Equipo', rol: 'ventas' }, m.duena));
    expect([await irme(), await motivo(m.base.llamar('sacar_persona', { id: m.duena.id }, m.duena))]).toEqual(['ultima_administradora', 'ultima_administradora']);
    await yo.elegirClave(await dar(otra.id), CLAVE);
    expect(await irme()).toBe('ok');
    await m.base.llamar('guardar_persona', { id: m.duena.id, nombre: 'Equipo', rol: 'administradora' }, otra);
    await m.base.llamar('sacar_persona', { id: otra.id }, m.duena);
  });

  it('lo da solo quien administra, y solo para alguien del equipo', async () => {
    const vende = await sumar('mora@prueba.test');
    const clienta = await m.persona();
    expect(await motivo(dar(m.duena.id, { id: vende.id }))).toBe('solo_administradora');
    expect(await motivo(dar(m.duena.id, clienta))).toBe('sin_permiso');
    expect(await motivo(dar(clienta.id))).toBe('no_existe');
    expect(await motivo(m.base.llamar('dar_acceso', { id: vende.id, huella: 'cualquiera' }, m.duena))).toContain('Falta la huella');
    expect(await motivo(m.base.llamar('guardar_persona', { mail: 'sin arroba', nombre: 'Nadie', rol: 'ventas' }, m.duena))).toBe('mail_invalido');
    const [r] = await m.conexion.consultar<{ quien: string; sobre: string; datos: unknown }>(`select quien, sobre, datos from tienda.registro where que = 'enlace para entrar' order by id desc limit 1`);
    expect(r).toEqual({ quien: m.duena.id, sobre: expect.any(String), datos: null }); // Queda quién lo dio y a quién; el enlace no.
  });

  it('R42 · la tienda la abre y la cierra solo quien administra, queda anotado, y no toca los ajustes que otra tenga a medio escribir', async () => {
    const vende = await sumar('mora@prueba.test');
    const publica = async () => (await m.base.llamar<{ abierta: boolean }>('ajustes_publicos')).abierta;
    const version = async () => (await m.base.llamar<{ version: string }>('panel_ajustes', {}, m.duena)).version;
    const antes = [await publica(), await version()];
    for (const quien of [vende, await m.persona(), 'publica', 'servidor'] as const) expect(await motivo(m.base.llamar('abrir_tienda', { abierta: true }, quien))).not.toBe('ok');
    expect(await publica()).toBe(antes[0]);
    for (const abierta of [true, false, true]) { await m.base.llamar('abrir_tienda', { abierta }, m.duena); expect(await publica()).toBe(abierta); }
    expect(await version()).toBe(antes[1]);
    expect(await m.conexion.consultar(`select que, quien from tienda.registro where que like 'tienda %' order by id`)).toEqual(['abierta', 'cerrada', 'abierta'].map((x) => ({ que: `tienda ${x} al público`, quien: m.duena.id })));
    await m.base.llamar('abrir_tienda', { abierta: antes[0] }, m.duena);
  });

  it('sin un servicio de mails no se registra nadie ni se manda nada', async () => {
    const sinMails = identidadDe(m.web, null);
    await expect(sinMails.registrar('ines@prueba.test', enlace)).rejects.toThrow('No hay un servicio de mails');
    await expect(sinMails.pedirRecupero('mora@prueba.test', enlace)).rejects.toThrow('No hay un servicio de mails');
    expect((await m.conexion.consultar(`select 1 from cuentas.personas where mail = 'ines@prueba.test'`)).length).toBe(0);
    expect(await sinMails.ingresar('mora@prueba.test', OTRA)).not.toBeNull();
  });
});
