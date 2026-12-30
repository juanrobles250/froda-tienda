import { describe, expect, it } from 'vitest';
import { leerPrecio, mostrarPrecio, sumar } from '../../app/dominio/dinero.ts';
import { enLista, enPalabras, nombreDePila, saludo, sinViuda, slugDe } from '../../app/dominio/texto.ts';
import { duracion, fecha, hasta, hora } from '../../app/dominio/plazo.ts';
import { alternativoDe, compararTalles, disponibilidad, faltaParaPublicar, libres, textoUnidades, type Foto, type Plano, type Prenda, type Talle } from '../../app/dominio/prenda.ts';
import { cuantosFiltros, escribirFiltros, filtrar, fotosAnchas, leerFiltros, leerHasta, opcionesDe, ordenar, posicionesGrandes, rubrosDe, SIN_FILTROS, TANDA } from '../../app/dominio/catalogo.ts';
import { esId, leerBolsa, quitarDeLaBolsa, sumarALaBolsa } from '../../app/dominio/bolsa.ts';
import { enlaceWhatsApp, pasoSiguiente, PASOS, puedePasar, recorrido, textoComprobante, type Estado } from '../../app/dominio/pedido.ts';
import { costoDeEnvio, entregasPosibles, minutosDeReserva, pagosPosibles, totalDe, type Ajustes } from '../../app/dominio/entrega.ts';
import { PROVINCIAS, revisarClave, revisarContacto, revisarDireccion } from '../../app/dominio/contacto.ts';
import { armarPortada } from '../../app/aplicacion/portada.ts';
import { anchosPara, avisosDeFoto, srcset, urlPara } from '../../app/dominio/foto.ts';
import { redDe } from '../../app/dominio/conexion.ts';

const talle = (t: Partial<Talle> = {}): Talle => ({ id: '1', nombre: 'M', medidas: '', libres: 1, reservada: false, ...t });
const prenda = (p: Partial<Prenda> = {}): Prenda => ({ id: 'a', slug: 'a', nombre: 'Vestido', descripcion: '', tipo: 'Vestidos', color: 'Negro',
  precio: 100, estado: 'publicada', publicadaEn: null, fotos: [], talles: [talle()], unica: false, unicaEnSuColor: false, ...p });
const foto = (clave: string): Foto => ({ clave, formato: 'webp', ancho: 1080, alto: 1350, anchos: [480, 1080], alternativo: '', focoX: 50, focoY: 50, plano: null });
const ajustes: Ajustes = { modoPrueba: false, abierta: true, reservaMinutos: 60, reservaEfectivoMinutos: null, maxPrendas: 10, transferencia: true, efectivo: true, retiro: true,
  retiroDireccion: '', retiroHorario: '', coordinar: true, whatsapp: '1', instagram: '', cambiosTexto: '', atencionArea: '', atencionHorario: '', atencionMail: '', citas: false, zonas: [] };

describe('dinero', () => {
  it.each([[4_500_000, '$ 45.000'], [100, '$ 1'], [123_456_789, '$ 1.234.567,89'], [5, '$ 0,05'], [0, '$ 0'], [null, '[PRECIO]']])('muestra %s como %s', (m, t) =>
    expect(mostrarPrecio(m).replace('\u00A0', ' ')).toBe(t));
  it.each([['45000', 4_500_000], ['45.000', 4_500_000], ['$ 45.000,50', 4_500_050], ['1.234.567', 123_456_700], ['45,5', 4_550], ['', null], ['  ', null],
    ['45.00', undefined], ['45,000', undefined], ['-5', undefined], ['mil', undefined], ['1e9', undefined]])('lee "%s"', (t, m) => expect(leerPrecio(t)).toBe(m));
  it('lee lo mismo que muestra', () => { for (const m of [1, 99, 100, 12_345, 4_500_000, 99_999_999]) expect(leerPrecio(mostrarPrecio(m))).toBe(m); });
  it('no redondea ni inventa: si falta un precio, el total falta', () => {
    expect(sumar([10, 20, 30])).toBe(60); expect(sumar([10, null])).toBeNull(); expect(sumar([])).toBe(0);
  });
});

