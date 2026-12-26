import path from 'node:path';
import { afterAll, expect } from 'vitest';
import { comoAdministrador, direccion, PLANTILLA } from './plantilla.js';

// Cada archivo de pruebas recibe una base de datos limpia, así pueden correr a la vez.
const archivo = expect.getState().testPath ?? '';
if (archivo.includes('integracion')) {
  const base = `ucabdemy_prueba_${path.basename(archivo, '.test.ts').replaceAll('-', '_')}`;
  await comoAdministrador(`DROP DATABASE IF EXISTS ${base} WITH (FORCE)`, `CREATE DATABASE ${base} TEMPLATE ${PLANTILLA}`);
  process.env.DATABASE_URL = direccion(base);
  afterAll(async () => {
    const { bd } = await import('../src/comun/bd.js');
    await bd.cerrar();
    await comoAdministrador(`DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
  });
}
process.env.ENTORNO = 'prueba';
process.env.URL_WEB = 'http://localhost:3100';
process.env.DOMINIOS_CORREO = 'est.ucab.edu.ve,ucab.edu.ve';
process.env.TURN_URLS = 'turn:localhost:3478';
process.env.STUN_URLS = '';
// Un puerto cerrado: ninguna prueba debe hablar con un modelo de verdad.
process.env.ABIERTO_URL = 'http://127.0.0.1:9/v1';
