export type Acceso = 'Cualquiera' | 'Con sesión' | 'Tutores' | 'Administración';

/** Rutas que se usan sin haber entrado: registro, inicio de sesión y la respuesta del profesor que recomienda a un tutor. */
const PUBLICAS = new Set([
  'POST /api/cuentas',
  'POST /api/cuentas/verificacion',
  'POST /api/cuentas/codigo',
  'POST /api/cuentas/clave',
  'GET /api/sesion',
  'POST /api/sesion',
  'DELETE /api/sesion',
  'GET /api/recomendaciones/{token}',
  'POST /api/recomendaciones/{token}',
  'GET /api/catalogo',
]);

/**
 * Quién puede usar cada ruta. Lo publica docs/api.md y pruebas/integracion/acceso.test.ts comprueba que sea verdad.
 * Además de esto, cada ruta revisa si el contenido es de quien lo pide: por ejemplo, solo el autor edita su video.
 */
export function accesoDe(metodo: string, ruta: string): Acceso {
  if (PUBLICAS.has(`${metodo} ${ruta}`)) return 'Cualquiera';
  if (ruta.startsWith('/api/admin/') || `${metodo} ${ruta}` === 'POST /api/evaluacion/rondas') return 'Administración';
  const deTutores = /^\/api\/(reportes|evaluacion|asistente\/guardadas)\//.test(`${ruta}/`) || (ruta.startsWith('/api/asistente/reportes') && `${metodo} ${ruta}` !== 'POST /api/asistente/reportes');
  return deTutores ? 'Tutores' : 'Con sesión';
}
