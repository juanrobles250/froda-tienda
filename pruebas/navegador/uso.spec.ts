// RNF8: cuánto cuesta comprar como invitada. No hay una persona con un cronómetro: se cuenta lo que toca, lo que escribe y lo que lee,
// y se pasa a segundos con el modelo KLM (Card, Moran y Newell). Es una estimación alta: escribe todo a mano y lee cada palabra.
// Con clientas de verdad se mide antes de publicar (E9).
import type { Locator } from '@playwright/test';
import { expect, ir, otra, prendaNueva, test } from './tienda.ts';

/** Segundos: pensar, apuntar y tocar; una letra en el celular (36 palabras por minuto); una palabra leída (200 por minuto); una página con mala señal (el límite de RNF2). */
const TOQUE = 1.35 + 1.1 + 0.2;
const [LETRA, PALABRA, PAGINA] = [0.33, 60 / 200, 2.5];

for (const [entrega, campos] of [['Retiro en el showroom', 3], ['Envío a coordinar', 6]] as const) {
  test(`comprar como invitada, ${entrega.toLowerCase()}: menos de dos minutos y ningún paso sorpresa`, async ({ page, tienda }) => {
    const prenda = await prendaNueva(tienda, campos > 3 ? 'Blusa con envío' : 'Blusa para retirar', { precio: '12.500' });
    let [toques, letras, palabras, llenados] = [0, 0, 0, 0];
    const pantallas: string[] = [];
    const segundos = () => toques * TOQUE + letras * LETRA + palabras * PALABRA + pantallas.length * PAGINA;
    const tocar = async (l: Locator) => { toques++; await l.click(); };
    const escribir = async (rotulo: string, texto: string) => { toques++; llenados++; letras += texto.length; await page.getByRole('textbox', { name: rotulo }).fill(texto); };
    // Las provincias están en una lista cerrada: no se ven y no cuentan.
    const leer = async (l: Locator) => {
      const [todas, enListas] = await l.evaluate((e) => { const contar = (x: string) => x.split(/\s+/).filter(Boolean).length; return [contar((e as HTMLElement).innerText), contar([...e.querySelectorAll('select')].filter((s) => s.checkVisibility()).map((s) => s.innerText).join(' '))]; }) as [number, number];
      palabras += todas - enListas;
    };
    const llegar = async (titulo: string) => { await expect(page.getByRole('heading', { level: 1 })).toContainText(titulo); pantallas.push(new URL(page.url()).pathname.replace(/^\/(prendas|pedido)\/.+/, '/$1/…')); };

    // Mirar y elegir: lleva lo que ella quiera.
    await ir(page, '/');
    await llegar('Piezas casi únicas');
    await tocar(page.getByRole('main').getByRole('link', { name: 'Ver la selección' }));
    await llegar('La selección');
    await tocar(page.getByRole('link', { name: prenda.nombre }));
    await llegar(prenda.nombre);
    await leer(page.locator('.ficha-datos'));
    const mirar = segundos();

    // Comprar: desde que la suma a la bolsa hasta que queda confirmada.
    await tocar(page.getByRole('button', { name: 'Sumar a la bolsa' }));
    await leer(page.getByRole('dialog'));
    await tocar(page.getByRole('dialog').getByRole('link', { name: 'Continuar con la compra' }));
    await llegar('Tu compra');
    const datos = otra();
    await escribir('Nombre y apellido', 'Carla Fernández');
    await escribir('Mail', datos.mail);
    await escribir('Teléfono', datos.telefono);
    await tocar(page.locator('.compra-pasos').getByText(entrega, { exact: true }));
    if (campos > 3) {
      await escribir('Calle y número', 'Calle de prueba 1234');
      await escribir('Localidad', 'Localidad de prueba');
      toques += 2; llenados++;
      await page.getByLabel('Provincia').selectOption('Tucumán');
    } else await tocar(page.locator('.compra-pasos').getByText('Transferencia', { exact: true })); // Con envío es el único medio y ya viene elegido.
    await leer(page.locator('.compra'));
    // Lo que cuesta se sabe antes de confirmar y es lo mismo que después.
    await expect(page.locator('.cuentas-total')).toContainText('$ 12.500');
    await expect(page.locator('.cuentas')).toContainText(campos > 3 ? 'A coordinar' : 'Sin costo');
    await tocar(page.getByRole('button', { name: 'Confirmar el pedido' }));
    await llegar('Gracias, Carla.');
    await expect(page.getByText('Transferí $ 12.500')).toBeVisible();

    expect(pantallas).toEqual(['/', '/prendas', '/prendas/…', '/compra', '/pedido/…']);
    expect(llenados).toBe(campos);
    const comprar = segundos() - mirar;
    test.info().annotations.push({ type: 'medida', description: `${entrega}: ${llenados} datos para completar; comprar lleva unos ${Math.round(comprar)} s y, contando desde la portada, ${Math.round(segundos())} s (${toques} toques, ${letras} letras y ${palabras} palabras en total)` });
    expect(comprar).toBeLessThan(120);
  });
}
