import { ZONA_HORARIA } from '../../config.js';
import { bd, sql, todas, type Sql } from '../../comun/bd.js';

export interface FiltroReporte {
  desde: string;
  hasta: string;
  materia?: number | undefined;
  modalidad?: 'en_linea' | 'presencial' | undefined;
  /** Un tutor solo ve sus sesiones; la administración ve todas. */
  tutor?: string | undefined;
}

const local = sql`t.inicio AT TIME ZONE ${ZONA_HORARIA}`;
/** El tutor puede cerrarla antes de la hora prevista. */
const terminada = sql`(t.estado = 'finalizada' OR t.fin < now())`;

function filtros(f: FiltroReporte): Sql {
  const lista = [sql`(${local})::date BETWEEN ${f.desde}::date AND ${f.hasta}::date`, sql`t.estado <> 'cancelada'`];
  if (f.materia) lista.push(sql`t.materia_id = ${f.materia}`);
  if (f.modalidad) lista.push(sql`t.modalidad = ${f.modalidad}`);
  if (f.tutor) lista.push(sql`t.tutor_id = ${f.tutor}`);
  return todas(lista);
}

/** Totales de cada sesión. La asistencia solo se compara en sesiones que ya terminaron. */
const sesiones = (f: FiltroReporte) => sql`
  SELECT t.id, t.materia_id, ${local} AS hora_local, t.cupo, ${terminada} AS dada,
         count(i.*) FILTER (WHERE i.estado = 'inscrito') AS inscritos,
         count(i.*) FILTER (WHERE i.estado = 'en_espera') AS en_espera,
         count(i.asistencia_en) AS asistentes
  FROM tutorias t LEFT JOIN inscripciones i ON i.tutoria_id = t.id
  WHERE ${filtros(f)} GROUP BY t.id`;

export async function reporteDeAsistencia(f: FiltroReporte) {
  const [porMateria, porHorario, solicitudes, abandono] = await Promise.all([
    bd.filas(sql`
      SELECT m.id AS materia_id, m.nombre AS materia, count(*) AS sesiones, sum(s.cupo) AS cupos, sum(s.inscritos) AS inscritos, sum(s.en_espera) AS en_espera,
             coalesce(sum(s.inscritos) FILTER (WHERE s.dada), 0) AS esperados, coalesce(sum(s.asistentes) FILTER (WHERE s.dada), 0) AS asistentes
      FROM (${sesiones(f)}) s JOIN materias m ON m.id = s.materia_id GROUP BY m.id ORDER BY inscritos DESC, m.nombre`),
    // Día 1 = lunes. La hora es el bloque en el que empieza la sesión.
    bd.filas(sql`
      SELECT extract(isodow FROM hora_local)::int AS dia, extract(hour FROM hora_local)::int AS hora, count(*) AS sesiones,
             sum(inscritos + en_espera) AS demanda, coalesce(sum(inscritos) FILTER (WHERE dada), 0) AS esperados,
             coalesce(sum(asistentes) FILTER (WHERE dada), 0) AS asistentes
      FROM (${sesiones(f)}) s GROUP BY 1, 2 ORDER BY 1, 2`),
    f.tutor
      ? []
      : bd.filas(sql`
          SELECT m.id AS materia_id, m.nombre AS materia, count(*) AS solicitudes, count(*) FILTER (WHERE s.estado = 'abierta') AS sin_atender
          FROM solicitudes_tutoria s JOIN materias m ON m.id = s.materia_id
          WHERE (s.creada_en AT TIME ZONE ${ZONA_HORARIA})::date BETWEEN ${f.desde}::date AND ${f.hasta}::date
            AND (${f.materia}::int IS NULL OR s.materia_id = ${f.materia}) GROUP BY m.id ORDER BY solicitudes DESC`),
    quienDejoDeAsistir(f),
  ]);
  return { por_materia: porMateria, por_horario: porHorario, solicitudes, dejaron_de_asistir: abandono };
}

/**
 * Estudiantes que asistieron al menos una vez con un tutor en una materia y que no fueron a
 * ninguna de las últimas dos o más sesiones que ese tutor dio de esa materia.
 */
function quienDejoDeAsistir(f: FiltroReporte) {
  return bd.filas(sql`
    WITH dadas AS (SELECT t.id, t.tutor_id, t.materia_id, t.inicio FROM tutorias t WHERE ${filtros(f)} AND ${terminada}),
    ultimas AS (
      SELECT i.estudiante_id, d.tutor_id, d.materia_id, max(d.inicio) AS ultima, count(*) AS asistencias
      FROM dadas d JOIN inscripciones i ON i.tutoria_id = d.id AND i.asistencia_en IS NOT NULL GROUP BY 1, 2, 3
    )
    SELECT u.id, u.nombre, u.apellido, u.correo, m.nombre AS materia, tu.nombre || ' ' || tu.apellido AS tutor, x.asistencias, x.ultima, f.faltas
    FROM ultimas x
    CROSS JOIN LATERAL (
      SELECT count(*) AS faltas FROM dadas d WHERE d.tutor_id = x.tutor_id AND d.materia_id = x.materia_id AND d.inicio > x.ultima
    ) f
    JOIN usuarios u ON u.id = x.estudiante_id JOIN usuarios tu ON tu.id = x.tutor_id JOIN materias m ON m.id = x.materia_id
    WHERE f.faltas >= 2 ORDER BY f.faltas DESC, x.ultima LIMIT 200`);
}

/** Una fila por estudiante y sesión, para abrir en una hoja de cálculo. */
export async function detalleDeAsistencia(f: FiltroReporte) {
  return bd.filas<Record<string, string | number | null>>(sql`
    SELECT to_char(${local}, 'YYYY-MM-DD') AS fecha, to_char(${local}, 'HH24:MI') AS hora, m.codigo AS codigo_materia, m.nombre AS materia, te.nombre AS tema,
           t.titulo, CASE t.modalidad WHEN 'en_linea' THEN 'En línea' ELSE 'Presencial' END AS modalidad, t.lugar, tu.nombre || ' ' || tu.apellido AS tutor,
           u.nombre || ' ' || u.apellido AS estudiante, u.correo, i.estado AS inscripcion,
           CASE WHEN i.asistencia_en IS NOT NULL THEN 'Sí' WHEN ${terminada} THEN 'No' END AS asistio, i.metodo, i.puntaje
    FROM tutorias t JOIN inscripciones i ON i.tutoria_id = t.id AND i.estado <> 'cancelada' JOIN usuarios u ON u.id = i.estudiante_id
    JOIN usuarios tu ON tu.id = t.tutor_id JOIN materias m ON m.id = t.materia_id LEFT JOIN temas te ON te.id = t.tema_id
    WHERE ${filtros(f)} ORDER BY t.inicio, u.apellido`);
}
