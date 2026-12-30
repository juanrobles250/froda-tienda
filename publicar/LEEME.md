# La tienda en internet

Cómo se publica, cómo se cuida y qué hacer si algo falla. Los comandos se corren en esta carpeta, en la computadora de quien cuida el sistema.

## Dónde está cada cosa

| Qué | Dónde | Plan |
|---|---|---|
| El sitio y el panel | Vercel, en São Paulo | Gratis |
| Los datos y las fotos | Supabase, en São Paulo, en un proyecto propio (`froda-tienda`) | Gratis |
| Las copias de seguridad | Vercel Blob, en São Paulo: en otra empresa que los datos | Gratis |
| El código | GitHub, en `juanrobles250/froda`, privado | Gratis |

Para que las dos partes de una compra estén cerca, el sitio y la base están en la misma ciudad.

Las claves están en `.env.publicada`, solo en esta computadora, y en Vercel. No van a GitHub, ni a OneDrive, ni a un chat. Quien las tiene puede leer y cambiar todo.

## La primera vez

1. Entrar a las dos cuentas de FRODA. Cada comando abre el navegador:
   `npx supabase@3.8.0 login` y `npx vercel@69.10.0 login`
2. `npm run publicar:instalar -- base` crea el proyecto de Supabase, le pone las tablas, el usuario con el que se conecta el sitio y el depósito de las fotos.
3. `npm run publicar:instalar -- sitio <nombre>` crea el proyecto de Vercel, el depósito de las copias y las claves. El nombre es el principio de la dirección, y al terminar dice cuál quedó: si ese nombre ya lo usa otra persona, Vercel le agrega algo atrás. **Las etiquetas llevan impresa esa dirección:** se elige antes de imprimirlas, y no se cambia. Si dice que Vercel todavía no la sabe, se espera un minuto y se corre de nuevo.
4. `git push origin tienda:main` y `npm run publicar:subir`: arma la tienda en esta computadora y la pone en línea.
5. `npm run publicar:base -- cargar "ruta/al/archivo.md"` pone el stock del panel anterior. Entra todo o no entra nada. Con `--fotos "carpeta"` lleva también las fotos; si aparecen después, se suman con `npm run publicar:base -- fotos "archivo.md" "carpeta"`.
6. `npm run publicar:base -- acceso <mail> <nombre>` abre en el navegador la página para que la primera persona elija su contraseña. A las demás se las suma desde el panel, en **Equipo**: el panel da un enlace para cada una.
7. `npx vercel@69.10.0 crons run /tareas/del-dia` guarda la primera copia, y `npm run publicar:base -- revisar` mira que esté todo como tiene que estar.

Los pasos 2 y 3 anotan cada cosa apenas la hacen: si algo se corta, se corren de nuevo y siguen desde ahí. Nunca tocan un proyecto que no crearon ellos.

La tienda nace **cerrada al público**: la ve solo el equipo. Se abre y se cierra desde el panel, en Ajustes.

## Con cada cambio

1. El cambio va a la rama `tienda`, y GitHub lo prueba entero.
2. Si agrega algo a la base, antes de publicar: `npm run publicar:base -- preparar`. Guarda una copia y aplica lo que falta. Si se olvida, no se publica, lo dice, y sigue andando la versión anterior. Desde ese momento, todo lo que se publique tiene que llevar ese archivo de la base, también un arreglo urgente: sin él tampoco se publica.
3. Con todo en verde: `git push origin tienda:main` y `npm run publicar:subir`. Publica solo si GitHub dio en verde exactamente eso.
4. `npm run publicar:base -- revisar`.

La cuenta de Vercel es de FRODA y no está unida a GitHub: esa cuenta de GitHub ya publica otro proyecto desde otra de Vercel, y al unirla a esta dejaría de hacerlo. Por eso el sitio se arma acá y se sube armado, sin el código.

**Los archivos de `base/migraciones` ya publicados no se cambian.** Lo nuevo va en otro archivo, con el número que sigue, y tiene que convivir con la versión anterior del programa: se agrega primero, y lo que ya no se usa se saca en un cambio posterior.

## Si algo falla

| Qué pasa | Qué hacer |
|---|---|
| Algo anda mal desde la última publicación | Se vuelve a la anterior: ver «Volver a la versión anterior» |
| No se sabe qué fue | `npm run publicar:base -- fallas` muestra lo que falló en el último mes, sin datos de nadie. En Vercel, el registro completo dura una hora |
| Todas las páginas dicen que algo falló | La base puede estar en pausa: el plan gratis la duerme si pasa una semana sin uso. La tarea de cada noche la mantiene despierta. Si igual se pausó, se reactiva desde supabase.com |
| El sitio contesta que está en pausa | Se pasó un límite del plan gratis de Vercel. Vuelve solo cuando empieza otro período, o al cambiar de plan |
| Se publicó, pero el sitio sigue mostrando la versión anterior | Antes se había vuelto atrás: ver «Volver a la versión anterior» |
| Hoy avisa que hace días que no se guarda una copia | `npx vercel@69.10.0 crons run /tareas/del-dia` y después `npm run publicar:base -- fallas` |
| Nadie puede entrar al panel | `npm run publicar:base -- acceso <mail> <nombre>` |
| Se borró o se cambió algo por error, y no se puede arreglar desde el panel | Se vuelve a una copia: ver «Las copias de seguridad» |
| Se perdió el proyecto de Supabase | Ver «Si se pierde la base» |
| Se filtró una clave | Ver «Las claves» |

