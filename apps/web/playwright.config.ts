import { defineConfig, devices } from '@playwright/test';

/**
 * Pruebas funcionales: recorren las historias de usuario en un navegador, contra el sistema completo.
 * Si ya está encendido, se usa ese; si no, se enciende con «npm run dev». Necesitan los datos de demostración.
 */
const URL_WEB = process.env.URL_WEB || 'http://localhost:3100';
// Usa el Chrome instalado. Con NAVEGADOR=msedge usa Edge, y con NAVEGADOR=chromium el que descarga «npx playwright install chromium».
const navegador = process.env.NAVEGADOR || 'chrome';

export default defineConfig({
  testDir: 'pruebas/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: Number(process.env.EN_PARALELO) || 2,
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: './pruebas/e2e/preparar.ts',
  globalTeardown: './pruebas/e2e/limpiar.ts',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: URL_WEB,
    // Permite probar una instalación de servidor en https://localhost, que usa un certificado propio.
    ignoreHTTPSErrors: true,
    ...(navegador !== 'chromium' && { channel: navegador }),
    viewport: { width: 1280, height: 800 },
    locale: 'es-VE',
    timezoneId: 'America/Caracas',
    screenshot: 'only-on-failure',
    // Cámara y micrófono de mentira, para probar la sala sin equipos.
    permissions: ['camera', 'microphone'],
    launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] },
  },
  webServer: { command: 'npm run dev', cwd: '../..', url: `${URL_WEB}/api/salud`, reuseExistingServer: true, ignoreHTTPSErrors: true, timeout: 180_000 },
});
