import { defineConfig, devices } from '@playwright/test';

/** Lo mismo que se sube a Vercel, con el navegador. Una sola tienda para todas las pruebas, y van de a una: comparten los datos. */
export default defineConfig({
  testDir: 'pruebas/publicada', testMatch: '*.spec.ts', outputDir: 'resultados/publicada', globalSetup: './pruebas/publicada/abrir.ts',
  workers: 1, timeout: 90_000, expect: { timeout: 10_000 }, forbidOnly: true, reporter: [['list'], ...(process.env.GITHUB_ACTIONS ? [['github'] as const] : [])],
  use: { ...devices['Pixel 7'], viewport: { width: 390, height: 664 }, screen: { width: 390, height: 844 }, launchOptions: { args: ['--font-render-hinting=none'] }, locale: 'es-AR', timezoneId: 'America/Argentina/Tucuman', screenshot: 'only-on-failure', actionTimeout: 10_000 },
});
