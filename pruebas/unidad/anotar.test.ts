import { afterEach, describe, expect, it, vi } from 'vitest';
import { anotar, guardarFallasEn } from '../../app/infraestructura/anotar.server.ts';

afterEach(() => { vi.restoreAllMocks(); guardarFallasEn(null); });
const lo = (donde: string, e: unknown) => { const salida = vi.spyOn(console, 'error').mockImplementation(() => {}); anotar(donde, e); return salida.mock.calls.flat().map(String).join(' '); };

describe('RNF10 · lo que queda anotado cuando algo falla', () => {
  it('dice qué pasó y dónde, sin lo que la clienta escribió', () => {
    const e = Object.assign(new Error('se cortó la base'), { params: ['Carla Gómez', 'carla@correo.com', '3815551234'], detail: 'Key (mail)=(carla@correo.com)' });
    const texto = lo('POST /compra', e);
    expect(texto).toContain('POST /compra'); expect(texto).toContain('se cortó la base'); expect(texto).toContain('anotar.test.ts');
    expect(texto).not.toMatch(/carla|3815551234/i);
  });
  it.each([['GET /pedido/Ab3dEf6hIj9kLmN0pQrStU', 'GET /pedido/…'], ['/CUENTA/clave/Ab3dEf6hIj9k?volver=/compra', '/CUENTA/clave/…?volver=/compra'], ['/cuenta/clave/Ab3dEf6hIj9k.data', '/cuenta/clave/…'], ['GET /cita/Ab3dEf6hIj9k/calendario.ics', 'GET /cita/…/calendario.ics'], ['/Pedido/Ab3dEf6hIj9k', '/Pedido/…'], ['/panel/pedidos/0b0c', '/panel/pedidos/0b0c']])('%s se anota como %s', (donde, queda) => { expect(lo(donde, null)).toBe(`${queda} falla sin detalle`); });
  it('el servicio de mails suele poner la dirección en su error, y otro puede traer el enlace entero', () => {
    const texto = lo('recupero', new Error('550 5.1.1 <carla.gomez+web@correo.com.ar> no existe, mandando http://localhost:4180/cuenta/clave/Ab3dEf6hIj9k'));
    expect(texto).toContain('550 5.1.1 <…> no existe'); expect(texto).toContain('/cuenta/clave/…'); expect(texto).not.toMatch(/carla|correo\.com|Ab3dEf/i);
    expect(lo('correo', new Error('to=carla%40correo.com'))).not.toMatch(/carla/);
  });
  it('la base repite lo que alguien escribió cuando no lo puede leer: eso no queda', () => {
    const texto = lo('POST /compra', new Error('invalid input syntax for type bigint: "3815551234 de Carla"'));
    expect(texto).toContain('invalid input syntax for type bigint: "…"'); expect(texto).not.toMatch(/3815551234|Carla/);
  });
  it('en la tienda publicada se guarda además en la base: corto, sin carpetas y con los mismos cuidados', () => {
    const guardado: string[][] = []; guardarFallasEn((...x) => { guardado.push(x); });
    lo('GET /pedido/Ab3dEf6hIj9kLmN0pQrStU', new Error(`se cortó con carla@correo.com ${'x'.repeat(600)}`));
    lo('/panel', new Error('otra')); lo('/panel', null);
    expect(guardado.map(([d]) => d)).toEqual(['GET /pedido/…', '/panel', '/panel']);
    expect(guardado[0]![1]).toMatch(/^Error: se cortó con … x+$/); expect(guardado[0]![1]).toHaveLength(400);
    expect(guardado[1]![1]).toMatch(/^Error: otra · at \(?anotar\.test\.ts:\d+:\d+\)? · at /); expect(guardado[1]![1]).not.toMatch(/froda-tienda|[A-Z]:[\\/]/);
    expect(guardado[2]![1]).toBe('falla sin detalle');
  });
});
