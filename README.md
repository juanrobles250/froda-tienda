# Tienda online de FRODA

> Proyecto en desarrollo. Versión pública del código, sin datos reales: las prendas, precios y personas de prueba son inventados.

Hecho con React, React Router, TypeScript, PostgreSQL, Vitest y Playwright.

Tienda de ropa a medida y el sistema con el que se maneja, en uno solo: catálogo, bolsa, compra con envío o retiro, citas en el showroom y cuenta de la clienta; y el panel del equipo, con stock, ventas de todos los canales, clientas, citas, finanzas y caja. Hay un solo stock: lo que se vende en el showroom deja de ofrecerse en la web, y al revés.

Las citas se piden por la web y ocupan el horario en el momento. Los días y las horas los carga el equipo, en `/panel/citas/horarios`: mientras no haya ninguno, la tienda ofrece coordinar por WhatsApp.

Hay dos tiendas con el mismo programa: la de esta computadora, **de prueba** y con datos inventados, y la de internet, que se publica como cuenta [`publicar/LEEME.md`](publicar/LEEME.md). Los precios, los talles y las condiciones que FRODA todavía no definió se ven entre corchetes, como `[PRECIO]`.

## Ponerla en marcha

Hace falta Node 22.22 o más nuevo. Las pruebas de GitHub usan la versión de `.node-version`.

| Comando | Qué hace |
|---|---|
| `npm install` | Baja lo necesario, la primera vez |
| `npm run sembrar -- --de-cero` | Carga 15 prendas y horarios de prueba para las citas, con las fotos de la marca, y borra lo anterior. Con `--fotos <carpeta>` se indica dónde están. Las fotos no están en el repositorio: en una computadora que no las tiene se dibujan unas inventadas |
| `npm run sembrar -- --de-cero --con-datos` | Lo mismo, y además llena la tienda con datos inventados: más prendas con precio y talle, seis meses de ventas, clientas con sus cuentas, citas, gastos y caja |
| `npm run build` | Compila |
| `npm start` | La abre en `http://localhost:4180` |
| `npm run celular` | Lo mismo, y además muestra una dirección para abrirla desde un teléfono en la misma red Wi-Fi. Mientras esté abierta, entra cualquiera que esté en esa red, también al panel: solo con datos de prueba |

El panel está en `/panel`. Las cuentas de prueba, una del equipo y una de clienta, están en `semilla/cuentas.json`. Los mails no salen: se leen en `/prueba/correo`.

Los datos quedan en `datos/` y los abre un solo programa a la vez: hay que apagar la tienda antes de volver a sembrar.

## Probarla

| Comando | Qué prueba |
|---|---|
| `npm run tipos` | Tipos |
| `npm run prueba:unidad` | Reglas de la tienda y que ninguna capa dependa de lo que no debe |
| `npm run prueba:modulo` | Base de datos: reservas, compra, ventas, cambios, citas, finanzas, permisos, cuentas, el pase desde froda-sistema, mucha gente a la vez sobre Postgres y miles de operaciones al azar contra un modelo propio |
| `npm run prueba:postgres` | Las de base de datos otra vez, en un PostgreSQL como el de internet: otra versión y con menos permisos. Tarda unos cuatro minutos |
| `npm run prueba:navegador` | La tienda entera en Chrome y en el motor de Safari, a tamaño de celular |
| `npm run prueba:publicada` | Lo mismo que se sube a Vercel, con el depósito de fotos y el de copias imitados al lado: las direcciones, las cabeceras, la tienda cerrada, la copia de cada noche y qué pasa cuando algo de afuera no anda |
| `npm run prueba:vercel` | Que el programa de Vercel la arme igual. Solo en Linux o Mac |

Las de navegador levantan sus propias tiendas con copias de los datos, que se arman solos la primera vez de cada día: no tocan `datos/`. La de velocidad conviene correrla sola: `npx playwright test velocidad --project=velocidad --workers=1`.

Cualquiera puede correr como si fuera otro momento, por ejemplo un feriado: `$env:RELOJ='2027-01-01T10:00'` antes del comando, y `$env:RELOJ=''` para volver a la hora de verdad.

Después de tocar algo que mueve prendas, plata o citas conviene una tanda larga de operaciones al azar, con otras semillas. En PowerShell: `$env:SEMILLAS='100-130'; $env:PASOS='300'; npx vitest run --project modulo azar`. Si algo no coincide, dice en qué paso y se repite con la misma semilla.

La primera vez, en una computadora nueva, hay que bajar los navegadores: `npx playwright install chromium webkit`. Ese comando borra los de otros proyectos que usen otra versión de Playwright; para que los deje, antes va `$env:PLAYWRIGHT_SKIP_BROWSER_GC=1` en la misma ventana de PowerShell.

## Cada cambio se prueba solo

Con cada cambio que se sube, GitHub baja el proyecto en una computadora limpia y corre todo: tipos, reglas, base de datos, la tienda entera en Chrome y en el motor de Safari, y la que se publica. Tarda unos siete minutos. Los pasos están en `.github/workflows/pruebas.yml`.