describe('textos', () => {
  it.each([['Vestido de satén con encaje', 'vestido-de-saten-con-encaje'], ['  Ñandú & Cía. ', 'nandu-cia'], ['¡¿!?', 'prenda'], ['A'.repeat(90), 'a'.repeat(60)]])('dirección de "%s"', (a, b) => expect(slugDe(a)).toBe(b));
  it('listas, nombres y números', () => {
    expect(enLista(['S'])).toBe('S'); expect(enLista(['S', 'M', 'L'])).toBe('S, M y L'); expect(enLista(['Blusas', 'interiores'])).toBe('Blusas e interiores');
    expect(enLista(['agua', 'hielo'])).toBe('agua y hielo'); expect(nombreDePila('  Carla  Gómez Paz ')).toBe('Carla'); expect(enPalabras(2)).toBe('dos'); expect(enPalabras(14)).toBe('14');
  });
  it('no deja una palabra corta sola al final', () => {
    expect(sinViuda('Vestido largo de satén')).toBe('Vestido largo de\u00A0satén'); expect(sinViuda('Blazer rosa')).toBe('Blazer rosa');
    expect(sinViuda('Uno extraordinariamente largo')).toBe('Uno extraordinariamente largo');
  });
});

describe('el saludo', () => {
  it.each(['María José', "D'Angelo", 'Ana-Paula Ruiz', 'Ñandú', 'zoé', '李 小龙'.replace('李', '李小')])('con nombre: %s', (n) => { expect(saludo(n)).toBe(`Hola, ${n.split(' ')[0]}.`); });
  it.each(['malo.test', 'https://malo.test', 'www.malo.test/x Carla', '3815550000', 'a@b.test', '', ' ', '<b>', 'X'.repeat(31), 'C'])('sin nombre si no parece uno: "%s"', (n) => { expect(saludo(n)).toBe('Hola, ¿cómo estás?'); });
});

describe('plazos, siempre en hora argentina', () => {
  const ahora = Date.parse('2026-12-23T21:00:00Z');
  it('horas y fechas', () => { expect(hora('2026-12-23T21:40:00Z')).toBe('18:40'); expect(hora('2026-12-24T03:05:00Z')).toBe('0:05'); expect(fecha('2026-12-24T02:00:00Z')).toBe('23 de diciembre'); });
  it.each([['2026-12-23T21:40:00Z', 'las 18:40'], ['2026-12-24T03:20:00Z', 'las 0:20 de mañana'], ['2026-12-24T04:20:00Z', 'la 1:20 de mañana'], ['2026-12-25T21:40:00Z', 'las 18:40 del viernes 25']])('hasta %s', (i, t) => expect(hasta(i, ahora)).toBe(t));
  it.each([[60, 'una hora'], [30, '30 minutos'], [90, '90 minutos'], [120, 'dos horas'], [1440, '24 horas'], [2880, 'dos días'], [10080, 'siete días']])('%i minutos', (m, t) => expect(duracion(m)).toBe(t));
});

describe('R2 · prendas', () => {
  it('dice cuántas quedan y en qué talle', () => {
    expect(textoUnidades(prenda({ unica: true }))).toBe('Pieza única');
    expect(textoUnidades(prenda({ unica: true, talles: [talle({ libres: 0, reservada: true })] }))).toBeNull();
    expect(textoUnidades(prenda({ talles: [talle({ nombre: 'S' }), talle({ id: '2' })] }))).toBe('Quedan dos: talles S y M');
    expect(textoUnidades(prenda({ talles: [talle({ nombre: 'S' }), talle({ id: '2', libres: 0 })] }))).toBe('Queda una: talle S');
    expect(textoUnidades(prenda({ talles: [talle({ libres: 2 })] }))).toBe('Quedan dos');
    expect(textoUnidades(prenda({ talles: [talle({ libres: 4 })] }))).toBeNull();
    expect(textoUnidades(prenda({ talles: [talle({ libres: 0, reservada: true })] }))).toBeNull();
  });
  it('estado de la prenda', () => {
    expect(disponibilidad(prenda())).toBe('disponible');
    expect(disponibilidad(prenda({ talles: [talle({ libres: 0, reservada: true })] }))).toBe('reservada');
    expect(disponibilidad(prenda({ talles: [talle({ libres: 0 })] }))).toBe('vendida');
    expect(disponibilidad(prenda({ talles: [talle({ libres: 0 }), talle({ libres: 0, reservada: true })] }))).toBe('reservada');
    expect(disponibilidad(prenda({ estado: 'retirada' }))).toBe('vendida');
    expect(libres({ unidades: 1, vendidas: 1, reservadas: 1 })).toBe(0);
  });
  it('ordena los talles', () => expect(['Único', '40', 'L', 'S', '38', 'XS', 'S/M', 'M'].sort(compararTalles)).toEqual(['XS', 'S', 'S/M', 'M', 'L', '38', '40', 'Único']));
  it('qué falta para publicar', () => {
    const vacia = { nombre: 'Blusa', color: 'Negro', fotos: [], precio: null, talles: [talle({ nombre: null })] };
    expect(faltaParaPublicar(vacia, false)).toEqual(['foto', 'precio', 'talle']); expect(faltaParaPublicar(vacia, true)).toEqual(['foto']);
    expect(faltaParaPublicar({ ...vacia, talles: [] }, true)).toEqual(['foto', 'unidades']);
    // Lo que está entre corchetes todavía no se sabe, aunque tenga una pista. Ni siquiera en modo de prueba se publica.
    expect([faltaParaPublicar({ ...vacia, nombre: '[NOMBRE]', color: '[COLOR]' }, true), faltaParaPublicar({ ...vacia, color: '[COLOR] Rayado' }, true)]).toEqual([['foto', 'nombre', 'color'], ['foto', 'color']]);
  });
  it('texto alternativo', () => {
    expect(alternativoDe(prenda({ nombre: 'Blazer', color: 'Rosa' }), { alternativo: '', plano: 'detalle' })).toBe('Blazer, rosa, detalle');
    expect(alternativoDe(prenda(), { alternativo: 'Propio', plano: null })).toBe('Propio');
  });
});

