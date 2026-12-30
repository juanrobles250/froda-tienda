// Uso: npm run publicar:mirar
// Abre en esta computadora lo mismo que se publica, con las prendas de prueba, para recorrerlo antes. Se entra con las cuentas de prueba.
import { runnerImport } from 'vite';
const traer = async (m) => (await runnerImport(`./pruebas/publicada/${m}.ts`, { configFile: false })).module;
(await traer('al-dia')).default();
const p = await (await traer('con-datos')).abrirConDatos(Number(process.env.PUERTO ?? 4200));
console.log(`Lista en ${p.url}, cerrada al público. Se apaga con Ctrl+C.`);
let cerrada = false;
const cerrar = async () => { if (cerrada) return; cerrada = true; const anotado = p.anotado(); await p.cerrar(); if (process.connected) process.send({ anotado }, () => process.exit(0)); else process.exit(0); };
for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => void cerrar());
// Cuando la abren las pruebas (abrir.ts).
process.send?.({ url: p.url });
process.once('message', () => void cerrar());
if (process.send) process.once('disconnect', () => void cerrar());
