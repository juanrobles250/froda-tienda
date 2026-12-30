import type { Config } from '@react-router/dev/config';

// `initial`: la tienda sabe de entrada a dónde lleva cada enlace (2,4 KB). Si lo preguntara sobre la marcha,
// el primer toque de cada página esperaría un pedido más, y sin señal se perdería la página en lugar de avisar.
// La publicada se construye aparte (publicar/armar.mjs), para no pisar la de esta computadora.
export default { appDirectory: 'app', buildDirectory: process.env.TIENDA_MODO === 'publica' ? 'build-publica' : 'build', ssr: true, routeDiscovery: { mode: 'initial' } } satisfies Config;
