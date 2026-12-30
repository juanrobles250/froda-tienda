import type { Locator, Page } from '@playwright/test';
import { abrirMail, CLAVE, clienta, comoEquipo, completar, confirmar, crearCuenta, enElPedido, expect, guardarClave, ir, otra, prendaNueva, sesion, sumar, test } from './tienda.ts';

const entrar = async (p: Page, mail: string, clave: string) => { await p.getByRole('textbox', { name: 'Mail' }).fill(mail); await p.getByLabel('Contraseña').fill(clave); await p.getByRole('button', { name: 'Entrar', exact: true }).click(); };

test('crear la cuenta, elegir la contraseña desde el mail, guardar los datos y comprar con todo completo', async ({ page, tienda }) => {
  const { mail } = otra();
  await ir(page, '/cuenta/crear');
  await page.getByRole('textbox', { name: 'Mail' }).fill('sin arroba');
  await page.getByRole('button', { name: 'Crear la cuenta' }).click();
  await expect(page.getByRole('textbox', { name: 'Mail' })).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('textbox', { name: 'Mail' })).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Contraseña' })).toHaveCount(0); // Con solo saber un mail no se le pone una contraseña.
  await page.getByRole('textbox', { name: 'Mail' }).fill(mail);
  await page.getByRole('button', { name: 'Crear la cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Revisá tu mail' })).toBeVisible();
  await abrirMail(page, mail, 'Terminá de crear tu cuenta en FRODA');
  await guardarClave(page, 'corta');
  await expect(page.getByRole('textbox', { name: 'Contraseña' })).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('textbox', { name: 'Contraseña' })).toBeFocused();
  await guardarClave(page, CLAVE);
  await expect(page.getByRole('heading', { name: 'Tu cuenta' })).toBeVisible(); // Entra sin volver a escribirla.

  await page.getByLabel('Nombre y apellido').fill('Carla Prueba');
  await page.getByLabel('Teléfono').fill(otra().telefono);
  await page.getByLabel('Calle y número').fill('Calle de prueba 123');
  await page.getByLabel('Localidad').fill('Localidad de prueba');
  await page.getByLabel('Provincia').selectOption('Tucumán');
  await page.getByRole('button', { name: 'Guardar mis datos' }).click();
  await expect(page.getByText('Guardamos tus datos.')).toBeVisible();

  const prenda = await prendaNueva(tienda, 'Blusa con cuenta');
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  await expect(page.getByRole('textbox', { name: 'Mail' })).toHaveValue(mail);
  await page.getByText('Envío a coordinar').click();
  await expect(page.getByLabel('Calle y número')).toHaveValue('Calle de prueba 123');
  await confirmar(page);
  await enElPedido(page);
  await expect(page.getByText('Este pedido está guardado en tu cuenta.')).toBeVisible();
  await ir(page, '/cuenta');
  await expect(page.getByRole('heading', { name: 'Hola, Carla.' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Pedido \d+$/ })).toHaveCount(1);

  // Con el pedido en curso, la cuenta no se borra y se entiende por qué.
  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await expect(page.getByRole('dialog', { name: 'Borrar mi cuenta' })).toContainText('Tenés un pedido o una devolución en curso');
  await expect(page.getByRole('button', { name: 'Borrarla' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Entendido' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const e = await page.request.post('/cuenta', { form: { accion: 'borrar' }, headers: { Origin: tienda.url }, maxRedirects: 0 });
  expect(e.status()).toBe(409);
});

test('contraseña equivocada: no dice cuál de los dos está mal y conserva el mail', async ({ page }) => {
  await ir(page, '/cuenta/entrar');
  await entrar(page, 'nadie@prueba.test', 'otra cosa distinta');
  await expect(page.getByText('El mail o la contraseña no coinciden.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Mail' })).toHaveValue('nadie@prueba.test');
});

