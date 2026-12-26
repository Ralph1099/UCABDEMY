import { existsSync } from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

const raiz = path.join(import.meta.dirname, '../..');
if (existsSync(path.join(raiz, '.env'))) process.loadEnvFile(path.join(raiz, '.env'));

/** La web y la API comparten dirección: el navegador nunca ve el puerto de la API ni necesita CORS. */
const api = process.env.API_INTERNA || `http://127.0.0.1:${process.env.PUERTO_API || 4000}`;

const config: NextConfig = {
  // La imagen de Docker solo lleva los archivos que la web usa de verdad.
  ...(process.env.SALIDA_DOCKER && { output: 'standalone' as const }),
  outputFileTracingRoot: raiz,
  poweredByHeader: false,
  // Permite abrir la versión de desarrollo desde un teléfono de la misma red.
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '172.*.*.*'],
  rewrites: async () => [
    { source: '/api/:ruta*', destination: `${api}/api/:ruta*` },
    { source: '/ws/:ruta*', destination: `${api}/ws/:ruta*` },
  ],
  headers: async () => [
    {
      source: '/:ruta*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), display-capture=(self), geolocation=()' },
      ],
    },
  ],
  agentRules: false,
  // El botón de desarrollo de Next tapaba los controles de la sala.
  devIndicators: false,
  // El asistente puede tardar en responder cuando usa un modelo abierto sin GPU.
  experimental: { proxyTimeout: 300_000, agentUpgrade: false },
};

export default config;
