import { bd } from '../src/comun/bd.js';
import { migrar } from '../src/comun/migraciones.js';

/** Aplica las migraciones pendientes. Uso: npm run bd:migrar */
try {
  const aplicadas = await migrar();
  console.log(aplicadas.length ? `Migraciones aplicadas:\n  ${aplicadas.join('\n  ')}` : 'La base de datos ya está al día.');
} finally {
  await bd.cerrar();
}