describe('R1 · catálogo', () => {
  const lista = [prenda({ id: '1' }), prenda({ id: '2', tipo: 'Camisas', color: 'Blanco', talles: [talle({ nombre: 'S' })] }), prenda({ id: '3', color: 'Blanco', talles: [talle({ libres: 0, reservada: true })] })];
  const ids = (f: object) => filtrar(lista, { ...SIN_FILTROS, ...f }).map((p) => p.id);
  it('filtra', () => {
    expect(ids({})).toEqual(['1', '2', '3']); expect(ids({ tipo: ['Vestidos'] })).toEqual(['1', '3']); expect(ids({ tipo: ['Vestidos'], color: ['Blanco'] })).toEqual(['3']);
    expect(ids({ color: ['Blanco', 'Negro'] })).toEqual(['1', '2', '3']); expect(ids({ talle: ['S'] })).toEqual(['2']); expect(ids({ disponibles: true })).toEqual(['1', '2']); expect(ids({ tipo: ['Nada'] })).toEqual([]);
  });
  it('ofrece solo valores que existen y ordena', () => { expect(opcionesDe(lista)).toEqual({ tipo: ['Camisas', 'Vestidos'], color: ['Blanco', 'Negro'], talle: ['S', 'M'] }); expect(ordenar([lista[2]!, lista[0]!]).map((p) => p.id)).toEqual(['1', '3']); });
  it('los filtros van y vuelven por la dirección, sin romperse con basura', () => {
    const f = { tipo: ['Remeras y musculosas'], talle: ['S/M'], color: ['Ñandú'], disponibles: true };
    expect(leerFiltros(new URLSearchParams(escribirFiltros(f)))).toEqual(f); expect(cuantosFiltros(f)).toBe(4); expect(escribirFiltros(SIN_FILTROS)).toBe('');
    expect(leerFiltros(new URLSearchParams(`tipo=${'x'.repeat(99)}&talle=&talle=M&talle=M&disponibles=1`))).toEqual({ ...SIN_FILTROS, talle: ['M'] });
  });
  it('la selección va de a tandas: la dirección dice hasta cuál, y sumar una no mueve las que ya estaban', () => {
    const hasta = (q: string) => leerHasta(new URLSearchParams(q));
    expect([hasta(''), hasta('hasta=28'), hasta('hasta=29'), hasta('hasta=56')]).toEqual([TANDA, TANDA, 2 * TANDA, 2 * TANDA]);
    for (const basura of ['hasta=', 'hasta=-5', 'hasta=x', 'hasta=NaN', 'hasta=Infinity', 'hasta=1e99']) { const n = hasta(basura); expect(n % TANDA, basura).toBe(0); expect(n, basura).toBeLessThanOrEqual(40 * TANDA); expect(n, basura).toBeGreaterThanOrEqual(TANDA); }
    expect(escribirFiltros(SIN_FILTROS, TANDA)).toBe(''); expect(hasta(escribirFiltros({ ...SIN_FILTROS, disponibles: true }, 3 * TANDA))).toBe(3 * TANDA);
    expect(TANDA % 4).toBe(0); // Filas completas en la computadora.
    for (let n = TANDA; n <= 4 * TANDA; n++) expect(posicionesGrandes(n).filter((i) => i < TANDA), `n=${n}`).toEqual(posicionesGrandes(TANDA));
  });
  it('la grilla nunca deja un hueco: de 1 a 60 prendas, las chicas quedan siempre de a pares', () => {
    for (let n = 1; n <= 60; n++) {
      const grandes = posicionesGrandes(n); expect(grandes[0]).toBe(0);
      [...grandes, n].reduce((a, b) => { expect((b - a - 1) % 2, `n=${n}`).toBe(0); return b; });
    }
    expect(posicionesGrandes(0)).toEqual([]); expect(posicionesGrandes(7)).toEqual([0]); expect(posicionesGrandes(6)).toEqual([0, 5]);
  });
  it('las fotos de la ficha tampoco: ninguna queda sola en media pantalla', () => {
    for (let n = 0; n <= 12; n++) {
      const anchas = fotosAnchas(n); if (n) expect(anchas[0]).toBe(0);
      [...anchas, n].reduce((a, b) => { expect((b - a - 1) % 2, `n=${n}`).toBe(0); return b; }, -1);
    }
    expect(fotosAnchas(1)).toEqual([0]); expect(fotosAnchas(2)).toEqual([0, 1]); expect(fotosAnchas(3)).toEqual([0]); expect(fotosAnchas(5)).toEqual([0, 3, 4]);
  });
  it('cada tipo se muestra una vez, con la prenda más nueva que tenga foto', () => {
    const r = rubrosDe([prenda({ id: '1' }), prenda({ id: '2', fotos: [foto('x')] }), prenda({ id: '3', fotos: [foto('y')] }), prenda({ id: '4', tipo: 'Abrigos', fotos: [foto('z')] }), prenda({ id: '5', tipo: 'Tops' })]);
    expect(r.map((x) => [x.nombre, x.prenda.id])).toEqual([['Abrigos', '4'], ['Vestidos', '2']]); expect(rubrosDe([])).toEqual([]);
  });
});

