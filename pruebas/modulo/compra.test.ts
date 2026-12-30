import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mundoLocal, type Mundo } from './preparar.ts';
import { confirmarPedido, type FormularioCompra } from '../../app/aplicacion/confirmar-pedido.ts';
import { mandarAvisos } from '../../app/aplicacion/cartas.ts';
import { medir } from '../../app/aplicacion/archivo-de-foto.ts';
import { recibirFoto } from '../../app/aplicacion/recibir-foto.ts';
import { avisosDe, inventarioDe, pedidosDe, tiendaDe } from '../../app/infraestructura/almacen-sql.server.ts';
import { panelDe } from '../../app/infraestructura/panel-sql.server.ts';
import { correoEnMemoria, fotosEnDisco } from '../../app/infraestructura/disco.server.ts';
import { disponibilidad, faltaParaPublicar } from '../../app/dominio/prenda.ts';

let m: Mundo;
const carpeta = mkdtempSync(join(tmpdir(), 'froda-fotos-'));
beforeAll(async () => { m = await mundoLocal(); });
afterAll(async () => { await m.cerrar(); rmSync(carpeta, { recursive: true, force: true }); });
const nadie = { clienta: null, conexion: randomUUID() };
const form = (f: Partial<FormularioCompra> = {}): FormularioCompra => ({ intento: randomUUID(), nombre: 'Carla Prueba', mail: `${randomUUID()}@prueba.test`, telefono: `381${Math.floor(1e6 + Math.random() * 8e6)}`,
  entrega: 'retiro', zona: '', pago: 'transferencia', totalVisto: 4_500_000, direccion: { calle: '', piso: '', localidad: '', provincia: '', codigoPostal: '', indicaciones: '' }, ...f });
const confirmar = (f: FormularioCompra, bolsa: string[]) => confirmarPedido({ tienda: tiendaDe(m.base), pedidos: pedidosDe(m.base), inventario: inventarioDe(m.base) }, f, bolsa, nadie);

describe('R3 · confirmar la compra', () => {
  it('con todo bien devuelve el pedido', async () => {
    const r = await confirmar(form(), (await m.prenda()).talles);
    expect(r).toMatchObject({ tipo: 'listo', codigo: expect.stringMatching(/^[0-9a-f]{32}$/) });
  });
  it('marca cada campo que falta, con un texto para la clienta', async () => {
    expect(await confirmar(form({ nombre: '', mail: 'x', telefono: '', entrega: '', pago: '' }), [])).toEqual({ tipo: 'errores', errores: {
      nombre: expect.any(String), mail: expect.any(String), telefono: expect.any(String), entrega: expect.any(String), pago: expect.any(String) } });
    const r = await confirmar(form({ entrega: 'coordinar' }), []) as { errores: object };
    expect(Object.keys(r.errores)).toEqual(['calle', 'localidad', 'provincia']);
    expect(await confirmar(form({ entrega: 'coordinar', pago: 'efectivo', direccion: { calle: 'a 1', localidad: 'b', provincia: 'Salta', piso: '', codigoPostal: '', indicaciones: '' } }), [])).toMatchObject({ errores: { pago: expect.any(String) } });
  });
  it('si se reservó mientras compraba, dice cuál sacar y deja lo demás', async () => {
    const [a, b] = [await m.prenda(), await m.prenda()];
    await confirmar(form(), a.talles);
    expect(await confirmar(form({ totalVisto: 9_000_000 }), [...a.talles, ...b.talles])).toEqual({ tipo: 'aviso', sacar: a.talles, aviso: 'Vestido de prueba se acaba de reservar. La sacamos de tu bolsa. Lo demás sigue igual.' });
    expect(await confirmar(form(), a.talles)).toEqual({ tipo: 'aviso', sacar: a.talles, aviso: 'Vestido de prueba se acaba de reservar.' });
  });
  it('si cambió el precio, muestra el nuevo antes de confirmar', async () => {
    const r = await confirmar(form({ totalVisto: 1 }), (await m.prenda()).talles) as { aviso: string };
    expect(r.aviso.replace('\u00A0', ' ')).toContain('$ 45.000');
  });
  it('un intento inventado no rompe nada', async () => expect(await confirmar(form({ intento: "x' or 1=1" }), (await m.prenda()).talles)).toMatchObject({ tipo: 'aviso' }));
});

