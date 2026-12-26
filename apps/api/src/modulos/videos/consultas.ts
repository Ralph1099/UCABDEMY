import { bd, sql, todas, type Sql } from '../../comun/bd.js';
import { buscarFragmentos, seParece } from '../../comun/fragmentos.js';
import { servicios } from '../../comun/servicios.js';

/** Datos de un video para mostrarlo en una lista. */
export const fichaDeVideo = sql`
  v.id, v.titulo, v.descripcion, v.estado, v.progreso, v.error, v.transcripcion, v.duracion_s, v.vistas, v.introductorio,
  v.clave_miniatura IS NOT NULL AS tiene_miniatura, v.creado_en, v.publicado_en,
  v.materia_id, m.nombre AS materia, v.tema_id, t.nombre AS tema,
  jsonb_build_object('id', u.id, 'nombre', u.nombre, 'apellido', u.apellido, 'tiene_foto', u.foto_clave IS NOT NULL,
    'verificado', EXISTS (SELECT 1 FROM tutor_materias tm WHERE tm.usuario_id = u.id AND tm.materia_id = v.materia_id)) AS autor,
  r.cantidad AS votos, r.promedio AS valoracion`;

export const tablasDeVideo = sql`
  videos v
  JOIN materias m ON m.id = v.materia_id
  JOIN usuarios u ON u.id = v.autor_id
  LEFT JOIN temas t ON t.id = v.tema_id
  JOIN valoracion_videos r ON r.video_id = v.id`;

export const fichaDeMaterial = sql`
  d.id, d.titulo, d.descripcion, d.estado, d.error, d.paginas, d.tamano, d.nombre_archivo, d.creado_en, d.publicado_en,
  d.materia_id, m.nombre AS materia, d.tema_id, t.nombre AS tema,
  jsonb_build_object('id', u.id, 'nombre', u.nombre, 'apellido', u.apellido, 'tiene_foto', u.foto_clave IS NOT NULL,
    'verificado', EXISTS (SELECT 1 FROM tutor_materias tm WHERE tm.usuario_id = u.id AND tm.materia_id = d.materia_id)) AS autor`;

export const tablasDeMaterial = sql`
  materiales d
  JOIN materias m ON m.id = d.materia_id
  JOIN usuarios u ON u.id = d.autor_id
  LEFT JOIN temas t ON t.id = d.tema_id`;

export interface Coincidencia {
  extracto: string;
  inicio_s: number | null;
  pagina: number | null;
}

/**
 * Busca videos o documentos por materia, tema, título, descripción y contenido hablado o escrito.
 * Devuelve los ids en orden de relevancia y el lugar exacto donde aparece lo buscado.
 */
export async function buscarContenido(b: {
  texto: string;
  tipo: 'video' | 'material';
  materiaId?: number | undefined;
  temaId?: number | undefined;
}): Promise<Map<string, Coincidencia | null>> {
  const filtros: Sql[] = [sql`c.estado = 'publicado'`];
  if (b.materiaId) filtros.push(sql`c.materia_id = ${b.materiaId}`);
  if (b.temaId) filtros.push(sql`c.tema_id = ${b.temaId}`);
  const texto = sql`unaccent(c.titulo || ' ' || m.nombre || ' ' || coalesce(t.nombre, ''))`;
  const busqueda = b.tipo === 'video' ? sql`c.busqueda` : sql`to_tsvector('espanol', c.titulo || ' ' || m.nombre || ' ' || coalesce(t.nombre, '') || ' ' || c.descripcion)`;

  const [fichas, fragmentos] = await Promise.all([
    // word_similarity tolera errores al escribir: "integracion por prates" encuentra "Integración por partes".
    bd.filas<{ id: string }>(sql`
      SELECT c.id FROM ${b.tipo === 'video' ? sql`videos` : sql`materiales`} c
      JOIN materias m ON m.id = c.materia_id LEFT JOIN temas t ON t.id = c.tema_id
      CROSS JOIN websearch_to_tsquery('espanol', ${b.texto}) q
      WHERE ${todas(filtros)} AND (${busqueda} @@ q OR word_similarity(unaccent(${b.texto}), ${texto}) > 0.6)
      ORDER BY ts_rank_cd(${busqueda}, q) DESC, word_similarity(unaccent(${b.texto}), ${texto}) DESC, c.publicado_en DESC
      LIMIT 60`),
    servicios.vectores
      .pregunta(b.texto)
      .then((vector) => buscarFragmentos({ texto: b.texto, vector, materiaId: b.materiaId, temaId: b.temaId, tipo: b.tipo, limite: 60 }))
      .catch((error) => {
        // Sin el modelo de vectores la búsqueda por título sigue funcionando.
        console.error('Búsqueda por contenido no disponible:', error.message);
        return [];
      }),
  ]);

  const puntos = new Map<string, number>();
  const coincidencias = new Map<string, Coincidencia>();
  fichas.forEach((f, i) => puntos.set(f.id, 2 / (30 + i)));
  let puesto = 0;
  for (const f of fragmentos) {
    if (!seParece(f) || coincidencias.has(f.contenido_id)) continue;
    coincidencias.set(f.contenido_id, { extracto: f.extracto, inicio_s: f.inicio_s, pagina: f.pagina });
    puntos.set(f.contenido_id, (puntos.get(f.contenido_id) ?? 0) + 1 / (30 + puesto++));
  }
  const orden = [...puntos].sort((a, z) => z[1] - a[1]).slice(0, 48);
  return new Map(orden.map(([id]) => [id, coincidencias.get(id) ?? null]));
}
