import { bd, sql } from '../../comun/bd.js';
import type { UsuarioSesion } from '../../comun/sesion.js';
import { fichaDeVideo, tablasDeVideo } from '../videos/consultas.js';

export interface Recomendacion {
  tipo: 'video' | 'material';
  id: string;
  materia_id: number;
  materia: string;
  tema: string | null;
  titulo: string;
  /** Materia del plan por la que se recomienda. */
  para_materia_id: number;
  /** Regla que lo ubicó en la lista: 1 tema elegido, 2 materia elegida, 3 prelación pendiente, 4 prelación aprobada. */
  nivel: 1 | 2 | 3 | 4;
  razon: string;
  valoracion: number | null;
  votos: number;
  duracion_s: number | null;
  paginas: number | null;
  tiene_miniatura: boolean;
  autor: string;
  publicado_en: Date;
  completado: boolean;
}

/**
 * Lista recomendada con reglas explícitas, en este orden:
 *   1. coincidencia con la materia y el tema elegidos,
 *   2. contenido de las prelaciones de esas materias (primero las que faltan por aprobar),
 *   3. valoración de la comunidad,
 *   4. fecha de publicación, lo más nuevo primero.
 * No aprende de los usuarios: con los mismos datos siempre da el mismo resultado.
 */
export function recomendar(b: { usuarioId: string; carreraId: number | null; materias: number[]; temas: number[] }): Promise<Recomendacion[]> {
  return bd.filas<Recomendacion>(sql`
    WITH elegidas AS (SELECT unnest(${b.materias}::int[]) AS materia_id),
    aprobadas AS (SELECT materia_id FROM materias_aprobadas WHERE usuario_id = ${b.usuarioId}),
    buscadas AS (
      -- Lo que eligió y ya aprobó es repaso, no algo que va a cursar.
      SELECT materia_id, materia_id AS para_materia_id, CASE WHEN materia_id IN (SELECT materia_id FROM aprobadas) THEN 4 ELSE 2 END AS nivel FROM elegidas
      UNION ALL
      SELECT p.requisito_id, p.materia_id, CASE WHEN p.requisito_id IN (SELECT materia_id FROM aprobadas) THEN 4 ELSE 3 END
      FROM prelaciones p JOIN elegidas e ON e.materia_id = p.materia_id
      WHERE p.carrera_id = ${b.carreraId} AND p.tipo = 'prelacion' AND p.requisito_id NOT IN (SELECT materia_id FROM elegidas)
    ),
    contenido AS (
      SELECT 'video' AS tipo, v.id, v.materia_id, v.tema_id, v.titulo, r.promedio AS valoracion, r.cantidad AS votos, r.ponderada, v.duracion_s, NULL::int AS paginas,
             v.clave_miniatura IS NOT NULL AS tiene_miniatura, v.autor_id, v.publicado_en, coalesce(a.completado, false) AS completado
      FROM videos v JOIN valoracion_videos r ON r.video_id = v.id
      LEFT JOIN visualizaciones a ON a.video_id = v.id AND a.usuario_id = ${b.usuarioId}
      WHERE v.estado = 'publicado' AND v.materia_id IN (SELECT materia_id FROM buscadas)
      UNION ALL
      -- Los documentos no se valoran: entran con el puntaje neutro de un video sin votos.
      SELECT 'material', d.id, d.materia_id, d.tema_id, d.titulo, NULL, 0, 3.5, NULL, d.paginas, false, d.autor_id, d.publicado_en, false
      FROM materiales d WHERE d.estado = 'publicado' AND d.materia_id IN (SELECT materia_id FROM buscadas)
    ),
    ordenado AS (
      -- Si un contenido entra por varias razones, se muestra una vez con la más fuerte.
      SELECT DISTINCT ON (c.tipo, c.id) c.*, b.para_materia_id,
             CASE WHEN b.para_materia_id = b.materia_id AND c.tema_id = ANY(${b.temas}::int[]) THEN 1 ELSE b.nivel END AS nivel
      FROM contenido c JOIN buscadas b ON b.materia_id = c.materia_id
      ORDER BY c.tipo, c.id, nivel, b.para_materia_id
    )
    SELECT o.tipo, o.id, o.materia_id, m.nombre AS materia, t.nombre AS tema, o.titulo, o.para_materia_id, o.nivel,
           CASE o.nivel
             WHEN 1 THEN 'Trata el tema ' || t.nombre || ', que elegiste'
             WHEN 2 THEN 'Es de ' || m.nombre || ', que vas a cursar'
             WHEN 3 THEN m.nombre || ' es prelación de ' || p.nombre || ' y no la tienes aprobada'
             WHEN 4 THEN CASE WHEN p.id = m.id THEN 'Repaso de ' || m.nombre || ', que ya aprobaste' ELSE 'Repaso de ' || m.nombre || ', prelación de ' || p.nombre END
           END AS razon,
           o.valoracion, o.votos, o.duracion_s, o.paginas, o.tiene_miniatura, u.nombre || ' ' || u.apellido AS autor, o.publicado_en, o.completado
    FROM ordenado o JOIN materias m ON m.id = o.materia_id JOIN materias p ON p.id = o.para_materia_id JOIN usuarios u ON u.id = o.autor_id LEFT JOIN temas t ON t.id = o.tema_id
    ORDER BY o.nivel, o.ponderada DESC, o.publicado_en DESC, o.id
    LIMIT 60`);
}

