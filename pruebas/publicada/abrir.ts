// Abre la tienda publicada en otro programa, que es el que sabe leer todos sus archivos, y la cierra al terminar.
import { fork } from 'node:child_process';

export default async function abrir(): Promise<() => Promise<void>> {
  const p = fork('pruebas/publicada/mostrar.mjs', { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], env: { ...process.env, PUERTO: '0' } });
  process.env.PUBLICADA_URL = await new Promise<string>((si, no) => { p.once('message', (m) => si((m as { url: string }).url)); p.once('exit', (c) => no(new Error(`La tienda publicada no abrió (${c})`))); });
  return async () => {
    const fin = new Promise<string>((si) => { p.once('message', (m) => si((m as { anotado: string }).anotado)); });
    p.send('cerrar');
    const anotado = await fin;
    if (anotado) throw new Error(`La tienda anotó fallas:\n${anotado}`);
  };
}