describe('R15 · mails', () => {
  it('manda los pendientes una vez, con número y enlace, sin dirección ni teléfono', async () => {
    const [avisos, correo] = [avisosDe(m.base), correoEnMemoria()];
    const ajustes = await tiendaDe(m.base).ajustes();
    const n = await mandarAvisos({ avisos, correo }, ajustes, 'http://sitio', Date.now());
    expect(n).toBeGreaterThan(0);
    expect(await mandarAvisos({ avisos, correo }, ajustes, 'http://sitio', Date.now())).toBe(0);
    const c = correo.bandeja()[0]!;
    expect(c.titulo).toBe('Hola, Carla.'); expect(c.asunto).toMatch(/^Tu pedido \d+$/); expect(c.boton!.url).toMatch(/^http:\/\/sitio\/pedido\/[0-9a-f]{32}$/);
    expect(JSON.stringify(c.parrafos)).not.toMatch(/381\d{6}/);
    expect(JSON.stringify(correo.bandeja())).not.toMatch(/…|\.\.\.|\p{Extended_Pictographic}/u);
  });
  it('si uno falla, los demás salen y ese se reintenta', async () => {
    for (let i = 0; i < 3; i++) await confirmar(form(), (await m.prenda()).talles);
    const correo = correoEnMemoria(); let n = 0;
    const falla = { enviar: async (c: Parameters<typeof correo.enviar>[0]) => { if (n++ === 1) throw new Error('caído'); await correo.enviar(c); } };
    const ajustes = await tiendaDe(m.base).ajustes();
    expect(await mandarAvisos({ avisos: avisosDe(m.base), correo: falla }, ajustes, '', Date.now())).toBe(2);
    expect(await mandarAvisos({ avisos: avisosDe(m.base), correo }, ajustes, '', Date.now())).toBe(0);
    await m.hora(new Date(Date.now() + 3 * 60_000));
    expect(await mandarAvisos({ avisos: avisosDe(m.base), correo }, ajustes, '', Date.now())).toBe(1);
    await m.hora(null);
  });
});