export interface AntesDeEmpezar {
  /** Semestre de la malla del que salen las materias, si las del plan ya están todas aprobadas. */
  semestre: number | null;
  materias: { id: number; nombre: string; videos: object[] }[];
}

/**
 * Videos introductorios de las materias que vienen: las del plan que faltan por aprobar o, si no queda
 * ninguna, las de su semestre en la malla. Una materia sin videos marcados como introductorios usa los de su primer tema.
 */
export async function introducciones(usuario: Pick<UsuarioSesion, 'id' | 'carrera_id' | 'semestre'>, elegidas: number[]): Promise<AntesDeEmpezar> {
  const sinAprobar = sql`m.activa AND NOT EXISTS (SELECT 1 FROM materias_aprobadas WHERE usuario_id = ${usuario.id} AND materia_id = m.id)`;
  type Materia = { id: number; nombre: string };
  const delPlan = await bd.filas<Materia>(sql`SELECT m.id, m.nombre FROM materias m WHERE m.id = ANY(${elegidas}::int[]) AND ${sinAprobar} ORDER BY m.nombre`);
  const materias =
    delPlan.length > 0
      ? delPlan
      : await bd.filas<Materia>(sql`
          SELECT m.id, m.nombre FROM carrera_materias c JOIN materias m ON m.id = c.materia_id
          WHERE c.carrera_id = ${usuario.carrera_id} AND c.semestre = ${usuario.semestre} AND ${sinAprobar} ORDER BY m.nombre`);
  const videos = await bd.filas<{ materia_id: number }>(sql`
    SELECT ${fichaDeVideo} FROM ${tablasDeVideo}
    WHERE v.estado = 'publicado' AND v.materia_id = ANY(${materias.map((m) => m.id)}::int[]) AND (
      v.introductorio
      OR v.tema_id = (SELECT id FROM temas WHERE materia_id = v.materia_id ORDER BY orden, id LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM videos o WHERE o.materia_id = v.materia_id AND o.introductorio AND o.estado = 'publicado'))
    ORDER BY r.ponderada DESC, v.publicado_en DESC, v.id`);
  return {
    semestre: delPlan.length > 0 ? null : usuario.semestre,
    materias: materias.map((m) => ({ ...m, videos: videos.filter((v) => v.materia_id === m.id).slice(0, 3) })),
  };
}
