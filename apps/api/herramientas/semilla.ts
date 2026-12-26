import { CARRERAS, TEMAS } from '../semillas/planes.js';
import { bd, sql } from '../src/comun/bd.js';
import { migrar } from '../src/comun/migraciones.js';
import { cargarPlan } from '../src/modulos/catalogo/servicio.js';

/** Carga carreras, materias, prelaciones y temas. No toca lo que ya exista. Uso: npm run bd:semilla */
export async function sembrar() {
  await bd.transaccion(async (tx) => {
    for (const { nombre, plan, filas } of CARRERAS) {
      const nueva = await tx.fila<{ id: number }>(sql`
        INSERT INTO carreras (nombre, plan) VALUES (${nombre}, ${plan}) ON CONFLICT DO NOTHING RETURNING id`);
      if (nueva && filas.length) await cargarPlan(tx, nueva.id, filas);
    }
    for (const [codigo, temas] of Object.entries(TEMAS)) {
      // Si la administración ya editó los temas de una materia, se respetan.
      await tx.ejecutar(sql`
        INSERT INTO temas (materia_id, nombre, orden)
        SELECT m.id, t.nombre, t.orden FROM materias m, unnest(${temas}::text[]) WITH ORDINALITY AS t(nombre, orden)
        WHERE m.codigo = ${codigo} AND NOT EXISTS (SELECT 1 FROM temas WHERE materia_id = m.id)`);
    }
  });
}

if (process.argv[1]?.endsWith('semilla.ts')) {
  try {
    await migrar();
    await sembrar();
    const cuenta = await bd.fila<object>(sql`
      SELECT (SELECT count(*) FROM carreras) AS carreras, (SELECT count(*) FROM materias) AS materias,
             (SELECT count(*) FROM prelaciones) AS prelaciones, (SELECT count(*) FROM temas) AS temas`);
    console.log('Catálogo listo:', cuenta);
  } finally {
    await bd.cerrar();
  }
}
