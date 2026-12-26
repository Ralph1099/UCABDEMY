import { finalizarTutoria } from '../modulos/agenda/servicio.js';
import { cerrarGrabacion } from '../modulos/tutorias-en-linea/grabaciones.js';
import { avisar } from './avisos.js';
import { bd, sql } from './bd.js';
import { describirFecha } from './fechas.js';
import { servicios } from './servicios.js';
import { descartarSubida } from './subidas.js';

/** Se ejecuta cada minuto: recordatorios, cierre de sesiones que ya pasaron y limpieza. */
export async function mantener(): Promise<void> {
  await recordar();
  await bd.ejecutar(sql`UPDATE tutorias SET estado = 'en_curso' WHERE estado = 'programada' AND now() BETWEEN inicio AND fin`);

  // Media hora de margen, por si la sesión se alarga.
  const pasadas = await bd.filas<{ id: string }>(sql`
    SELECT id FROM tutorias WHERE estado IN ('programada', 'en_curso') AND fin < now() - interval '30 minutes'`);
  for (const { id } of pasadas) await finalizarTutoria(id);

  // Grabaciones que quedaron abiertas porque se cerró el navegador del tutor.
  const abiertas = await bd.filas<{ id: string }>(sql`
    SELECT g.id FROM grabaciones g JOIN tutorias t ON t.id = g.tutoria_id
    WHERE g.estado = 'grabando' AND (g.iniciada_en < now() - interval '6 hours' OR t.finalizada_en < now() - interval '10 minutes')`);
  for (const { id } of abiertas) await cerrarGrabacion(id);

  const huerfanas = await bd.filas<{ id: string; clave: string; id_multiparte: string }>(sql`
    SELECT id, clave, id_multiparte FROM subidas s WHERE completada_en IS NULL AND creada_en < now() - interval '2 days'
      AND NOT EXISTS (SELECT 1 FROM grabaciones WHERE subida_id = s.id) LIMIT 50`);
  for (const subida of huerfanas) await descartarSubida(subida);

  // Archivos que llegaron completos y no se usan: nadie los publicó, o se borró la grabación a la que pertenecían.
  await bd.transaccion(async (tx) => {
    const sueltas = await tx.filas<{ clave: string }>(sql`
      DELETE FROM subidas s WHERE completada_en < now() - interval '2 days'
        AND NOT EXISTS (SELECT 1 FROM videos WHERE clave_original = s.clave)
        AND NOT EXISTS (SELECT 1 FROM materiales WHERE clave = s.clave)
        AND NOT EXISTS (SELECT 1 FROM grabaciones WHERE subida_id = s.id) RETURNING clave`);
    await servicios.almacen.borrar(sueltas.map((s) => s.clave));
  });

  await bd.ejecutar(sql`DELETE FROM sesiones WHERE expira_en < now()`);
  await bd.ejecutar(sql`DELETE FROM codigos_correo WHERE expira_en < now() - interval '1 day'`);
}

/** Avisa a tutor e inscritos una hora antes. */
async function recordar() {
  const proximas = await bd.filas<{ id: string; titulo: string; inicio: Date; lugar: string | null; tutor_id: string; inscritos: string[] }>(sql`
    UPDATE tutorias t SET recordatorio_en = now()
    WHERE estado = 'programada' AND recordatorio_en IS NULL AND inicio BETWEEN now() AND now() + interval '1 hour'
    RETURNING t.id, t.titulo, t.inicio, t.lugar, t.tutor_id,
      ARRAY(SELECT estudiante_id FROM inscripciones WHERE tutoria_id = t.id AND estado = 'inscrito') AS inscritos`);
  for (const t of proximas) {
    await avisar([t.tutor_id, ...t.inscritos], {
      titulo: `Tu tutoría empieza pronto: ${t.titulo}`,
      cuerpo: `${describirFecha(t.inicio)}${t.lugar ? `, en ${t.lugar}` : ', en línea'}.`,
      enlace: `/tutorias/${t.id}`,
      correo: true,
    });
  }
}
