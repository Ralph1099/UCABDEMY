import { parseArgs } from 'node:util';
import { AlmacenS3 } from '../src/comun/almacen.js';
import { bd, sql } from '../src/comun/bd.js';
import { configurarServicios } from '../src/comun/servicios.js';
import { borrarCuentas } from '../src/modulos/perfiles/borrado.js';

/**
 * Borra una cuenta y todos sus datos, por ejemplo cuando alguien se retira del piloto y lo pide. No se puede deshacer.
 *   npm run borrar-cuenta -- ana@est.ucab.edu.ve                dice qué se borraría
 *   npm run borrar-cuenta -- ana@est.ucab.edu.ve --confirmar    lo borra
 */
const { values, positionals } = parseArgs({ allowPositionals: true, options: { confirmar: { type: 'boolean', default: false } } });

try {
  const correo = positionals[0];
  if (!correo) throw new Error('Indica el correo de la cuenta: npm run borrar-cuenta -- ana@est.ucab.edu.ve');
  const cuenta = await bd.fila<{ id: string; nombre: string; apellido: string; rol: string }>(sql`SELECT id, nombre, apellido, rol FROM usuarios WHERE correo = ${correo}`);
  if (!cuenta) throw new Error(`No hay ninguna cuenta con el correo ${correo}.`);
  const { ajenas, ...propias } = (await bd.fila<Record<string, number> & { ajenas: number }>(sql`
    SELECT (SELECT count(*) FROM videos WHERE autor_id = ${cuenta.id}) AS videos,
           (SELECT count(*) FROM materiales WHERE autor_id = ${cuenta.id}) AS documentos,
           (SELECT count(*) FROM comentarios WHERE usuario_id = ${cuenta.id}) AS comentarios,
           (SELECT count(*) FROM inscripciones WHERE estudiante_id = ${cuenta.id}) AS inscripciones,
           (SELECT count(*) FROM uso_asistente WHERE usuario_id = ${cuenta.id}) AS "preguntas al asistente",
           (SELECT count(*) FROM respuestas_sus WHERE usuario_id = ${cuenta.id}) AS "respuestas a la encuesta",
           (SELECT count(*) FROM tutorias WHERE tutor_id = ${cuenta.id}) AS "tutorías impartidas",
           (SELECT count(*) FROM inscripciones i JOIN tutorias t ON t.id = i.tutoria_id WHERE t.tutor_id = ${cuenta.id} AND i.asistencia_en IS NOT NULL) AS ajenas`))!;
  console.log(`${cuenta.nombre} ${cuenta.apellido} (${cuenta.rol}):`);
  for (const [que, cuantas] of Object.entries(propias)) if (cuantas > 0) console.log(`  ${que}: ${cuantas}`);
  if (ajenas > 0) {
    console.log(`Sus tutorías tienen ${ajenas} asistencias de otras personas, que también se perderían. Para conservarlas, suspende la cuenta en Administración, Usuarios.`);
  }
  if (values.confirmar) {
    configurarServicios({ almacen: new AlmacenS3() });
    await borrarCuentas(sql`id = ${cuenta.id}`);
    console.log('La cuenta y sus datos se borraron.');
  } else console.log('Todavía no se borró nada. Para hacerlo, repite el comando con --confirmar.');
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await bd.cerrar();
}
