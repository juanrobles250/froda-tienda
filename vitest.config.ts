import './pruebas/reloj.mjs';
import { defineConfig } from 'vitest/config';

const setupFiles = ['./pruebas/reloj.mjs'];

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unidad', include: ['pruebas/unidad/**/*.test.ts'], environment: 'node', setupFiles } },
      { test: { name: 'modulo', include: ['pruebas/modulo/**/*.test.ts'], environment: 'node', setupFiles, testTimeout: 30_000, hookTimeout: 60_000 } },
      // Lo mismo que se sube a Vercel, armado y corriendo en esta computadora.
      { test: { name: 'publicada', include: ['pruebas/publicada/**/*.test.ts'], environment: 'node', globalSetup: './pruebas/publicada/al-dia.ts', testTimeout: 30_000, hookTimeout: 90_000 } },
    ],
    maxWorkers: 3,
  },
});