### Volver a la versión anterior

1. `npx vercel@69.10.0 list --environment production` muestra las versiones publicadas, la última primero.
2. `npx vercel@69.10.0 rollback <dirección de la anterior>`. Tarda segundos. El plan gratis deja volver solo a la inmediata anterior.
3. Se corrige con un cambio nuevo, por el camino de siempre.
4. **Después de volver atrás, Vercel deja de poner en línea lo que se publica.** La versión corregida se pone a mano, una vez: `npx vercel@69.10.0 promote <dirección de la nueva>`. Desde ahí vuelve a ser automático.

Esto cambia el programa y no los datos. Si se publicó algo que le agregó cosas a la base, la versión anterior sigue andando igual: por eso lo nuevo convive con lo viejo.

## Las copias de seguridad

Cada noche, entre las 4 y las 5, se guarda una con todos los datos. Quedan las de las últimas cinco semanas y la primera de cada mes durante trece meses. Tienen datos de clientas: se cuidan igual que la base.

No llevan **las contraseñas** ni **las fotos**, que están solo en Supabase: conviene guardar los originales.

Están en la misma cuenta de Vercel que el sitio: quien entre a esa cuenta las puede borrar. Por eso, cada tanto conviene guardar una en esta computadora: `npm run publicar:base -- copia`. Queda en `datos-copias`, que no va a GitHub.

**Para bajar una de las que guarda Vercel:** en vercel.com, en el proyecto, Storage, el depósito que termina en `-copias`, y ahí la carpeta `copias`. El nombre dice el día y la hora. Se deja en `datos-copias`.

### Volver a una copia

1. `npm run publicar:base -- recuperar datos-copias/<archivo> --reemplazar`. Entra todo o no entra nada, y mientras tanto la tienda sigue con lo que había.
2. Todas las personas entran de nuevo, con la contraseña de siempre. Lo que se cargó después de esa copia ya no está en la tienda.
3. Lo que había no se borra: queda apartado al lado, donde el sitio no llega, por si hace falta mirar algo. Cuando está todo bien se borra, porque tiene datos de clientas: `npm run publicar:base -- apartado --borrar`. La revisión lo recuerda hasta entonces.
4. **Si alguna clienta había pedido que se borren sus datos después de esa copia, con ella vuelven.** El comando dice quiénes son, y hay que borrarlos otra vez desde el panel.

### Si se pierde la base

Con una copia se arma la tienda en un proyecto nuevo:

1. En `.env.publicada` se borran los renglones `CLAVE_DUENA`, `PROYECTO`, `DUENA`, `TIENDA_BASE`, `TIENDA_FOTOS` y `TIENDA_FOTOS_LLAVE`. Si el proyecto anterior todavía figura en Supabase, primero se le cambia el nombre.
2. `npm run publicar:instalar -- base` crea el proyecto nuevo.
3. `npm run publicar:base -- recuperar datos-copias/<archivo>`
4. `npm run publicar:instalar -- sitio` le pasa al sitio las claves nuevas, y se publica otra vez: `npx vercel@69.10.0 redeploy <dirección de la última versión>`.
5. Las contraseñas no están en la copia: `npm run publicar:base -- acceso <mail> <nombre>` para quien administra, y esa persona les da un enlace a las demás desde Equipo.
6. Las fotos se cargan de nuevo desde los originales.

## Las claves

| En `.env.publicada` | Para qué | Cómo se cambia |
|---|---|---|
| `DUENA`, `CLAVE_DUENA` | La dueña de la base. No está en Vercel | En Supabase, en la configuración de la base, y después en los dos renglones de acá |
| `TIENDA_BASE` | El usuario del sitio. No puede cambiar cómo está hecha la base, pero sí todo lo que hace la tienda, y leer los mails y las contraseñas cifradas: se cuida como las demás | Se borra ese renglón y se corren de nuevo los pasos 2 y 3. La anterior deja de servir en el momento: hasta publicar otra vez, la tienda no anda |
| `TIENDA_FOTOS_LLAVE` | El depósito de las fotos | En Supabase se crea otra llave secreta y se borra la vieja. Acá se borra ese renglón y se corren de nuevo los pasos 2 y 3 |
| `TIENDA_SECRETO` | Convierte la dirección de cada visita en una huella que no se puede leer, para los topes de intentos | Se borra ese renglón y se corre el paso 3 |
| `CRON_SECRET` | La tarea de cada noche | Igual |

Después de cambiar una, hay que publicar otra vez para que el sitio la tome: `npx vercel@69.10.0 redeploy <dirección de la última versión>`. Cada versión se queda con las claves que tenía cuando se publicó: después de cambiar una, no se puede volver a una versión de antes.

## Los límites

El plan gratis de Vercel es para uso personal o académico, no para vender. Cada mes da 100 GB de tráfico, un millón de visitas a la función y 4 horas de procesador; el de Supabase, 500 MB de datos, 1 GB de fotos y 5 GB de tráfico. Consultado el 25/12/2026.

**Para mudarla:** la base es un PostgreSQL común, las fotos son archivos y el sitio corre en cualquier servidor con Node. Cambian los archivos `*-en-linea.server.ts` de `app/infraestructura` y `publicar/funcion.mjs`. El resto queda igual.
