import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bd, sql, todas, type Bd } from '../../comun/bd.js';
import { exigir, invalido, noEncontrado, prohibido } from '../../comun/errores.js';
import { puedeEditar, quien } from '../../comun/sesion.js';
import { fichaDeVideo, tablasDeVideo } from './consultas.js';
import { validarUbicacion } from './videos.js';

const tags = ['Videos y cursos'];
const id = z.object({ id: z.uuid() });
const datosDeCurso = z.object({
  titulo: z.string().trim().min(3).max(160),
  descripcion: z.string().trim().max(4000).default(''),
  materia_id: z.number().int(),
  videos: z.array(z.uuid()).min(1).max(100),
});

const autorDe = sql`jsonb_build_object('id', u.id, 'nombre', u.nombre, 'apellido', u.apellido, 'tiene_foto', u.foto_clave IS NOT NULL,
  'verificado', EXISTS (SELECT 1 FROM tutor_materias tm WHERE tm.usuario_id = u.id AND tm.materia_id = c.materia_id)) AS autor`;

async function ordenarVideos(tx: Bd, cursoId: string, videos: string[]) {
  const unicos = [...new Set(videos)];
  await tx.ejecutar(sql`DELETE FROM curso_videos WHERE curso_id = ${cursoId}`);
  const agregados = await tx.ejecutar(sql`
    INSERT INTO curso_videos (curso_id, video_id, orden)
    SELECT ${cursoId}, v.id, o.orden FROM unnest(${unicos}::uuid[]) WITH ORDINALITY AS o(id, orden) JOIN videos v ON v.id = o.id AND v.estado = 'publicado'`);
  if (agregados !== unicos.length) throw invalido('Alguno de los videos ya no está disponible.');
}

/** Cursos: secuencias ordenadas de videos ya publicados. */
export const rutasCursos: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/cursos',
    {
      schema: {
        tags,
        summary: 'Listar cursos',
        querystring: z.object({ materia: z.coerce.number().int().optional(), autor: z.uuid().optional(), buscar: z.string().trim().max(200).optional() }),
      },
    },
    async ({ query, usuario }) => {
      const condiciones = [sql`NOT c.oculto`];
      if (query.materia) condiciones.push(sql`c.materia_id = ${query.materia}`);
      if (query.autor) condiciones.push(sql`c.autor_id = ${query.autor}`);
      if (query.buscar) {
        condiciones.push(sql`(to_tsvector('espanol', c.titulo || ' ' || c.descripcion || ' ' || m.nombre) @@ websearch_to_tsquery('espanol', ${query.buscar})
          OR word_similarity(unaccent(${query.buscar}), unaccent(c.titulo)) > 0.6)`);
      }
      return {
        cursos: await bd.filas(sql`
          SELECT c.id, c.titulo, c.descripcion, c.creado_en, c.materia_id, m.nombre AS materia, ${autorDe}, x.*
          FROM cursos c JOIN materias m ON m.id = c.materia_id JOIN usuarios u ON u.id = c.autor_id
          CROSS JOIN LATERAL (
            SELECT count(*) AS videos, coalesce(sum(v.duracion_s), 0) AS duracion_s, count(*) FILTER (WHERE a.completado) AS vistos,
                   (array_agg(v.id ORDER BY cv.orden) FILTER (WHERE v.clave_miniatura IS NOT NULL))[1] AS portada
            FROM curso_videos cv JOIN videos v ON v.id = cv.video_id AND v.estado = 'publicado'
            LEFT JOIN visualizaciones a ON a.video_id = v.id AND a.usuario_id = ${usuario!.id}
            WHERE cv.curso_id = c.id
          ) x
          WHERE ${todas(condiciones)} ORDER BY c.creado_en DESC LIMIT 60`),
      };
    },
  );

  app.get('/cursos/:id', { schema: { tags, summary: 'Curso con sus videos en orden', params: id } }, async (peticion) => {
    const usuario = quien(peticion);
    const curso = await bd.fila<{ autor_id: string; oculto: boolean }>(sql`
      SELECT c.id, c.titulo, c.descripcion, c.creado_en, c.oculto, c.autor_id, c.materia_id, m.nombre AS materia, ${autorDe}
      FROM cursos c JOIN materias m ON m.id = c.materia_id JOIN usuarios u ON u.id = c.autor_id WHERE c.id = ${peticion.params.id}`);
    if (!curso || (curso.oculto && !puedeEditar(usuario, curso.autor_id))) throw noEncontrado('Ese curso no existe.');
    const videos = await bd.filas(sql`
      SELECT ${fichaDeVideo}, coalesce(a.completado, false) AS completado, coalesce(a.ultimo_segundo, 0) AS ultimo_segundo
      FROM curso_videos cv JOIN ${tablasDeVideo} ON v.id = cv.video_id
      LEFT JOIN visualizaciones a ON a.video_id = v.id AND a.usuario_id = ${usuario.id}
      WHERE cv.curso_id = ${peticion.params.id} AND v.estado = 'publicado' ORDER BY cv.orden`);
    return { ...curso, videos, puede_editar: puedeEditar(usuario, curso.autor_id) };
  });

  app.post('/cursos', { schema: { tags, summary: 'Crear un curso', body: datosDeCurso } }, async (peticion, respuesta) => {
    const { body } = peticion;
    await validarUbicacion(body.materia_id);
    const curso = await bd.transaccion(async (tx) => {
      const nuevo = (await tx.fila<{ id: string }>(sql`
        INSERT INTO cursos (autor_id, materia_id, titulo, descripcion) VALUES (${quien(peticion).id}, ${body.materia_id}, ${body.titulo}, ${body.descripcion})
        RETURNING id`))!;
      await ordenarVideos(tx, nuevo.id, body.videos);
      return nuevo;
    });
    return respuesta.status(201).send(curso);
  });

  const exigirPropio = async (cursoId: string, usuario: ReturnType<typeof quien>) => {
    const curso = exigir(await bd.fila<{ autor_id: string }>(sql`SELECT autor_id FROM cursos WHERE id = ${cursoId}`), 'Ese curso no existe.');
    if (!puedeEditar(usuario, curso.autor_id)) throw prohibido();
  };

  app.put('/cursos/:id', { schema: { tags, summary: 'Cambiar un curso y el orden de sus videos', params: id, body: datosDeCurso } }, async (peticion, respuesta) => {
    const { params, body } = peticion;
    await exigirPropio(params.id, quien(peticion));
    await validarUbicacion(body.materia_id);
    await bd.transaccion(async (tx) => {
      await tx.ejecutar(sql`UPDATE cursos SET titulo = ${body.titulo}, descripcion = ${body.descripcion}, materia_id = ${body.materia_id} WHERE id = ${params.id}`);
      await ordenarVideos(tx, params.id, body.videos);
    });
    return respuesta.status(204).send();
  });

  app.delete('/cursos/:id', { schema: { tags, summary: 'Borrar un curso. Sus videos se conservan', params: id } }, async (peticion, respuesta) => {
    await exigirPropio(peticion.params.id, quien(peticion));
    await bd.ejecutar(sql`DELETE FROM cursos WHERE id = ${peticion.params.id}`);
    return respuesta.status(204).send();
  });
};
