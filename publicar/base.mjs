// Uso: npm run publicar:base -- <qué>
//   preparar                                   aplica los cambios que a la base le faltan (antes guarda una copia)
//   cargar <archivo> [--fotos <carpeta>]       el stock del panel anterior, en una base vacía
//   fotos <archivo> <carpeta>                  las fotos del panel anterior, si aparecen después
//   acceso <mail> <nombre>                     el enlace de quien administra, que se abre en el navegador
//   revisar                                    mira que el sitio publicado esté como tiene que estar
//   copia                                      una copia de seguridad en esta computadora
//   fallas                                     lo que falló en el último mes
//   recuperar <archivo> [--reemplazar]         vuelve la tienda a como estaba en una copia; si la base ya se usa, aparta lo que hay
//   apartado [--borrar]                        lo que quedó al lado después de recuperar una copia
// Se conecta con lo que dice `.env.publicada`, que está solo en esta computadora: no va a GitHub, ni a OneDrive, ni a un chat.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { runnerImport } from 'vite';

const DATOS = process.env.PUBLICADA ?? '.env.publicada', COPIAS = 'datos-copias';
const cortar = (por) => { console.error(por); process.exit(1); };
const args = process.argv.slice(2);
const sacar = (cual) => { const i = args.indexOf(cual); return i < 0 ? null : (args.splice(i, 2)[1] ?? ''); };
const carpeta = sacar('--fotos');
const hayQue = (cual) => { const i = args.indexOf(cual); if (i >= 0) args.splice(i, 1); return i >= 0; };
const [reemplazar, borrar] = [hayQue('--reemplazar'), hayQue('--borrar')];
const [que, uno, ...resto] = args;
if (!existsSync(DATOS)) cortar(`Falta ${DATOS}, con los datos para conectarse. Está explicado en publicar/LEEME.md.`);
process.loadEnvFile(DATOS);
const falta = ['DUENA', 'TIENDA_FOTOS', 'TIENDA_FOTOS_LLAVE', 'SITIO'].filter((k) => !process.env[k]);
if (falta.length) cortar(`A ${DATOS} le falta: ${falta.join(', ')}.`);
const archivo = () => (uno && existsSync(uno) ? uno : cortar('Falta el archivo, o no está ahí.'));

const traer = async (m) => (await runnerImport(m, { configFile: false })).module;
const m = await traer('./publicar/base.ts');
const { fotosEnLinea } = await traer('./app/infraestructura/fotos-en-linea.server.ts');
const { conexion, cerrar } = (await traer('./app/infraestructura/base-en-linea.server.ts')).abrirBaseEnLinea(process.env.DUENA);
const deAntes = (c) => (c ? (existsSync(c) ? { carpeta: c, deposito: fotosEnLinea({ url: process.env.TIENDA_FOTOS, llave: process.env.TIENDA_FOTOS_LLAVE }) } : cortar('No encuentro la carpeta de las fotos.')) : null);
const HACE = {
  preparar: () => m.preparar(conexion, COPIAS),
  cargar: () => m.cargar(conexion, archivo(), deAntes(carpeta)),
  fotos: () => m.sumarFotos(conexion, archivo(), deAntes(resto[0]) ?? cortar('Falta la carpeta de las fotos.')),
  async acceso() {
    // Con ese enlace se administra la tienda: no se crea si en la dirección contesta otra cosa.
    if (!(await (await traer('./publicar/revisar.ts')).esLaTienda(process.env.SITIO))) throw new Error(`En ${process.env.SITIO} no contesta la tienda. Fijate que esté publicada y que esa sea su dirección.`);
    const enlace = `${process.env.SITIO}${await m.acceso(conexion, { mail: uno ?? '', nombre: resto.join(' ') })}`;
    // Quien tenga el enlace entra. Por eso no se escribe acá: se abre en el navegador de esta computadora.
    const [abrir, con] = process.env.BROWSER ? [process.env.BROWSER, []] : { win32: ['rundll32', ['url.dll,FileProtocolHandler']], darwin: ['open', []] }[process.platform] ?? ['xdg-open', []];
    spawn(abrir, [...con, enlace], { detached: true, stdio: 'ignore' }).unref();
    return 'Se abrió en el navegador la página para elegir la contraseña. El enlace sirve una sola vez y vence en tres días.';
  },
  async revisar() {
    const { bien, mal } = await (await traer('./publicar/revisar.ts')).revisar(conexion, { sitio: process.env.SITIO, fotos: process.env.TIENDA_FOTOS, llave: process.env.TIENDA_FOTOS_LLAVE });
    console.log(bien.map((x) => `  bien  ${x}`).join('\n'));
    if (mal.length) throw new Error(mal.map((x) => `  MAL   ${x}`).join('\n'));
    return 'Está todo como tiene que estar.';
  },
  copia: async () => `Se guardó en ${await m.guardarCopia(conexion, COPIAS)}. Tiene datos de las clientas.`,
  fallas: () => m.fallas(conexion),
  recuperar: () => m.recuperar(conexion, archivo(), reemplazar),
  apartado: () => m.apartado(conexion, borrar),
};
if (!Object.hasOwn(HACE, que ?? '')) cortar(`Falta decir qué: ${Object.keys(HACE).join(', ')}.`);
try { console.log(await HACE[que]()); } catch (e) { console.error(e.message); process.exitCode = 1; } finally { await cerrar(); }
