import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [reactRouter()],
  // Queda escrito en el programa: la tienda publicada no lleva nada de la de prueba, y ninguna de las dos se puede convertir en la otra desde afuera.
  define: { 'process.env.TIENDA_MODO': JSON.stringify(process.env.TIENDA_MODO === 'publica' ? 'publica' : 'local') },
  build: { target: 'es2022', assetsInlineLimit: 0 },
  // Lo que usan todas las páginas va en dos archivos y no en diecinueve: con mala señal, cada pedido suelto cuesta tiempo.
  // Los códigos QR no: los usa solo el panel, y el lector baja recién al abrir la cámara.
  environments: {
    client: { build: { rolldownOptions: { output: { codeSplitting: { groups: [
      { name: 'marco', test: /node_modules[\\/](?!qr[\\/])/, priority: 2 },
      { name: 'comun', test: /[\\/]app[\\/](presentacion|dominio)[\\/]/, minShareCount: 6, priority: 1 },
    ] } } } } },
  },
  server: { port: 4180, host: '127.0.0.1' },
});
