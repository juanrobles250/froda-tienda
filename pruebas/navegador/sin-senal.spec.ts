// RNF11 · Sin nada de señal se toca cada botón que manda algo, también los de adentro de las hojas: la página sigue ahí y lo dice a la vista.
import type { Page } from '@playwright/test';
import { PANTALLAS } from './pantallas.ts';
import { comoEquipo, expect, ir, prendaNueva, sesion, sumar, test } from './tienda.ts';

test.use({ semilla: 'gestion' });

/** Marca los botones a la vista que mandan algo o que abren una hoja, y dice cómo se llaman. Con una hoja abierta, solo cuentan los suyos. De una lista donde todos hacen lo mismo, el primero. */
const marcar = (p: Page, cuales: 'mandan' | 'abren') => p.evaluate((cuales) => {
  const hoja = document.querySelector('dialog[open]');
  document.querySelectorAll<HTMLElement>('[data-cual]').forEach((b) => { delete b.dataset.cual; });
  return [...(hoja ?? document).querySelectorAll('button')]
    .filter((b) => (hoja || !b.closest('dialog')) && !b.closest('.unir-lista > li + li') && !b.disabled && b.getClientRects().length > 0 && (cuales === 'mandan' ? b.type === 'submit' && !!b.form && b.form.getAttribute('method') !== 'get' : b.ariaHasPopup === 'dialog'))
    .map((b, i) => { b.dataset.cual = String(i); return (b.ariaLabel ?? b.textContent ?? '').trim(); });
}, cuales);
const tocar = (p: Page, i: number) => p.locator(`[data-cual="${i}"]`).click();

/** Qué pasó después de tocar. El aviso tiene que estar entero en la pantalla y sin nada encima: si lo tapa una hoja, quien tocó no se entera. */
const quePaso = (p: Page, titulo: string) => p.evaluate((titulo) => {
  if (document.querySelector('h1')?.textContent !== titulo) return 'se perdió la página';
  const dice = (e: Element) => /Revisá tu conexión|No llegó la respuesta/.test(e.textContent ?? '');
  const avisos = [...document.querySelectorAll('main *')].filter((e) => dice(e) && ![...e.children].some(dice));
  if (!avisos.length) return 'no avisa';
  return avisos.some((e) => {
    const r = e.getBoundingClientRect();
    const encima = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && e.contains(encima);
  }) ? 'bien' : 'avisa donde no se ve';
}, titulo);

/** Lo que hay que elegir antes: sin eso, el botón pide lo que falta y no manda nada. */
const ANTES: Record<string, (p: Page) => Promise<void>> = {
  'cambiar o devolver': async (p) => { await p.locator('.cambio-lineas label').first().click(); await p.getByRole('radio', { name: 'Le queda a favor' }).check(); },
};

async function sinSenal(p: Page, que: string, ruta: string): Promise<{ probados: string[]; mal: string[] }> {
  const [probados, mal]: [string[], string[]] = [[], []];
  const probar = async (abre: number | null, donde: string) => {
    for (let i = 0; ; i++) {
      await ir(p, ruta);
      await ANTES[que]?.(p);
      if (abre !== null) { await marcar(p, 'abren'); await tocar(p, abre); await p.locator('dialog[open]').waitFor(); }
      const botones = await marcar(p, 'mandan');
      if (i >= botones.length) return;
      const titulo = (await p.locator('h1').first().textContent())!;
      await p.context().setOffline(true);
      await tocar(p, i);
      const fin = Date.now() + 2500;
      let paso = await quePaso(p, titulo);
      while (paso !== 'bien' && Date.now() < fin) { await p.waitForTimeout(50); paso = await quePaso(p, titulo); }
      await p.context().setOffline(false);
      probados.push(`${donde} · ${botones[i]}`);
      if (paso !== 'bien') mal.push(`${donde} · ${botones[i]}: ${paso}`);
    }
  };
  await probar(null, que);
  await ir(p, ruta);
  const vistas = new Set<string>();
  for (const [i, nombre] of (await marcar(p, 'abren')).entries()) {
    await ir(p, ruta);
    await marcar(p, 'abren');
    await tocar(p, i);
    const hoja = (await p.locator('dialog[open]').getAttribute('aria-label'))!;
    if (vistas.has(hoja)) continue;
    vistas.add(hoja);
    await probar(i, `${que} › ${nombre}`);
  }
  return { probados, mal };
}

const enPartes = <T>(l: T[], n: number) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, (i + 1) * n));
for (const [n, parte] of enPartes(Object.keys(PANTALLAS), 12).entries()) test(`cada botón del panel avisa sin señal, parte ${n + 1}`, async ({ page, tienda, context }) => {
  test.setTimeout(150_000);
  await comoEquipo(context, tienda);
  page.on('dialog', (d) => void d.accept());
  const mal: string[] = [];
  for (const que of parte) {
    const r = await sinSenal(page, que, PANTALLAS[que]!(tienda.escenario.movida!));
    if (process.env.CONTAR) console.log(`${que}: ${r.probados.length}`, r.probados.join(' | '));
    mal.push(...r.mal);
  }
  expect(mal).toEqual([]);
});

test('cada botón de la tienda avisa sin señal', async ({ page, tienda, context }) => {
  test.setTimeout(150_000);
  const mal: string[] = [];
  const probar = async (que: string, ruta: string) => { const r = await sinSenal(page, que, ruta); if (process.env.CONTAR) console.log(`${que}: ${r.probados.length}`, r.probados.join(' | ')); mal.push(...r.mal); };
  const prenda = await prendaNueva(tienda, 'Blusa sin nada de señal', { unidades: 3 });
  for (const [que, ruta] of [['arrepentimiento', '/arrepentimiento'], ['entrar', '/cuenta/entrar'], ['crear la cuenta', '/cuenta/crear'], ['olvidé la contraseña', '/cuenta/olvide'], ['ficha', `/prendas/${prenda.slug}`]] as const) await probar(que, ruta);
  await sumar(page, prenda.slug);
  await probar('bolsa', '/bolsa');
  // La compra y la cita piden antes sus datos: tienen su prueba en `compra` y en `citas`.
  await context.addCookies((await (await sesion(tienda, 'clienta')).storageState()).cookies);
  await probar('mi cuenta', '/cuenta');
  await comoEquipo(context, tienda);
  await probar('una prenda sin ventas', `/panel/prendas/${prenda.id}`);
  expect(mal).toEqual([]);
});