test('recuperar la contraseña cierra las otras sesiones y el enlace sirve una vez', async ({ page, tienda, browser }) => {
  const { mail } = otra();
  await crearCuenta(page, mail);

  const otroTelefono = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  await ir(otroTelefono, '/cuenta/olvide');
  await otroTelefono.getByRole('textbox', { name: 'Mail' }).fill(mail);
  await otroTelefono.getByRole('button', { name: 'Mandarme el enlace' }).click();
  await expect(otroTelefono.getByRole('heading', { name: 'Revisá tu mail' })).toBeVisible();
  await abrirMail(otroTelefono, mail, 'Elegí una contraseña nueva');
  const enlace = otroTelefono.url();
  await guardarClave(otroTelefono, 'otra frase larga de prueba');
  await expect(otroTelefono.getByRole('heading', { name: 'Tu cuenta' })).toBeVisible();

  await ir(page, '/cuenta');
  await expect(page.getByRole('heading', { name: 'Entrá a tu cuenta' })).toBeVisible();
  await entrar(page, mail, CLAVE);
  await expect(page.getByText('no coinciden')).toBeVisible();
  // Vuelve a tocar el enlace viejo. Donde ya entró, sigue a su cuenta; donde no, puede entrar con la que eligió o pedir otro.
  await ir(otroTelefono, new URL(enlace).pathname);
  await expect(otroTelefono.getByRole('heading', { name: 'Tu cuenta' })).toBeVisible();
  await ir(page, new URL(enlace).pathname);
  await expect(page.getByRole('heading', { name: 'El enlace venció' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Entrar', exact: true }).last()).toHaveAttribute('href', '/cuenta/entrar?volver=%2Fcuenta');
  await page.getByRole('link', { name: 'Pedir otro' }).click();
  await expect(page.getByRole('heading', { name: 'Elegí otra contraseña' })).toBeVisible();
  // Lo tenía abierto en dos lados: el segundo en guardar se entera de que ya se usó, y no cambia nada.
  await page.getByRole('textbox', { name: 'Mail' }).fill(mail);
  await page.getByRole('button', { name: 'Mandarme el enlace' }).click();
  await expect(page.getByRole('heading', { name: 'Revisá tu mail' })).toBeVisible();
  await abrirMail(page, mail, 'Elegí una contraseña nueva');
  const lado = await (await browser.newContext({ baseURL: tienda.url })).newPage();
  await ir(lado, new URL(page.url()).pathname);
  await guardarClave(page, 'una tercera frase larga');
  await expect(page.getByRole('heading', { name: 'Tu cuenta' })).toBeVisible();
  await guardarClave(lado, 'una cuarta frase larga');
  await expect(lado.getByRole('heading', { name: 'El enlace venció' })).toBeVisible();
  await lado.context().close();
  await otroTelefono.context().close();
});

test('un pedido hecho como invitada se suma solo a la cuenta de ese mail, y salir cierra la sesión', async ({ page, tienda, context, browser }) => {
  const prenda = await prendaNueva(tienda, 'Blusa de invitada');
  await sumar(page, prenda.slug);
  await ir(page, '/compra');
  await completar(page, { ...otra(), mail: clienta.mail });
  await page.getByText('Retiro en el showroom').click();
  await page.getByText('Transferencia', { exact: true }).click();
  await confirmar(page);
  await enElPedido(page);
  await expect(page).toHaveTitle(/Pedido \d+/);
  const numero = /Pedido (\d+)/.exec(await page.title())![1]!;
  await expect(page.getByRole('link', { name: 'Crear una cuenta con ese mail' })).toBeVisible();
  // Quien recibe el enlace y entra con otra cuenta lo ve, pero no se lo puede quedar.
  const ajena = await browser.newContext({ baseURL: tienda.url });
  await comoEquipo(ajena, tienda);
  const otraPersona = await ajena.newPage();
  await ir(otraPersona, new URL(page.url()).pathname);
  await expect(otraPersona.getByText('Se hizo con otro mail, así que no se puede sumar a tu cuenta.')).toBeVisible();
  await expect(otraPersona.getByRole('button', { name: /Sumarlo/ })).toHaveCount(0);
  await otraPersona.request.post(new URL(page.url()).pathname, { headers: { Origin: tienda.url } });
  await otraPersona.reload();
  await expect(otraPersona.getByText('Este pedido está guardado en tu cuenta.')).toHaveCount(0);
  await ajena.close();
  await context.addCookies((await (await sesion(tienda, 'clienta')).storageState()).cookies);
  await page.reload();
  const sumarlo = page.getByRole('button', { name: 'Sumarlo a mi cuenta' });
  await context.setOffline(true);
  await sumarlo.click();
  await expect(page.getByText('No pudimos sumarlo. Revisá tu conexión y probá de nuevo.')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('link', { name: 'Mandar el comprobante' })).toBeVisible();
  await context.setOffline(false);
  await sumarlo.click();
  await expect(page.getByText('Este pedido está guardado en tu cuenta.')).toBeVisible();
  await ir(page, '/cuenta');
  await expect(page.getByRole('link', { name: `Pedido ${numero}` })).toBeVisible();
  await page.getByRole('button', { name: 'Salir de mi cuenta' }).click();
  await expect(page).not.toHaveURL(/\/cuenta$/);
  await ir(page, '/cuenta');
  await expect(page.getByRole('heading', { name: 'Entrá a tu cuenta' })).toBeVisible();
});

test('borrar la cuenta pide confirmación y después no se puede entrar', async ({ page }) => {
  const { mail } = otra();
  await crearCuenta(page, mail);
  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await page.getByRole('button', { name: 'Conservar mi cuenta' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await page.getByRole('button', { name: 'Borrarla' }).click();
  await expect(page).not.toHaveURL(/\/cuenta$/);
  await ir(page, '/cuenta/entrar');
  await entrar(page, mail, CLAVE);
  await expect(page.getByText('no coinciden')).toBeVisible();
});

test('sin señal, "Mi cuenta" avisa al lado de cada botón y lo escrito sigue ahí', async ({ page, context }) => {
  await crearCuenta(page, otra().mail);
  await page.waitForLoadState('networkidle');
  const aviso = (donde: Locator) => expect(donde.getByText('No pudimos hacerlo. Revisá tu conexión y probá de nuevo.')).toBeInViewport({ ratio: 1 });
  const nombre = page.getByLabel('Nombre y apellido');
  await nombre.fill('Carla Prueba');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Guardar mis datos' }).click();
  await aviso(page.locator('section').filter({ has: nombre }));
  await expect(nombre).toHaveValue('Carla Prueba');
  await page.getByRole('button', { name: 'Salir de mi cuenta' }).click();
  await aviso(page.locator('.cuenta-salir'));
  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await page.getByRole('button', { name: 'Borrarla' }).click();
  await aviso(page.getByRole('dialog'));
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Conservar mi cuenta' }).click();
  await page.getByRole('button', { name: 'Guardar mis datos' }).click();
  await expect(page.getByText('Guardamos tus datos.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Hola, Carla.' })).toBeVisible();
});

test('quien es del equipo no borra su cuenta desde ahí: primero la tienen que sacar del equipo', async ({ page, tienda, context }) => {
  await comoEquipo(context, tienda);
  await ir(page, '/cuenta');
  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await expect(page.getByRole('dialog', { name: 'Borrar mi cuenta' })).toContainText('Con esta cuenta entrás al panel');
  await expect(page.getByRole('button', { name: 'Borrarla' })).toHaveCount(0);
  expect((await page.request.post('/cuenta', { form: { accion: 'borrar' }, headers: { Origin: tienda.url }, maxRedirects: 0 })).status()).toBe(409);
  await ir(page, '/panel');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});