describe('R1 · la portada se arma sola', () => {
  const con = (id: string, planos: (Plano | null)[], extra: Partial<Prenda> = {}) => prenda({ id, slug: id, nombre: `Prenda ${id}`, fotos: planos.map((plano, i) => ({ ...foto(`${id}${i}`), plano })), ...extra });
  const portada = (prendas: Prenda[], combina: Record<string, string[]> = {}) => armarPortada({
    catalogo: async () => prendas, lineas: async () => [], porCodigo: async () => null,
    ficha: async (slug) => { const p = prendas.find((x) => x.slug === slug); return p ? { ...p, colores: [], combina: (combina[slug] ?? []).map((s) => prendas.find((x) => x.slug === s)!) } : null; },
  });
  it('sin prendas, o sin fotos, no inventa nada', async () => {
    expect(await portada([])).toEqual({ heroe: null, prendas: [], cuantas: 0, look: null, impresa: null });
    expect(await portada([con('a', [])])).toMatchObject({ heroe: null, cuantas: 1, look: null, impresa: null, prendas: [{ id: 'a' }] });
  });
  it('arriba va la segunda foto de la más nueva, y esa prenda no abre la grilla', async () => {
    const p = await portada([con('a', ['entero', 'medio']), con('b', ['entero']), con('c', ['entero']), con('d', ['entero']), con('e', ['entero'])]);
    expect([p.heroe?.foto.clave, p.heroe?.otra?.foto.clave]).toEqual(['a1', 'a0']); expect(p.prendas.map((x) => x.id)).toEqual(['b', 'c', 'd', 'a', 'e']); expect(p.cuantas).toBe(5);
  });
  it('con una sola foto por prenda, la que acompaña es de otra; con una sola prenda, no hay', async () => {
    const p = await portada([con('a', ['entero']), con('b', ['entero'])]);
    expect([p.heroe?.foto.clave, p.heroe?.otra?.foto.clave]).toEqual(['a0', 'b0']); expect((await portada([con('a', ['entero'])])).heroe).toMatchObject({ foto: { clave: 'a0' }, otra: null });
  });
  it('muestra siete como mucho y dice cuántas hay', async () => { const p = await portada(Array.from({ length: 12 }, (_, i) => con(`p${i}`, ['entero']))); expect([p.prendas.length, p.cuantas]).toEqual([7, 12]); });
  it('el look sale solo con prendas que se pueden comprar y una foto donde se ve entero', async () => {
    const lista = [con('a', ['entero']), con('b', ['medio']), con('c', ['entero']), con('v', ['entero'], { talles: [talle({ libres: 0 })] })];
    const l = (await portada(lista, { b: ['c', 'v'] })).look; expect([l?.foto.clave, l?.prendas.map((x) => x.id)]).toEqual(['c0', ['b', 'c']]);
    expect((await portada(lista, { b: ['v'] })).look).toBeNull(); expect((await portada([con('a', ['entero']), con('b', ['medio']), con('c', ['medio'])], { b: ['c'] })).look).toBeNull();
  });
  it('la foto impresa es una que no está en otro lado de la portada', async () => { expect((await portada([con('a', ['medio', 'medio']), con('b', ['medio', 'medio'])])).impresa?.foto.clave).toBe('b1'); expect((await portada([con('a', ['medio', 'medio']), con('b', ['medio'])])).impresa).toBeNull(); });
});

