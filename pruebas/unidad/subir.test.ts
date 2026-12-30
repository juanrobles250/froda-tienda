import { describe, expect, it } from 'vitest';
import { subir, type Manos } from '../../publicar/subir.ts';

const [ESTA, OTRA] = ['a1b2c3d'.padEnd(40, '0'), 'f'.repeat(40)];
const TODO = { TIENDA_BASE: 'postgresql://tienda_web:secreta@base.prueba.test/postgres', NOMBRE: 'tienda-prueba', SITIO: 'https://tienda-prueba.vercel.app' };

/** Los programas de afuera, de mentira, y todo lo que se les pidió. */
function computadora({ guardado = TODO as Manos['guardado'], sucia = '', main = ESTA, corridas = [{ status: 'completed', conclusion: 'success' }] as object[], falla = false } = {}) {
  const hizo: string[] = [];
  const manos: Manos = {
    guardado, decir: () => {},
    async correr(programa, args) {
      const que = `${programa} ${args.join(' ')}`; hizo.push(que);
      if (falla && programa === 'vercel') throw new Error('Se cortó');
      return /status/.test(args[0]!) ? sucia : /rev-parse/.test(que) ? `${ESTA}\n${main}\n` : programa === 'gh' ? JSON.stringify(corridas) : programa === 'vercel' ? 'https://tienda-prueba-x1y2z3.vercel.app\n' : '';
    },
    async armar(claves) { hizo.push(`armar ${JSON.stringify(claves)}`); },
    async aparte(hacer) { hizo.push('aparte'); try { return await hacer('/aparte'); } finally { hizo.push('se borra'); } },
  };
  return { hizo, publicar: () => subir(manos) };
}

describe('RNF13 · publicar', () => {
  it('arma lo que está en main, lo sube sin el código y dice cómo volver a esa versión', async () => {
    const { hizo, publicar } = computadora();
    const dijo = await publicar();
    expect(hizo.slice(-4)).toEqual([
      `armar ${JSON.stringify({ TIENDA_BASE: TODO.TIENDA_BASE, TIENDA_DIRECCION: 'tienda-prueba.vercel.app' })}`, 'aparte',
      'vercel deploy /aparte --prebuilt --prod --yes --project tienda-prueba --meta version=a1b2c3d', 'se borra',
    ]);
    expect(dijo).toContain('Publicada la versión a1b2c3d en https://tienda-prueba.vercel.app');
    expect(dijo).toContain('https://tienda-prueba-x1y2z3.vercel.app');
    // La clave de la base no se le pasa a ningún programa de afuera ni se muestra.
    expect([...hizo.filter((x) => !x.startsWith('armar')), dijo].join('\n')).not.toContain('secreta');
  });

  it.each([
    ['si todavía no hay sitio', { guardado: { TIENDA_BASE: TODO.TIENDA_BASE } }, 'Primero se crea el sitio'],
    ['si hay cambios sin guardar', { sucia: ' M app/root.tsx\n' }, 'Hay cambios sin guardar'],
    ['si no es lo que está en main', { main: OTRA }, 'no es lo que está en main'],
    ['si GitHub la está probando', { corridas: [{ status: 'in_progress', conclusion: '' }] }, 'todavía la está probando'],
    ['si GitHub la dio en rojo', { corridas: [{ status: 'completed', conclusion: 'failure' }] }, 'No se publica nada en rojo'],
    ['si GitHub nunca la probó', { corridas: [] }, 'No se publica nada en rojo'],
  ])('no arma ni sube nada %s', async (_, como, porque) => {
    const { hizo, publicar } = computadora(como);
    await expect(publicar()).rejects.toThrow(porque);
    expect(hizo.filter((x) => /^(armar|aparte|vercel)/.test(x))).toEqual([]);
  });

  it('si se corta al subir, avisa y no deja la copia', async () => {
    const { hizo, publicar } = computadora({ falla: true });
    await expect(publicar()).rejects.toThrow('Se cortó');
    expect(hizo.at(-1)).toBe('se borra');
  });
});
