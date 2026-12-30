import { describe, expect, it } from 'vitest';
import { leerAjustes, type FormularioAjustes } from '../../app/aplicacion/leer-ajustes.ts';
import { leerPrenda, type FormularioPrenda } from '../../app/aplicacion/leer-prenda.ts';
import { telefonoWhatsApp } from '../../app/dominio/contacto.ts';
import { planosQueFaltan } from '../../app/dominio/foto.ts';
import { avisosDeVoz } from '../../app/dominio/voz.ts';

const talle = { id: '', nombre: '', medidas: '', libres: '1', vistas: '0' };
const prenda = (c: Partial<FormularioPrenda> = {}): FormularioPrenda => ({ id: null, nueva: null, version: null, nombre: 'Vestido de satén', tipo: 'Vestidos', color: 'Negro', precio: '', descripcion: '', talles: [talle], combina: [], ...c });
const errores = (c: Partial<FormularioPrenda>) => { const r = leerPrenda(prenda(c)); return 'errores' in r ? Object.keys(r.errores) : []; };

describe('una prenda escrita en el panel', () => {
  it('sin precio ni talle queda sin definir: no se inventa un cero', () => {
    const r = leerPrenda(prenda());
    expect(r).toMatchObject({ prenda: { slug: 'vestido-de-saten', precio: null, talles: [{ id: null, nombre: null, libres: 1, libresVistas: 0 }] } });
  });
  it('ordena los espacios y entiende el precio con puntos', () => {
    expect(leerPrenda(prenda({ nombre: '  Vestido   negro ', precio: '$ 45.000,50' }))).toMatchObject({ prenda: { nombre: 'Vestido negro', precio: 4_500_050 } });
  });
  it.each([
    ['nombre vacío', { nombre: '  ' }, ['nombre']], ['nombre de 121 letras', { nombre: 'a'.repeat(121) }, ['nombre']], ['sin tipo ni color', { tipo: '', color: ' ' }, ['tipo', 'color']],
    ['precio con letras', { precio: 'consultar' }, ['precio']], ['precio cero', { precio: '0' }, ['precio']], ['precio negativo', { precio: '-100' }, ['precio']],
    ['descripción de 2001', { descripcion: 'a'.repeat(2001) }, ['descripcion']], ['sin talles', { talles: [] }, ['talles']],
    ['unidades vacías', { talles: [{ ...talle, libres: '' }] }, ['talle-libres-0']], ['unidades negativas', { talles: [{ ...talle, libres: '-1' }] }, ['talle-libres-0']],
    ['dos talles iguales', { talles: [{ ...talle, nombre: 'M' }, { ...talle, nombre: 'm' }] }, ['talle-nombre-1']],
  ])('avisa: %s', (_, cambio, campos) => { expect(errores(cambio)).toEqual(campos); });
  it('admite 120 letras de nombre y 2000 de descripción', () => { expect(errores({ nombre: 'a'.repeat(120), descripcion: 'a'.repeat(2000) })).toEqual([]); });
});

describe('avisos del manual comunicacional', () => {
  it('marca lo que el manual no usa', () => {
    expect(avisosDeVoz('Un vestidito divino, perfecta para vos!! 😍 #moda...')).toEqual(['El manual no usa «perfecta».', 'El manual no usa «vestidito».', 'Van sin emojis.', 'Van sin hashtags.', 'Van sin puntos suspensivos.', 'Un signo de exclamación como máximo.']);
    expect(avisosDeVoz('Pieza única')).toHaveLength(1);
  });
  it('no confunde palabras que contienen otra', () => {
    expect(avisosDeVoz('Bellota, lindante, tapado, necesita, visita, afinada. Escribinos.')).toEqual([]);
    expect(avisosDeVoz('Vestido midi de satén negro con encaje en el escote. Va con el blazer rosa.')).toEqual([]);
  });
});

it('arma el número de WhatsApp de una clienta', () => {
  for (const t of ['381 555-0000', '0381 5550000', '+54 9 381 555 0000', '54 381 5550000', '0054 9 381 5550000', '0381 15 555-0000', '381155550000', '+54 381 15 555 0000', '+54 9 0381 15 5550000']) expect(telefonoWhatsApp(t), t).toBe('5493815550000');
  for (const [t, n] of [['011 15 5555-0000', '5491155550000'], ['11 1512 3456', '5491115123456'], ['03865 15 550000', '5493865550000'], ['3865 55-0000', '5493865550000']] as const) expect(telefonoWhatsApp(t), t).toBe(n);
  for (const t of ['', '555 0000', '15 5555 0000', '+1 212 555 0000 99', '381 555 0000 1']) expect(telefonoWhatsApp(t), t).toBeNull();
});

it('pide al menos tres planos por prenda', () => {
  expect(planosQueFaltan([{ plano: 'entero' }, { plano: null }])).toEqual(['medio', 'detalle', 'sola']);
  expect(planosQueFaltan([{ plano: 'entero' }, { plano: 'medio' }, { plano: 'detalle' }])).toEqual([]);
});

describe('los ajustes', () => {
  const formulario = (textos: Record<string, string> = {}, si: string[] = ['transferencia', 'retiro'], zonas: FormularioAjustes['zonas'] = []): FormularioAjustes => ({ texto: (k) => ({ reservaMinutos: '60', cambioDias: '10', ...textos })[k] ?? '', si: (k) => si.includes(k), zonas });
  const claves = (f: FormularioAjustes) => { const r = leerAjustes(f); return 'errores' in r ? Object.keys(r.errores) : []; };
  it('guarda lo escrito', () => {
    expect(leerAjustes(formulario({ whatsapp: '+54 9 3865 68-7508', instagram: '@frodaoficial' }, undefined, [{ id: '', nombre: 'Capital', precio: '', plazo: '' }]))).toMatchObject({
      ajustes: { cambioDias: 10, reservaMinutos: 60, reservaEfectivoMinutos: null, whatsapp: '5493865687508', instagram: 'frodaoficial', zonas: [{ id: null, nombre: 'Capital', precio: null, activa: true }] },
    });
  });
  it('no deja una tienda en la que no se puede comprar', () => {
    expect(claves(formulario({}, ['retiro']))).toEqual(['transferencia']);
    expect(claves(formulario({}, ['efectivo', 'coordinar']))).toEqual(['transferencia']);
    expect(claves(formulario({}, ['transferencia']))).toEqual(['retiro']);
    expect(claves(formulario({}, ['transferencia', 'zonasActivas']))).toEqual(['zonasActivas']);
  });
  it('controla los plazos y el WhatsApp', () => {
    expect(claves(formulario({ reservaMinutos: '' }))).toEqual(['reservaMinutos']);
    expect(claves(formulario({ reservaMinutos: '4' }))).toEqual(['reservaMinutos']);
    for (const dias of ['', '-1', '366', 'diez', '1,5']) expect([dias, claves(formulario({ cambioDias: dias }))]).toEqual([dias, ['cambioDias']]);
    expect(claves(formulario({ cambioDias: '0' }))).toEqual([]);
    expect(claves(formulario({ reservaEfectivoMinutos: 'dos días', whatsapp: '3865687508', atencionMail: 'x' }))).toEqual(['reservaEfectivoMinutos', 'whatsapp', 'atencionMail']);
  });
});