describe('R3 · bolsa', () => {
  const [a, b] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  it('suma una de cada talle, hasta el máximo, y quita', () => {
    expect(sumarALaBolsa([], a, 2)).toEqual({ bolsa: [a], resultado: 'sumada' }); expect(sumarALaBolsa([a], a, 2).resultado).toBe('ya_estaba');
    expect(sumarALaBolsa([a], b, 1)).toEqual({ bolsa: [a], resultado: 'llena' }); expect(quitarDeLaBolsa([a, b], [a])).toEqual([b]);
  });
  it('ignora una bolsa manipulada', () => { expect(leerBolsa([a, a, 'x', 3, null, "' or 1=1"])).toEqual([a]); expect(leerBolsa('x')).toEqual([]); expect(esId(`${a} `)).toBe(false); });
});

describe('R5 y R6 · entrega y pago', () => {
  const zona = { id: 'z', nombre: 'Z', precio: 500, plazo: '' };
  it('ofrece solo lo activo', () => {
    expect(entregasPosibles(ajustes)).toEqual(['retiro', 'coordinar']); expect(entregasPosibles({ ...ajustes, retiro: false, zonas: [zona] })).toEqual(['zona', 'coordinar']);
    expect(pagosPosibles(ajustes, 'retiro')).toEqual(['transferencia', 'efectivo']); expect(pagosPosibles(ajustes, 'zona')).toEqual(['transferencia']); expect(pagosPosibles({ ...ajustes, efectivo: false }, 'retiro')).toEqual(['transferencia']);
  });
  it('calcula el total', () => {
    expect(totalDe(1000, costoDeEnvio('retiro', undefined))).toBe(1000); expect(totalDe(1000, costoDeEnvio('zona', zona))).toBe(1500);
    expect(totalDe(1000, costoDeEnvio('coordinar', undefined))).toBe(1000); expect(totalDe(1000, costoDeEnvio('zona', { ...zona, precio: null }))).toBeNull();
  });
  it('plazo según el pago', () => { expect(minutosDeReserva(ajustes, 'efectivo')).toBe(60); expect(minutosDeReserva({ ...ajustes, reservaEfectivoMinutos: 1440 }, 'efectivo')).toBe(1440); expect(minutosDeReserva({ ...ajustes, reservaEfectivoMinutos: 1440 }, 'transferencia')).toBe(60); });
});

describe('R8 y R10 · pedido', () => {
  it('el recorrido normal llega siempre a entregado', () => {
    for (const e of ['retiro', 'zona', 'coordinar'] as const) {
      const visto: Estado[] = ['reservado']; let s: Estado | null = 'reservado';
      while ((s = pasoSiguiente(s, e))) visto.push(s);
      expect(visto).toEqual(recorrido(e));
    }
    expect(puedePasar('preparado', 'listo', 'zona')).toBe(false);
    // Lo entregado se puede devolver, y lo cancelado no vuelve atrás.
    expect(PASOS.entregado).toEqual([{ hacia: 'cancelado' }]); expect(pasoSiguiente('entregado', 'retiro')).toBeNull(); expect(PASOS.cancelado).toEqual([]);
  });
  it('el mensaje de WhatsApp lleva el número de pedido y ningún otro dato', () => {
    const url = enlaceWhatsApp('5493865687508', textoComprobante(1042));
    expect(url.startsWith('https://wa.me/5493865687508?text=')).toBe(true); expect(decodeURIComponent(url)).toContain('pedido 1042'); expect(new URL(url).searchParams.size).toBe(1);
  });
});

