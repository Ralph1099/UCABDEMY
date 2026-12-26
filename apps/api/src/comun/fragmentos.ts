import { bd, sql, todas } from './bd.js';
import { aVector } from './vectores.js';

/** Marcas que rodean las palabras encontradas dentro de un extracto. La web las convierte en <mark>. */
export const MARCA = { abre: '⟦', cierra: '⟧' };

export interface FragmentoEncontrado {
  id: number;
  tipo: 'video' | 'material';
  contenido_id: string;
  titulo: string;
  materia_id: number;
  materia: string;
  tema: string | null;
  autor: string;
  inicio_s: number | null;
  fin_s: number | null;
  pagina: number | null;
  texto: string;
  extracto: string;
  /** Similitud del coseno entre la pregunta y el fragmento, de 0 a 1. */
  similitud: number;
  /** Proporción de palabras de la consulta que aparecen en el fragmento, de 0 a 1. */
  palabras: number;
}

/**
 * Umbrales medidos con 54 preguntas sobre el contenido de demostración, con los vectores E5 (docs/arquitectura.md).
 * Conviene medirlos otra vez cuando cambie el modelo de vectores o crezca mucho la biblioteca: npm run medir-busqueda
 */
const conPalabras = (f: Pick<FragmentoEncontrado, 'similitud' | 'palabras'>) => f.palabras >= 0.6 && f.similitud >= 0.81;

/** Filtro amplio: el fragmento se le pasa al modelo de lenguaje, que decide si de verdad responde. */
export const puedeServir = (f: Pick<FragmentoEncontrado, 'similitud' | 'palabras'>) => f.similitud >= 0.84 || conPalabras(f);

/** Filtro estricto: el fragmento se le muestra directo a la persona, sin que nadie más lo revise. */
export const seParece = (f: Pick<FragmentoEncontrado, 'similitud' | 'palabras'>) => f.similitud >= 0.87 || f.palabras >= 0.99 || conPalabras(f);

/**
 * Busca en transcripciones y documentos publicados por palabras y por significado a la vez.
 * Une ambas listas por el puesto que ocupa cada fragmento (Reciprocal Rank Fusion), porque
 * los puntajes de una y otra no son comparables.
 */
export async function buscarFragmentos(b: {
  texto: string;
  vector: number[];
  materiaId?: number | null | undefined;
  temaId?: number | null | undefined;
  tipo?: 'video' | 'material';
  limite: number;
}): Promise<FragmentoEncontrado[]> {
  const filtros = [sql`(v.estado = 'publicado' OR d.estado = 'publicado')`];
  if (b.materiaId) filtros.push(sql`f.materia_id = ${b.materiaId}`);
  if (b.temaId) filtros.push(sql`coalesce(v.tema_id, d.tema_id) = ${b.temaId}`);
  if (b.tipo === 'video') filtros.push(sql`f.video_id IS NOT NULL`);
  if (b.tipo === 'material') filtros.push(sql`f.material_id IS NOT NULL`);
  const visibles = sql`fragmentos f LEFT JOIN videos v ON v.id = f.video_id LEFT JOIN materiales d ON d.id = f.material_id`;
  const filtro = todas(filtros);
  const vector = aVector(b.vector);

  return bd.filas<FragmentoEncontrado>(sql`
    WITH consulta AS (
      -- Basta con que aparezca alguna de las palabras: una pregunta completa casi nunca coincide entera.
      SELECT replace(plainto_tsquery('espanol', ${b.texto})::text, '&', '|')::tsquery AS q,
             tsvector_to_array(to_tsvector('espanol', ${b.texto})) AS lexemas
    ),
    significado AS (
      SELECT id, row_number() OVER (ORDER BY distancia) AS puesto FROM (
        SELECT f.id, f.vector <=> ${vector}::vector AS distancia FROM ${visibles} WHERE ${filtro}
        ORDER BY f.vector <=> ${vector}::vector LIMIT 40
      ) s
    ),
    palabras AS (
      SELECT id, row_number() OVER (ORDER BY rango DESC) AS puesto FROM (
        SELECT f.id, ts_rank_cd(f.busqueda, q, 1) AS rango FROM ${visibles}, consulta WHERE ${filtro} AND f.busqueda @@ q
        ORDER BY rango DESC LIMIT 40
      ) p
    ),
    unidos AS (
      SELECT id, coalesce(1.0 / (60 + s.puesto), 0) + coalesce(1.0 / (60 + p.puesto), 0) AS puntos
      FROM significado s FULL JOIN palabras p USING (id)
      ORDER BY puntos DESC LIMIT ${b.limite}
    )
    SELECT f.id, CASE WHEN f.video_id IS NULL THEN 'material' ELSE 'video' END AS tipo,
           coalesce(f.video_id, f.material_id) AS contenido_id, coalesce(v.titulo, d.titulo) AS titulo,
           f.materia_id, m.nombre AS materia, t.nombre AS tema, u.nombre || ' ' || u.apellido AS autor,
           f.inicio_s, f.fin_s, f.pagina, f.texto,
           ts_headline('espanol', f.texto, q, ${`StartSel=${MARCA.abre}, StopSel=${MARCA.cierra}, MaxWords=28, MinWords=14, MaxFragments=1`}) AS extracto,
           1 - (f.vector <=> ${vector}::vector) AS similitud,
           coalesce((SELECT count(*) FROM unnest(lexemas) l WHERE l = ANY (tsvector_to_array(f.busqueda)))::float8
                    / nullif(cardinality(lexemas), 0), 0) AS palabras
    FROM unidos
    JOIN fragmentos f USING (id)
    CROSS JOIN consulta
    LEFT JOIN videos v ON v.id = f.video_id
    LEFT JOIN materiales d ON d.id = f.material_id
    LEFT JOIN temas t ON t.id = coalesce(v.tema_id, d.tema_id)
    JOIN materias m ON m.id = f.materia_id
    JOIN usuarios u ON u.id = coalesce(v.autor_id, d.autor_id)
    ORDER BY puntos DESC`);
}
