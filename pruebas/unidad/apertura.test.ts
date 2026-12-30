// R42 · la tienda cerrada al público: qué se abre igual, y qué falta para abrirla. Y RNF14: cuándo avisar que las copias dejaron de hacerse.
import type { RouteConfigEntry } from '@react-router/dev/routes';
import { describe, expect, it } from 'vitest';
import { faltaParaAbrir, seAbreCerrada } from '../../app/dominio/apertura.ts';
import { copiaAtrasada, diasQueSeGuarda, nombreDeCopia } from '../../app/dominio/copia.ts';
import rutas from '../../app/routes.ts';

const enteras = (l: RouteConfigEntry[], de = ''): string[] => l.flatMap((r) => { const yo = r.path ? `${de}/${r.path}` : de; return [...(r.children ? [] : [yo || '/']), ...enteras(r.children ?? [], yo)]; });
const conDatos = (r: string) => r.replaceAll(/:\w+/g, 'abc123').replace('*', 'algo/que-no-esta');

describe('R42 · la tienda cerrada', () => {
  const todas = enteras(rutas as RouteConfigEntry[]);

  it('se abren solo la tapa, entrar, lo que llega con un enlace y lo que pide la ley', () => {
    expect(todas.length).toBeGreaterThan(40);
    const abiertas = todas.filter((r) => seAbreCerrada(conDatos(r)));
    expect(abiertas.filter((r) => !r.startsWith('/panel')).sort()).toEqual(['/arrepentimiento', '/cambios', '/cita/:codigo', '/cita/:codigo/calendario.ics', '/consultas', '/cuenta', '/cuenta/clave/:codigo', '/cuenta/entrar', '/cuenta/olvide', '/fotos/:nombre', '/pedido/:codigo', '/privacidad', '/pronto']);
    // El panel tiene su propia puerta: ahí se pide entrar.
    expect(todas.filter((r) => r.startsWith('/panel')).every((r) => seAbreCerrada(conDatos(r)))).toBe(true);
  });

  it('los datos de una página se cuidan igual que la página', () => {
    for (const r of todas.map(conDatos)) expect([r, seAbreCerrada(r === '/' ? '/_.data' : `${r}.data`)]).toEqual([r, seAbreCerrada(r)]);
    for (const r of ['/prendas/_.data', '/prendas/.data', '/prendas.data.data', '/PRENDAS', '//prendas', '/pronto/../prendas', '/cambios/otra', '/cuenta/clave', '/cuenta/clave/a/b', '/pedido', '/cita', '/cita.data', '/panelito', '/fotos']) expect([r, seAbreCerrada(r)]).toEqual([r, false]);
    for (const r of ['/pronto/', '/cambios/_.data', '/cuenta/', '/panel', '/panel/']) expect([r, seAbreCerrada(r)]).toEqual([r, true]);
  });

  it('dice qué encontrarían entre corchetes, sin inventar nada ni impedir que se abra', () => {
    const lista = { publicadas: 3, transferencia: true, transferenciaDatos: 'alias', retiro: true, retiroDireccion: 'x', retiroHorario: 'x', coordinar: true, zonasActivas: false, zonas: [], whatsapp: '549', cambiosTexto: 'x', atencionArea: 'x', atencionHorario: 'x', atencionMail: 'x' };
    const soloElPie = ['La razón social, el CUIT y el domicilio legal, que van en el pie'];
    expect(faltaParaAbrir(lista)).toEqual(soloElPie);
    const vacia = { ...lista, publicadas: 0, transferenciaDatos: '', retiroDireccion: '', retiroHorario: '', whatsapp: '', cambiosTexto: '', atencionMail: '' };
    expect(faltaParaAbrir(vacia)).toHaveLength(8);
    // Lo que no se usa, no falta.
    expect(faltaParaAbrir({ ...lista, transferencia: false, transferenciaDatos: '', retiro: false, retiroDireccion: '', retiroHorario: '' })).toEqual(soloElPie);
    expect(faltaParaAbrir({ ...lista, retiro: false, coordinar: false })).toContain('Una forma de entrega');
    expect(faltaParaAbrir({ ...lista, zonasActivas: true, zonas: [{ precio: 1 }, { precio: null }] })).toContain('El precio de una zona de envío');
    expect(faltaParaAbrir({ ...lista, zonasActivas: false, zonas: [{ precio: null }] })).toEqual(soloElPie);
  });
});

describe('RNF14 · las copias de seguridad', () => {
  const dia = 86_400_000, ahora = Date.parse('2026-12-25T07:30:00Z');
  it('avisa a los tres días sin una, también si nunca hubo ninguna', () => {
    const hace = (dias: number) => new Date(ahora - dias * dia).toISOString();
    expect([hace(0), hace(2.9), hace(3.1), hace(40)].map((u) => copiaAtrasada(u, hace(60), ahora))).toEqual([false, false, true, true]);
    expect([hace(0), hace(2.9), hace(3.1)].map((desde) => copiaAtrasada(null, desde, ahora))).toEqual([false, false, true]);
  });
  it('la primera de cada mes dura más de un año, con la fecha de acá', () => {
    expect(nombreDeCopia(ahora)).toBe('copias/froda-2026-12-25-043000.json.gz');
    expect(nombreDeCopia(Date.parse('2027-01-01T02:59:07Z'))).toBe('copias/froda-2026-12-31-235907.json.gz');
    expect([diasQueSeGuarda(ahora, null), diasQueSeGuarda(ahora, '2026-11-30T07:00:00Z'), diasQueSeGuarda(ahora, '2026-12-01T02:00:00Z'), diasQueSeGuarda(ahora, '2026-12-24T07:00:00Z')]).toEqual([400, 400, 400, 35]);
  });
});
