import pg from 'pg';

const SERVIDOR = process.env.BD_PRUEBAS ?? 'postgres://ucabdemy:ucabdemy@127.0.0.1:5433';
export const PLANTILLA = 'ucabdemy_prueba_plantilla';

export async function comoAdministrador(...ordenes: string[]) {
  const cliente = new pg.Client({ connectionString: `${SERVIDOR}/postgres` });
  await cliente.connect();
  try {
    for (const orden of ordenes) await cliente.query(orden);
  } finally {
    await cliente.end();
  }
}
export const direccion = (base: string) => `${SERVIDOR}/${base}`;

/** Crea una vez la base de plantilla, con migraciones y catálogo, y la borra al final. Cada archivo de pruebas trabaja sobre una copia. */
export default async function preparar() {
  await comoAdministrador(`DROP DATABASE IF EXISTS ${PLANTILLA} WITH (FORCE)`, `CREATE DATABASE ${PLANTILLA}`);
  process.env.ENTORNO = 'prueba';
  process.env.DATABASE_URL = direccion(PLANTILLA);
  const { migrar } = await import('../src/comun/migraciones.js');
  const { sembrar } = await import('../herramientas/semilla.js');
  const { bd } = await import('../src/comun/bd.js');
  await migrar();
  await sembrar();
  await bd.cerrar();
  return () => comoAdministrador(`DROP DATABASE IF EXISTS ${PLANTILLA} WITH (FORCE)`);
}
