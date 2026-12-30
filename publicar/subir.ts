// Publica lo que está en `main`, ya probado por GitHub. Lo corre subir.mjs (ver LEEME.md).
// Se arma en esta computadora y se sube armado, sin el código: así la cuenta de Vercel no necesita leer el repositorio.

export interface Manos {
  /** Lo que anotó el instalador en `.env.publicada`. */
  guardado: Partial<Record<string, string>>;
  /** Un programa de esta computadora. Devuelve lo que contestó, o avisa con un error. */
  correr(programa: 'git' | 'gh' | 'vercel', args: string[]): Promise<string>;
  /** Corre armar.mjs con esas claves. */
  armar(claves: Record<string, string>): Promise<void>;
  /** Hace lugar para lo que se sube, solo con eso adentro, y lo borra al terminar. */
  aparte<T>(hacer: (carpeta: string) => Promise<T>): Promise<T>;
  decir(que: string): void;
}

export async function subir({ guardado: g, correr, armar, aparte, decir }: Manos): Promise<string> {
  if (!g.TIENDA_BASE || !g.NOMBRE || !g.SITIO) throw new Error('Primero se crea el sitio: npm run publicar:instalar -- sitio <nombre>');
  // Lo que se publica es, letra por letra, lo que se probó.
  if ((await correr('git', ['status', '--porcelain'])).trim()) throw new Error('Hay cambios sin guardar en esta carpeta. Se publica solo lo que GitHub ya probó.');
  await correr('git', ['fetch', '--quiet', 'origin', 'main']);
  const [esta = '', buena] = (await correr('git', ['rev-parse', 'HEAD', 'origin/main'])).trim().split(/\s+/);
  if (esta !== buena) throw new Error('Lo que hay en esta carpeta no es lo que está en main. Primero: git push origin tienda:main');
  const corridas = JSON.parse(await correr('gh', ['run', 'list', '--commit', esta, '--workflow', 'pruebas.yml', '--json', 'status,conclusion'])) as { status: string; conclusion: string }[];
  if (!corridas.some((c) => c.conclusion === 'success')) throw new Error(corridas.some((c) => c.status !== 'completed') ? 'GitHub todavía la está probando. Cuando termine en verde, corré esto de nuevo.' : 'GitHub no la dio por buena. No se publica nada en rojo.');

  const version = esta.slice(0, 7);
  decir(`Armo la versión ${version}.`);
  await armar({ TIENDA_BASE: g.TIENDA_BASE, TIENDA_DIRECCION: new URL(g.SITIO).host });
  decir('La subo a Vercel.');
  const propia = (await aparte((carpeta) => correr('vercel', ['deploy', carpeta, '--prebuilt', '--prod', '--yes', '--project', g.NOMBRE!, '--meta', `version=${version}`]))).trim().split(/\s+/).at(-1)!;
  return `Publicada la versión ${version} en ${g.SITIO}\nPara volver a esta más adelante, su dirección propia es ${propia}\nFalta mirar que esté todo bien: npm run publicar:base -- revisar`;
}
