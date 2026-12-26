import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { anotar, avisar, registrarUso } from '../../comun/avisos.js';
import { bd, sql } from '../../comun/bd.js';
import { exigir, invalido, prohibido } from '../../comun/errores.js';
import { puedeEditar, quien, soloAdministrador } from '../../comun/sesion.js';
import { videoVisible } from './videos.js';

const tags = ['Videos y cursos'];
const id = z.object({ id: z.uuid() });

/** Valoraciones, comentarios, avance de reproducción y denuncias. */
export const rutasComunidad: FastifyPluginAsyncZod = async (app) => {
  app.put(
    '/videos/:id/valoracion',
    { schema: { tags, summary: 'Valorar un video de 1 a 5, o quitar la valoración con null', params: id, body: z.object({ puntaje: z.number().int().min(1).max(5).nullable() }) } },
    async (peticion) => {
      const usuario = quien(peticion);
      const video = await videoVisible(peticion.params.id, usuario);
      if (video.autor_id === usuario.id) throw prohibido('No puedes valorar tu propio video.');
      const { puntaje } = peticion.body;
      if (puntaje === null) await bd.ejecutar(sql`DELETE FROM valoraciones WHERE video_id = ${video.id} AND usuario_id = ${usuario.id}`);
      else {
        await bd.ejecutar(sql`
          INSERT INTO valoraciones (video_id, usuario_id, puntaje) VALUES (${video.id}, ${usuario.id}, ${puntaje})
          ON CONFLICT (video_id, usuario_id) DO UPDATE SET puntaje = EXCLUDED.puntaje, creada_en = now()`);
        registrarUso(usuario.id, 'valoracion', video.id, { puntaje });
      }
      return bd.fila(sql`SELECT cantidad AS votos, promedio AS valoracion FROM valoracion_videos WHERE video_id = ${video.id}`);
    },
  );

  app.put(
    '/videos/:id/avance',
    { schema: { tags, summary: 'Guardar hasta dónde vio el usuario', params: id, body: z.object({ segundo: z.number().min(0), completado: z.boolean().default(false) }) } },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { segundo, completado } = peticion.body;
      const video = await videoVisible(peticion.params.id, usuario);
      // La primera vez cuenta como una vista; volver a verlo no suma.
      const primera = await bd.ejecutar(sql`
        INSERT INTO visualizaciones (video_id, usuario_id, ultimo_segundo, completado) VALUES (${video.id}, ${usuario.id}, ${segundo}, ${completado})
        ON CONFLICT DO NOTHING`);
      if (primera) {
        await bd.ejecutar(sql`UPDATE videos SET vistas = vistas + 1 WHERE id = ${video.id}`);
        registrarUso(usuario.id, 'video_visto', video.id);
      } else {
        await bd.ejecutar(sql`
          UPDATE visualizaciones SET ultimo_segundo = ${segundo}, completado = ${completado}, actualizada_en = now()
          WHERE video_id = ${video.id} AND usuario_id = ${usuario.id}`);
      }
      return respuesta.status(204).send();
    },
  );

  app.get('/videos/:id/comentarios', { schema: { tags, summary: 'Comentarios de un video', params: id } }, async (peticion) => {
    const usuario = quien(peticion);
    const video = await videoVisible(peticion.params.id, usuario);
    return {
      comentarios: await bd.filas(sql`
        SELECT c.id, c.respuesta_a, c.texto, c.segundo, c.creado_en, c.oculto,
               jsonb_build_object('id', u.id, 'nombre', u.nombre, 'apellido', u.apellido, 'tiene_foto', u.foto_clave IS NOT NULL,
                 'verificado', EXISTS (SELECT 1 FROM tutor_materias tm WHERE tm.usuario_id = u.id AND tm.materia_id = ${video.materia_id})) AS autor
        FROM comentarios c JOIN usuarios u ON u.id = c.usuario_id
        WHERE c.video_id = ${video.id} AND (NOT c.oculto OR ${usuario.rol === 'administrador'})
        ORDER BY c.creado_en LIMIT 500`),
    };
  });

  app.post(
    '/videos/:id/comentarios',
    {
      schema: {
        tags,
        summary: 'Comentar un video o responder un comentario',
        params: id,
        body: z.object({ texto: z.string().trim().min(1).max(2000), respuesta_a: z.number().int().nullish(), segundo: z.number().min(0).nullish() }),
      },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { texto, respuesta_a, segundo } = peticion.body;
      const video = await videoVisible(peticion.params.id, usuario);
      let destinatario = video.autor_id;
      let padre: number | null = null;
      if (respuesta_a) {
        const original = exigir(
          await bd.fila<{ id: number; usuario_id: string; respuesta_a: number | null }>(sql`
            SELECT id, usuario_id, respuesta_a FROM comentarios WHERE id = ${respuesta_a} AND video_id = ${video.id}`),
          'Ese comentario ya no existe.',
        );
        destinatario = original.usuario_id;
        padre = original.respuesta_a ?? original.id; // las conversaciones tienen un solo nivel
      }
      const comentario = await bd.fila<{ id: number }>(sql`
        INSERT INTO comentarios (video_id, usuario_id, respuesta_a, texto, segundo) VALUES (${video.id}, ${usuario.id}, ${padre}, ${texto}, ${segundo})
        RETURNING id`);
      if (destinatario !== usuario.id) {
        await avisar(destinatario, {
          titulo: `${usuario.nombre} ${usuario.apellido} ${respuesta_a ? 'respondió tu comentario' : 'comentó tu video'}`,
          cuerpo: texto.slice(0, 160),
          enlace: `/videos/${video.id}#comentarios`,
        });
      }
      registrarUso(usuario.id, 'comentario', video.id);
      return respuesta.status(201).send(comentario);
    },
  );

  app.delete(
    '/comentarios/:id',
    { schema: { tags, summary: 'Borrar un comentario propio', params: z.object({ id: z.coerce.number().int() }) } },
    async (peticion, respuesta) => {
      const comentario = exigir(await bd.fila<{ usuario_id: string }>(sql`SELECT usuario_id FROM comentarios WHERE id = ${peticion.params.id}`));
      if (!puedeEditar(quien(peticion), comentario.usuario_id)) throw prohibido();
      await bd.ejecutar(sql`DELETE FROM comentarios WHERE id = ${peticion.params.id}`);
      return respuesta.status(204).send();
    },
  );

  // --- Moderación ---------------------------------------------------------------

  const TABLAS = { video: sql`videos`, material: sql`materiales`, comentario: sql`comentarios` };

  app.post(
    '/denuncias',
    {
      schema: {
        tags,
        summary: 'Avisar de un contenido incorrecto o inapropiado',
        body: z.object({
          tipo: z.enum(['video', 'material', 'comentario']),
          contenido_id: z.string().min(1).max(60),
          motivo: z.enum(['error_academico', 'inapropiado', 'derechos_de_autor', 'evaluacion_vigente', 'otro']),
          detalle: z.string().trim().max(1000).default(''),
        }),
      },
    },
    async (peticion, respuesta) => {
      const { tipo, contenido_id, motivo, detalle } = peticion.body;
      exigir(await bd.fila(sql`SELECT 1 AS si FROM ${TABLAS[tipo]} WHERE id::text = ${contenido_id}`), 'Ese contenido ya no existe.');
      await bd.ejecutar(sql`
        INSERT INTO denuncias (usuario_id, tipo, contenido_id, motivo, detalle) VALUES (${quien(peticion).id}, ${tipo}, ${contenido_id}, ${motivo}, ${detalle})
        ON CONFLICT (usuario_id, tipo, contenido_id) DO UPDATE SET motivo = EXCLUDED.motivo, detalle = EXCLUDED.detalle,
          resuelta_en = NULL, resuelta_por = NULL, accion = NULL, creada_en = now()`);
      return respuesta.status(204).send();
    },
  );

  app.get('/admin/denuncias', { onRequest: soloAdministrador, schema: { tags, summary: 'Contenido denunciado sin resolver' } }, async () => ({
    denuncias: await bd.filas(sql`
      SELECT d.tipo, d.contenido_id, count(*) AS cantidad, min(d.creada_en) AS desde,
             jsonb_agg(jsonb_build_object('motivo', d.motivo, 'detalle', d.detalle, 'por', q.nombre || ' ' || q.apellido) ORDER BY d.id) AS motivos,
             coalesce(v.titulo, mt.titulo, c.texto) AS resumen, coalesce(v.id, c.video_id) AS video_id,
             a.id AS autor_id, a.nombre || ' ' || a.apellido AS autor
      FROM denuncias d
      JOIN usuarios q ON q.id = d.usuario_id
      LEFT JOIN videos v ON d.tipo = 'video' AND v.id::text = d.contenido_id
      LEFT JOIN materiales mt ON d.tipo = 'material' AND mt.id::text = d.contenido_id
      LEFT JOIN comentarios c ON d.tipo = 'comentario' AND c.id::text = d.contenido_id
      LEFT JOIN usuarios a ON a.id = coalesce(v.autor_id, mt.autor_id, c.usuario_id)
      WHERE d.resuelta_en IS NULL AND a.id IS NOT NULL
      GROUP BY d.tipo, d.contenido_id, v.id, v.titulo, mt.titulo, c.texto, c.video_id, a.id, a.nombre, a.apellido
      ORDER BY desde`),
  }));

  app.get('/admin/ocultos', { onRequest: soloAdministrador, schema: { tags, summary: 'Contenido que ocultó la administración' } }, async () => ({
    ocultos: await bd.filas(sql`
      SELECT x.tipo, x.contenido_id, x.resumen, x.video_id, a.id AS autor_id, a.nombre || ' ' || a.apellido AS autor, b.motivo, b.creada_en AS oculto_desde
      FROM (SELECT 'video' AS tipo, id::text AS contenido_id, titulo AS resumen, id AS video_id, autor_id FROM videos WHERE estado = 'oculto'
            UNION ALL SELECT 'material', id::text, titulo, NULL, autor_id FROM materiales WHERE estado = 'oculto'
            UNION ALL SELECT 'comentario', id::text, texto, video_id, usuario_id FROM comentarios WHERE oculto) x
      JOIN usuarios a ON a.id = x.autor_id
      LEFT JOIN LATERAL (
        SELECT detalle->>'motivo' AS motivo, creada_en FROM bitacora
        WHERE accion = 'moderacion_ocultar' AND detalle->>'tipo' = x.tipo AND detalle->>'contenido_id' = x.contenido_id ORDER BY id DESC LIMIT 1) b ON true
      ORDER BY b.creada_en DESC NULLS LAST LIMIT 200`),
  }));

  app.post(
    '/admin/moderacion',
    {
      onRequest: soloAdministrador,
      schema: {
        tags,
        summary: 'Ocultar, volver a mostrar o descartar las denuncias de un contenido',
        body: z.object({
          tipo: z.enum(['video', 'material', 'comentario']),
          contenido_id: z.string().min(1).max(60),
          accion: z.enum(['ocultar', 'mostrar', 'descartar']),
          motivo: z.string().trim().max(500).default(''),
        }),
      },
    },
    async (peticion, respuesta) => {
      const { tipo, contenido_id, accion, motivo } = peticion.body;
      const administrador = quien(peticion).id;
      if (accion === 'ocultar' && !motivo) throw invalido('Escribe el motivo: se le envía a quien publicó el contenido.');
      await bd.transaccion(async (tx) => {
        if (accion !== 'descartar') {
          const cambio = tipo === 'comentario' ? sql`oculto = ${accion === 'ocultar'}` : sql`estado = ${accion === 'ocultar' ? 'oculto' : 'publicado'}::estado_contenido`;
          const condicion = tipo === 'comentario' ? sql`TRUE` : sql`estado IN ('publicado', 'oculto')`;
          const autor = tipo === 'comentario' ? sql`usuario_id` : sql`autor_id`;
          const contenido = await tx.fila<{ autor: string }>(sql`
            UPDATE ${TABLAS[tipo]} SET ${cambio} WHERE id::text = ${contenido_id} AND ${condicion} RETURNING ${autor} AS autor`);
          if (accion === 'ocultar' && contenido) {
            const nombre = { video: 'un video', material: 'un documento', comentario: 'un comentario' }[tipo];
            await avisar(contenido.autor, { titulo: `La administración ocultó ${nombre} tuyo`, cuerpo: motivo }, tx);
          }
        }
        if (accion !== 'mostrar') {
          await tx.ejecutar(sql`
            UPDATE denuncias SET resuelta_en = now(), resuelta_por = ${administrador}, accion = ${accion}
            WHERE tipo = ${tipo} AND contenido_id = ${contenido_id} AND resuelta_en IS NULL`);
        }
        await anotar(administrador, `moderacion_${accion}`, { tipo, contenido_id, motivo }, tx);
      });
      return respuesta.status(204).send();
    },
  );
};
