// R11, R13 y R14: lo que piden la ley y la Disposición 954/2025, y los textos que escribe FRODA.
import { comoEquipo, completar, confirmar, expect, ir, otra, perderLaRespuesta, prendaNueva, sumar, test } from './tienda.ts';

test('el botón de arrepentimiento está a la vista apenas se entra, no pide cuenta, da un código y le llega a FRODA', async ({ page, tienda, context }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de la norma');
  const enlace = page.getByRole('link', { name: 'Botón de arrepentimiento' }).first();
  for (const ruta of ['/prendas', `/prendas/${prenda.slug}`, '/bolsa', '/consultas', '/']) {
    await ir(page, ruta);
    await expect(enlace, ruta).toBeInViewport({ ratio: 1 });
  }
  await enlace.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Botón de arrepentimiento');
  await page.getByRole('textbox', { name: 'Nombre y apellido' }).fill('Lidia Prueba');
  await page.getByRole('textbox', { name: 'Mail' }).fill('lidia@prueba.test');
  await page.getByRole('textbox', { name: 'Teléfono' }).fill('381 555 0123');
  await page.getByRole('button', { name: 'Pedir la devolución' }).click();
  const codigo = (await page.getByText(/^A-[0-9A-F]{10}$/).textContent())!;
  await comoEquipo(context, tienda);
  await ir(page, '/panel/arrepentimientos');
  await expect(page.getByRole('main')).toContainText(codigo);
  await expect(page.getByRole('main')).toContainText('Lidia Prueba');
});

test('si se corta al pedir la devolución y lo manda de nuevo, es un solo pedido con un solo código', async ({ page, tienda, context }) => {
  await ir(page, '/arrepentimiento');
  await page.getByRole('textbox', { name: 'Nombre y apellido' }).fill('Mirta Prueba');
  await page.getByRole('textbox', { name: 'Mail' }).fill('mirta@prueba.test');
  await page.getByRole('textbox', { name: 'Teléfono' }).fill('381 555 0124');
  const perdidas = await perderLaRespuesta(page, '/arrepentimiento');
  const pedir = page.getByRole('button', { name: 'Pedir la devolución' });
  await pedir.click();
  await expect(page.getByRole('alert')).toContainText('No pudimos mandarlo.');
  expect(perdidas()).toBe(1);
  await expect(page.getByRole('textbox', { name: 'Mail' })).toHaveValue('mirta@prueba.test');
  await pedir.click();
  const codigo = (await page.getByText(/^A-[0-9A-F]{10}$/).textContent())!;
  await comoEquipo(context, tienda);
  await ir(page, '/panel/arrepentimientos');
  const suya = page.locator('.devolucion').filter({ hasText: 'Mirta Prueba' });
  await expect(suya).toHaveCount(1);
  await expect(suya).toContainText(codigo);

  // Al resolverla sin señal, el panel avisa y la lista sigue ahí.
  await context.setOffline(true);
  await suya.getByRole('button', { name: 'Marcar como resuelta' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'No pudimos guardar el cambio.' })).toBeInViewport({ ratio: 1 });
  await expect(suya).toContainText(codigo);
  await context.setOffline(false);
  await suya.getByRole('button', { name: 'Marcar como resuelta' }).click();
  await expect(suya).toContainText('Resuelta el');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('si quien pide la devolución no es quien compró, el panel lo dice y no ofrece escribirle', async ({ page, tienda, context }) => {
  const prenda = await prendaNueva(tienda, 'Blusa con dueña');
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  await completar(page, { ...otra(), nombre: 'Clienta Dueña', mail: 'duena@prueba.test', telefono: '381 555 7001' });
  await page.getByText('Retiro en el showroom').click();
  await page.locator('.compra-pasos').getByText('Transferencia').click();
  await confirmar(page);
  await expect(page).toHaveTitle(/Pedido \d+/);
  const pedido = /Pedido (\d+)/.exec(await page.title())![1]!;
  const pide = async (nombre: string, mail: string, telefono: string, numero: string) => { const r = await page.request.post('/arrepentimiento', { form: { nombre, mail, telefono, pedido: numero }, headers: { Origin: tienda.url } }); expect(r.status()).toBe(200); };
  await pide('Clienta Dueña', 'duena@prueba.test', '0381 15 555 7001', pedido);
  await pide('Clienta Impostora', 'impostora@prueba.test', '3814440000', pedido);
  await pide('Clienta Mudada', 'mail-nuevo@prueba.test', '3815557001', pedido);
  await pide('Clienta Confundida', 'confundida@prueba.test', '3814440001', '987654');

  await comoEquipo(context, tienda);
  await ir(page, '/panel/arrepentimientos');
  const de = (nombre: string) => page.locator('.devolucion').filter({ hasText: nombre });
  for (const [nombre, aviso, whatsapp] of [['Clienta Dueña', '', 1], ['Clienta Impostora', 'Ni el mail ni el teléfono son los del pedido. Antes de devolver nada', 0], ['Clienta Mudada', 'El mail no es el del pedido.', 1], ['Clienta Confundida', 'No hay ningún pedido con ese número.', 1]] as const) {
    await expect(de(nombre).locator('.error'), nombre).toHaveCount(aviso ? 1 : 0);
    if (aviso) await expect(de(nombre).locator('.error')).toContainText(aviso);
    await expect(de(nombre).getByRole('link', { name: 'WhatsApp' }), nombre).toHaveCount(whatsapp);
  }
  await de('Clienta Impostora').getByRole('link', { name: 'Ver la venta' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Venta ${pedido}`);
  await expect(page.getByRole('heading', { name: 'Clienta Dueña' })).toBeVisible();
});

test('lo que FRODA escribe en los ajustes se ve en cambios y en consultas; lo que falta queda entre corchetes', async ({ page, tienda, context }) => {
  await ir(page, '/consultas');
  const datos = page.locator('.ficha-datos-contacto');
  for (const falta of ['[MAIL DE ATENCIÓN]', '[ÁREA RESPONSABLE]', '[HORARIO DE ATENCIÓN]']) await expect(datos).toContainText(falta);
  await comoEquipo(context, tienda);
  await ir(page, '/panel/ajustes');
  await page.getByRole('textbox', { name: 'Mail de atención' }).fill('atencion@prueba.test');
  await page.getByRole('textbox', { name: 'Quién responde los reclamos' }).fill('Área de prueba');
  await page.getByRole('textbox', { name: 'Horario de atención' }).fill('Horario de prueba');
  await page.getByRole('textbox', { name: 'Política de cambios' }).fill('Primer renglón.\nSegundo renglón. <img src="x" onerror="window.entro=1">');
  await page.getByRole('button', { name: 'Guardar los ajustes' }).click();
  await expect(page.getByText('Guardamos los cambios.')).toBeVisible();

  await ir(page, '/consultas');
  await expect(datos).toContainText('Área de prueba');
  await expect(datos).toContainText('Horario de prueba');
  await expect(datos.getByRole('link', { name: 'atencion@prueba.test' })).toHaveAttribute('href', 'mailto:atencion@prueba.test');
  await expect(datos).toContainText('+54 9 ');
  await ir(page, '/cambios');
  const politica = page.locator('.renglones').first();
  expect(await politica.innerText()).toBe('Primer renglón.\nSegundo renglón. <img src="x" onerror="window.entro=1">');
  expect(await page.evaluate(() => 'entro' in window)).toBe(false);
});