- **Dónde se mira:** en la solapa [Actions](https://github.com/juanrobles250/froda/actions) del repositorio, y en la marca que queda al lado de cada cambio: verde si pasó todo, roja si algo falló.
- **Si algo falla:** la página de esa corrida dice qué prueba fue, y abajo, en "Artifacts", quedan por siete días las capturas de la pantalla.
- **Cómo se trabaja:** los cambios van a la rama `tienda`. A `main` pasan cuando están en verde. `main` es la versión buena, y `npm run publicar:subir` la pone en línea: solo si GitHub la dio en verde.

No usa claves, ni fotos de FRODA, ni datos de nadie. La velocidad también se mide, en una computadora para ella sola.

## Cómo está armada

Las dependencias van siempre hacia adentro: `rutas`, `presentacion` e `infraestructura` → `aplicacion` → `dominio`. Una prueba lo controla.

| Carpeta | Qué hay |
|---|---|
| `app/dominio` | Reglas: prendas, bolsa, pedido, entrega, citas, plazos, fotos y textos. No conoce la base ni la pantalla |
| `app/aplicacion` | Lo que se puede hacer (confirmar un pedido, recibir una foto) y los puertos que necesita |
| `app/infraestructura` | Base de datos, archivos, cuentas y mails |
| `app/presentacion` | Componentes, estilos, letras y el dibujo del logo |
| `app/rutas` | Una pantalla por archivo |
| `base/migraciones` | Tablas, reglas y permisos en SQL. Cada operación es una función y la base controla quién puede usarla |
| `semilla` | Prendas y cuentas de prueba, los datos inventados con los que se llena y las fotos que se dibujan si no están las de FRODA |
| `pase` | Los datos de los paneles anteriores: cómo se sacan y cómo entran |
| `servidor` | El servidor local, y cómo atiende un pedido cualquiera de los dos |
| `publicar` | Todo lo de internet: cómo se arma, se instala, se revisa, se copia y se recupera |

La reserva se resuelve en la base, con una restricción que impide tomar dos veces la misma unidad. Cada operación que mueve prendas o plata lleva un número de intento: repetirla porque no llegó la respuesta no la hace dos veces.

## Traer los datos del panel anterior

Se hace una sola vez, el día que la tienda reemplaza a los otros paneles. Hasta entonces se puede ensayar en esta computadora, las veces que haga falta: nada de esto se conecta a ningún lado, y el archivo no se cambia.

**El stock del panel que se usa hoy**, el hecho con ChatGPT:

1. En ese panel se exportan los datos. Sale un archivo `.md`, con costos y precios de verdad: no se copia adentro de esta carpeta. Quien lo hizo tiene además la carpeta de las fotos.
2. `npm run pasar -- "ruta/al/archivo.md" --fotos "ruta/a/las/fotos" --de-cero` arma una tienda aparte, en `datos-pase/`, y cuenta qué entró y qué falta confirmar. Sin las fotos también anda. Al final dice una sola vez la contraseña para entrar al panel.
3. Las prendas conservan su código y entran sin publicar. La foto que tenían queda de referencia, solo para el equipo. Lo que el archivo no dice va entre corchetes, y se completa desde Stock, en Resumen.

Hoy ese archivo trae prendas, y ninguna venta ni caja. Si el día de pasar los datos trae algo más, no carga nada y lo dice.

**Las clientas y las ventas de `froda-sistema`**, si hicieran falta:

1. `pase/sacar.sql` se pega en el editor SQL de froda-sistema, en Supabase. Solo lee. El resultado se guarda como un archivo `.json` en la carpeta `pase`, que el repositorio ignora. Tiene datos de clientas: no va a un chat ni a OneDrive, y se borra cuando el pase está hecho.
2. `npm run pasar -- pase/archivo.json` arma la tienda del ensayo y dice qué pasó, qué falta completar y qué ventas conviene mirar. Con `--entregadas-hasta 2026-12-31`, las ventas pagas que no tienen anotada la entrega se dan por entregadas hasta ese día.

En los dos entra todo o no entra nada: antes de terminar se compara contra el archivo (el stock etiqueta por etiqueta; cada venta, cada mes y cada caja) y, si algo no da igual, se deshace. La tienda del ensayo no se abre a la red Wi-Fi, y su carpeta se borra cuando el pase está hecho. En la de internet, el stock entra con `npm run publicar:base -- cargar`, que usa lo mismo.

**Antes de subir cambios**, con datos de verdad en la computadora: `npm run sin-reales -- "ruta/al/archivo.md"` busca en todo lo que iría al repositorio los nombres, las notas, los mails y los montos de ese archivo.

## Qué falta para abrirla al público

- Precios, talles, zonas y costos de envío, datos para transferir, días y horarios de las citas, horario de atención, devoluciones y razón social. Al abrirla desde Ajustes, el panel dice qué falta.
- Las fotos de las prendas que vienen del panel anterior.
- Un servicio de mails, para que las clientas tengan cuenta y les lleguen los avisos. Mientras no haya, la tienda no los promete.
- Revisión legal, y una prueba en teléfonos reales y dentro de Instagram.