describe('RNF6 · recibir fotos', () => {
  const panel = () => panelDe(m.base, m.duena.id);
  const imagen = (ancho: number, alto = Math.round(ancho * 1.25)) => sharp({ create: { width: ancho, height: alto, channels: 3, background: '#6E1F36' } });
  const conDatos = async (ancho: number, tipo: 'jpeg' | 'webp') => new Uint8Array(await imagen(ancho).withExif({ IFD0: { Copyright: 'SECRETO-EXIF' }, IFD3: { GPSLatitude: '26/1 49/1 0/1', GPSLatitudeRef: 'S' } }).withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/">SECRETO-XMP</x:xmpmeta>')[tipo]().toBuffer());
  const previaDe = async (archivos: Uint8Array[]) => { const m = Math.max(0, ...archivos.map((a) => medir(a)?.ancho ?? 0)); return m ? conDatos(m, 'jpeg') : new Uint8Array(); };
  const recibir = async (archivos: Uint8Array[], prenda?: string) => recibirFoto({ panel: panel(), fotos: fotosEnDisco(carpeta) }, prenda ?? (await m.prenda({ publicar: false })).id, randomUUID().replaceAll('-', ''), archivos, await previaDe(archivos), { alternativo: '', plano: 'entero' });

  it.each(['jpeg', 'webp'] as const)('guarda %s en varios anchos y le borra la ubicación y los datos', async (tipo) => {
    const archivos = await Promise.all([320, 1080].map((a) => conDatos(a, tipo)));
    expect(Buffer.from(archivos[0]!).includes('SECRETO-EXIF')).toBe(true);
    const r = await recibir(archivos) as { foto: { clave: string; anchos: number[] } };
    expect(r.foto.anchos).toEqual([320, 1080]);
    let vistos = 0;
    for (const n of readdirSync(carpeta).filter((x) => x.startsWith(r.foto.clave))) {
      const b = Buffer.from((await fotosEnDisco(carpeta).leer(n))!);
      expect(b.includes('SECRETO')).toBe(false);
      const meta = await sharp(b).metadata(); expect(meta.exif).toBeUndefined(); expect(meta.xmp).toBeUndefined(); expect([320, 1080]).toContain(meta.width); vistos++;
      expect(Math.max(...(await sharp(b).stats()).channels.map((c) => c.stdev))).toBeLessThan(2); // la imagen sigue entera
    }
    expect(vistos).toBe(tipo === 'webp' ? 3 : 2); // en WebP hay además una copia en JPG para compartir
  });
  it('la misma foto otra vez, porque el reintento llegó antes de que terminara la primera: queda una y con sus archivos', async () => {
    const [prenda, clave, archivos] = [(await m.prenda({ publicar: false })).id, randomUUID().replaceAll('-', ''), await Promise.all([320, 1080].map((a) => conDatos(a, 'webp')))];
    const mandar = async () => recibirFoto({ panel: panel(), fotos: fotosEnDisco(carpeta) }, prenda, clave, archivos, await previaDe(archivos), { alternativo: '', plano: null }) as Promise<{ foto: { id: string } }>;
    const [a, b] = await Promise.all([mandar(), mandar()]);
    expect(b.foto.id).toBe(a.foto.id);
    expect((await panel().prenda(prenda))!.fotos).toHaveLength(1);
    expect(readdirSync(carpeta).filter((x) => x.startsWith(clave))).toHaveLength(3);
  });
  it('si se corta la conexión justo cuando la base la guardaba, los archivos quedan: pudo haber entrado, y sin ellos la prenda se quedaría sin foto', async () => {
    const [prenda, clave, archivos] = [(await m.prenda({ publicar: false })).id, randomUUID().replaceAll('-', ''), await Promise.all([320, 1080].map((a) => conDatos(a, 'webp')))];
    // La base la guarda, y la respuesta no llega.
    const cortada = { ...panel(), sumarFoto: async (...x: Parameters<ReturnType<typeof panel>['sumarFoto']>) => { const f = await panel().sumarFoto(...x); if (f) throw new Error('Connection terminated unexpectedly'); return f; } };
    const mandar = async (p: ReturnType<typeof panel>) => recibirFoto({ panel: p, fotos: fotosEnDisco(carpeta) }, prenda, clave, archivos, await previaDe(archivos), { alternativo: '', plano: null });
    await expect(mandar(cortada)).rejects.toThrow('Connection terminated');
    expect((await panel().prenda(prenda))!.fotos).toHaveLength(1);
    expect(readdirSync(carpeta).filter((x) => x.startsWith(clave))).toHaveLength(3);
    await mandar(panel());
    expect((await panel().prenda(prenda))!.fotos).toHaveLength(1);
  });
  it.each([
    ['un texto con nombre de foto', async () => [new TextEncoder().encode('<script>alert(1)</script>'.repeat(20))]],
    ['un PNG disfrazado', async () => [new Uint8Array(await imagen(800).png().toBuffer())]],
    ['una foto cortada', async () => [(await conDatos(800, 'jpeg')).slice(0, 180)]],
    ['ningún archivo', async () => []],
    ['una demasiado chica', async () => [await conDatos(400, 'webp')]],
    ['anchos de fotos distintas', async () => [new Uint8Array(await imagen(320, 320).webp().toBuffer()), await conDatos(1080, 'webp')]],
  ])('rechaza %s, con un motivo', async (_, hacer) => {
    const antes = readdirSync(carpeta).length;
    expect(await recibir(await hacer())).toEqual({ problema: expect.stringMatching(/\.$/) });
    expect(readdirSync(carpeta)).toHaveLength(antes);
  });
  it('lo que no es la imagen no pasa: otra foto pegada al final, partes que inventa cada teléfono o cualquier otra cosa', async () => {
    const pegar = (...t: Uint8Array[]) => new Uint8Array(Buffer.concat(t));
    const parte = (marca: number, dice: string) => { const c = Buffer.alloc(4); c[0] = 0xff; c[1] = marca; c.writeUInt16BE(dice.length + 2, 2); return pegar(c, Buffer.from(dice, 'latin1')); };
    const trozo = (tipo: string, dice: string) => { const c = Buffer.alloc(8); c.write(tipo, 0, 'latin1'); c.writeUInt32LE(dice.length, 4); return pegar(c, Buffer.from(dice, 'latin1'), Buffer.alloc(dice.length % 2)); };
    const [jpg, webp] = [new Uint8Array(await imagen(720).jpeg({ progressive: true }).withIccProfile('p3').toBuffer()), new Uint8Array(await imagen(720).webp().toBuffer())];
    const conTrozo = pegar(webp, trozo('EXI2', 'SECRETO'), trozo('exif', 'SECRETO-A')); new DataView(conTrozo.buffer).setUint32(4, conTrozo.length - 8, true);
    const casos = [pegar(jpg, await conDatos(200, 'jpeg')), pegar(jpg.slice(0, 2), parte(0xe2, 'MPF\0SECRETO'), parte(0xe0, 'JFXX\0SECRETO'), parte(0xee, 'SECRETO'), parte(0xef, 'SECRETO'), jpg.slice(2)), pegar(jpg, Buffer.from('SECRETO<script>'.repeat(9000))), conTrozo];
    for (const [i, foto] of casos.entries()) {
      // La copia para compartir es la misma foto: tiene su mismo nombre, y es la que queda.
      const r = await recibirFoto({ panel: panel(), fotos: fotosEnDisco(carpeta) }, (await m.prenda({ publicar: false })).id, randomUUID().replaceAll('-', ''), [foto], i < 3 ? foto : jpg, { alternativo: '', plano: null }) as { foto: { clave: string } };
      const suyos = readdirSync(carpeta).filter((x) => x.startsWith(r.foto.clave)); expect(suyos.length).toBeGreaterThan(0);
      for (const n of suyos) { const b = Buffer.from((await fotosEnDisco(carpeta).leer(n))!); expect([i, n.split('.').at(-1), b.includes('SECRETO')]).toEqual([i, n.split('.').at(-1), false]); expect((await sharp(b).metadata()).width).toBe(720); }
      const b = Buffer.from((await fotosEnDisco(carpeta).leer(suyos.find((n) => n.endsWith(i < 3 ? 'jpg' : 'webp'))!))!);
      if (i < 3) expect((await sharp(b).metadata()).icc?.length).toBeGreaterThan(100); // El perfil de color queda: sin él, el color de la prenda cambia.
      expect(Math.max(...(await sharp(b).stats()).channels.map((c) => c.stdev))).toBeLessThan(2);
    }
  });
  it('si la prenda no existe, no quedan archivos sueltos', async () => {
    const antes = readdirSync(carpeta).length;
    await expect(recibir([await conDatos(800, 'webp')], randomUUID())).rejects.toMatchObject({ motivo: 'no_existe' });
    expect(readdirSync(carpeta)).toHaveLength(antes);
  });
  it('como máximo doce por prenda', async () => {
    const p = (await m.prenda({ publicar: false })).id; const f = [await conDatos(700, 'webp')];
    for (let i = 0; i < 12; i++) await recibir(f, p);
    await expect(recibir(f, p)).rejects.toMatchObject({ motivo: 'demasiadas_fotos' });
  });
});

describe('la base y la aplicación usan la misma regla', () => {
  it('qué falta para publicar', async () => {
    for (const modoPrueba of [false, true]) {
      await m.conexion.consultar('update tienda.ajustes set modo_prueba = $1', [modoPrueba]);
      for (const datos of [{ precio: null, talles: [null] }, { precio: 100, talles: [null] }, { precio: null, talles: ['S'] }, { precio: 100, talles: ['S', 'M'] }, { precio: 100, talles: [] }]) {
        const { id } = await m.prenda({ ...datos, publicar: false });
        const [f] = await m.conexion.consultar<{ f: string[] }>('select tienda.falta_para_publicar($1) as f', [id]);
        expect(f!.f).toEqual(faltaParaPublicar((await panelDe(m.base, m.duena.id).prenda(id))!, modoPrueba));
      }
    }
    await m.conexion.consultar('update tienda.ajustes set modo_prueba = false');
  });
  it('la ficha y el catálogo cuentan lo mismo que la reserva', async () => {
    const p = await m.prenda(); const inv = inventarioDe(m.base);
    expect(disponibilidad((await inv.ficha(p.slug))!)).toBe('disponible');
    await confirmar(form(), p.talles);
    expect(disponibilidad((await inv.ficha(p.slug))!)).toBe('reservada');
    expect((await inv.lineas(p.talles))[0]!.prenda.id).toBe(p.id);
  });
});