describe('datos de contacto', () => {
  const ok = { nombre: 'Carla Gómez', mail: 'carla@correo.com', telefono: '+54 9 381 555-1234' };
  it('acepta datos comunes', () => expect(revisarContacto(ok)).toEqual({}));
  it.each([[{ nombre: ' ' }, 'nombre'], [{ mail: 'carla@correo' }, 'mail'], [{ mail: 'a b@c.com' }, 'mail'], [{ telefono: '123' }, 'telefono'], [{ telefono: '1'.repeat(16) }, 'telefono']])('rechaza %j', (c, campo) => expect(Object.keys(revisarContacto({ ...ok, ...c }))).toEqual([campo]));
  it('dirección y contraseña', () => {
    const d = { calle: 'Ñuñorco 201', piso: '', localidad: 'X', provincia: 'Tucumán', codigoPostal: '', indicaciones: '' };
    expect(PROVINCIAS).toHaveLength(24); expect(revisarDireccion(d)).toEqual({}); expect(Object.keys(revisarDireccion({ ...d, calle: ' ', provincia: 'Narnia' }))).toEqual(['calle', 'provincia']);
    expect(revisarClave('corta')).toBeDefined(); expect(revisarClave('aaaaaaaaaaaa')).toBeDefined(); expect(revisarClave('tres gatos en fila')).toBeUndefined();
  });
});

describe('RNF6 · fotos', () => {
  it('prepara solo los tamaños que hacen falta, sin agrandar', () => { expect(anchosPara(4000)).toEqual([320, 480, 720, 1080, 1440]); expect(anchosPara(1080)).toEqual([320, 480, 720, 1080]); expect(anchosPara(900)).toEqual([320, 480, 720, 900]); expect(anchosPara(1100)).toEqual([320, 480, 720, 1080]); });
  it('avisa según el manual', () => { expect(avisosDeFoto(1080, 1350)).toEqual([]); expect(avisosDeFoto(800, 1000)).toEqual(['borrosa']); expect(avisosDeFoto(500, 900)).toEqual(['chica']); expect(avisosDeFoto(1600, 1200)).toEqual(['horizontal']); expect(avisosDeFoto(1080, 2400)).toEqual(['alargada']); });
  it('elige el archivo justo', () => { const f = { clave: 'k', formato: 'webp' as const, ancho: 720, alto: 900, anchos: [320, 720], alternativo: '', focoX: 50, focoY: 50, plano: null }; expect(urlPara(f, 300)).toBe('/fotos/k-320.webp'); expect(urlPara(f, 321)).toBe('/fotos/k-720.webp'); expect(urlPara(f, 2000)).toBe('/fotos/k-720.webp'); expect(srcset(f)).toBe('/fotos/k-320.webp 320w, /fotos/k-720.webp 720w'); });
});

describe('RNF10 · de qué red llega una visita, para los topes', () => {
  it.each([['190.31.4.7', '190.31.4.7'], ['::ffff:190.31.4.7', '190.31.4.7'], ['::FFFF:127.0.0.1', '127.0.0.1']])('IPv4: %s', (ip, red) => { expect(redDe(ip)).toBe(red); });
  it('en IPv6, todas las direcciones de una casa son la misma red, y las de otra no', () => {
    const casa = ['2800:810:4a1:9c2::1', '2800:0810:04a1:09c2:aaaa:bbbb:cccc:dddd', '2800:810:4a1:9c2:0:0:0:2', '2800:810:4A1:9C2::ffff%eth0'].map(redDe);
    expect(new Set(casa)).toEqual(new Set(['2800:810:4a1:9c2'])); expect(redDe('2800:810:4a1:9c3::1')).not.toBe(casa[0]); expect(redDe('::1')).toBe('0:0:0:0');
  });
  it.each([null, '', 'basura', '1.2.3', ':::', '2800:810', '1:2:3:4:5:6:7:8:9', '2800::zzzz', '<script>'])('sin una dirección que se entienda (%s) comparten un mismo tope', (ip) => { expect(redDe(ip)).toBe('desconocida'); });
});
