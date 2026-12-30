import './pruebas/reloj.mjs';
import { defineConfig, devices } from '@playwright/test';

// En Linux y sin ventana, Chrome acomoda cada letra al píxel y los textos miden distinto. Ningún teléfono hace eso.
const android = { ...devices['Pixel 7'], viewport: { width: 390, height: 664 }, screen: { width: 390, height: 844 }, launchOptions: { args: ['--font-render-hinting=none'] } };

// Dos tiendas a la vez y no más: cada una lleva su base y su navegador. Las esperas son largas porque, con poca memoria libre,
// el motor de Safari tarda el triple. Los tiempos que ve la clienta se controlan aparte, en `velocidad`.
// Sin placa de video, como en GitHub, ese motor necesita hasta 12 s para dibujar su primera sombra: por eso espera más para tocar.
export default defineConfig({
  testDir: 'pruebas/navegador', outputDir: 'resultados/navegador', globalSetup: './pruebas/navegador/preparar.ts',
  workers: 2, timeout: 60_000, expect: { timeout: 10_000 }, reporter: [['list'], ['./pruebas/navegador/medidas.ts'], ...(process.env.GITHUB_ACTIONS ? [['github'] as const] : [])], forbidOnly: true,
  use: { locale: 'es-AR', timezoneId: 'America/Argentina/Tucuman', screenshot: 'only-on-failure', actionTimeout: 10_000 },
  projects: [
    { name: 'celular', testIgnore: /velocidad/, use: android },
    { name: 'iphone', testMatch: /(citas|clientas|compra|cuenta|fotos-subir|fotos-ver|margenes-tienda|puerta|recorrido|sin-senal|temprano|titulos)\.spec/, use: { ...devices['iPhone 14'], actionTimeout: 30_000 } },
    { name: 'velocidad', testMatch: /velocidad/, use: android },
  ],
});
