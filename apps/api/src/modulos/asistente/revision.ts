import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { avisar, registrarUso } from '../../comun/avisos.js';
import { bd, json, sql } from '../../comun/bd.js';
import { conflicto, exigir, invalido } from '../../comun/errores.js';
import { quien, soloTutor, type UsuarioSesion } from '../../comun/sesion.js';
import { AMPLIAR } from './instrucciones.js';

const tags = ['Asistente de IA'];
const fuente = z.object({
  n: z.number().int(),
  tipo: z.enum(['video', 'material']),
  contenido_id: z.string().max(60),
  titulo: z.string().max(200),
  materia: z.string().max(200),
  inicio_s: z.number().nullable(),
  pagina: z.number().nullable(),
  extracto: z.string().max(500),
});

const dictamen = z.enum(['correcta', 'incompleta', 'incorrecta']);
const estado = z.object({ estado: z.enum(['pendientes', 'revisadas']).default('pendientes') });

/** Materia del video o documento más citado. Sirve para saber qué tutor revisa cuando el estudiante no eligió materia. */
export const materiaCitada = async (fuentes: { contenido_id: string }[]) =>
  (await bd.fila<{ materia_id: number }>(sql`
    SELECT materia_id FROM fragmentos WHERE coalesce(video_id, material_id)::text = ANY(${fuentes.map((f) => f.contenido_id)}::text[])
    GROUP BY materia_id ORDER BY count(DISTINCT coalesce(video_id, material_id)) DESC LIMIT 1`))?.materia_id;

/** Lo que revisan los tutores: respuestas que un estudiante marcó como incorrectas y conversaciones guardadas con autorización. */
export const rutasRevision: FastifyPluginAsyncZod = async (app) => {
  app.post(
    '/asistente/reportes',
    {
      schema: {
        tags,
        summary: 'Reportar una respuesta incorrecta. Se comparte solo esa pregunta y su respuesta',
        body: z.object({
          pregunta: z.string().trim().min(1).max(1500),
          respuesta: z.string().trim().min(1).max(12_000),
          fuentes: z.array(fuente).max(10).default([]),
          materia_id: z.number().int().nullish(),
          motivo: z.string().trim().max(1000).default(''),
        }),
      },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { body } = peticion;
      const materia = body.materia_id ?? (await materiaCitada(body.fuentes));
      const reporte = await bd.fila<{ id: number }>(sql`
        INSERT INTO respuestas_reportadas (usuario_id, materia_id, pregunta, respuesta, fuentes, motivo)
        VALUES (${usuario.id}, ${materia}, ${body.pregunta}, ${body.respuesta}, ${json(body.fuentes)}::jsonb, ${body.motivo}) RETURNING id`);
      const revisores = await bd.filas<{ id: string }>(sql`
        SELECT usuario_id AS id FROM tutor_materias WHERE materia_id = ${materia} AND usuario_id <> ${usuario.id}
        UNION SELECT id FROM usuarios WHERE rol = 'administrador' AND estado = 'activo' AND NOT EXISTS (SELECT 1 FROM tutor_materias WHERE materia_id = ${materia})`);
      await avisar(
        revisores.map((r) => r.id),
        { titulo: 'Hay una respuesta del asistente por revisar', cuerpo: body.pregunta.slice(0, 160), enlace: '/revision' },
      );
      registrarUso(usuario.id, 'respuesta_reportada', String(reporte!.id));
      return respuesta.status(201).send(reporte);
    },
  );

  app.get(
    '/asistente/reportes',
    { onRequest: soloTutor, schema: { tags, summary: 'Respuestas reportadas de las materias del tutor', querystring: estado } },
    async (peticion) => {
      const usuario = quien(peticion);
      return {
        reportes: await bd.filas(sql`
          SELECT r.id, r.materia_id, m.nombre AS materia, r.pregunta, r.respuesta, r.fuentes, r.motivo, r.dictamen, r.correccion, r.creada_en, r.revisada_en,
                 v.nombre || ' ' || v.apellido AS revisada_por
          FROM respuestas_reportadas r LEFT JOIN materias m ON m.id = r.materia_id LEFT JOIN usuarios v ON v.id = r.revisada_por
          WHERE (r.revisada_en IS NULL) = ${peticion.query.estado === 'pendientes'} AND (${usuario.rol === 'administrador'} OR r.materia_id = ANY(${usuario.materias_tutor}::int[]))
          ORDER BY coalesce(r.revisada_en, r.creada_en) DESC LIMIT 100`),
      };
    },
  );

  app.post(
    '/asistente/reportes/:id/dictamen',
    {
      onRequest: soloTutor,
      schema: {
        tags,
        summary: 'Dictaminar una respuesta reportada. Avisa a quien la reportó',
        params: z.object({ id: z.coerce.number().int() }),
        body: z.object({ dictamen, correccion: z.string().trim().max(4000).default('') }),
      },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { dictamen, correccion } = peticion.body;
      if (dictamen !== 'correcta' && correccion.length < 10) throw invalido('Escribe la respuesta corregida: es lo que va a leer el estudiante.');
      const reporte = await bd.fila<{ usuario_id: string; pregunta: string }>(sql`
        UPDATE respuestas_reportadas SET dictamen = ${dictamen}, correccion = ${correccion}, revisada_por = ${usuario.id}, revisada_en = now()
        WHERE id = ${peticion.params.id} AND revisada_en IS NULL AND (${usuario.rol === 'administrador'} OR materia_id = ANY(${usuario.materias_tutor}::int[]))
        RETURNING usuario_id, pregunta`);
      if (!reporte) throw conflicto('Esa respuesta ya fue revisada o no es de tus materias.');
      const resultado = { correcta: 'era correcta', incompleta: 'estaba incompleta', incorrecta: 'era incorrecta' }[dictamen];
      await avisar(reporte.usuario_id, {
        titulo: `Un tutor revisó tu reporte: la respuesta ${resultado}`,
        cuerpo: [`Preguntaste: ${reporte.pregunta.slice(0, 200)}`, correccion].filter(Boolean).join('\n\n'),
      });
      registrarUso(usuario.id, 'respuesta_revisada', String(peticion.params.id), { dictamen });
      return respuesta.status(204).send();
    },
  );

  // --- Conversaciones guardadas con autorización ------------------------------------

  /** Respuestas del modelo en las materias de quien revisa. Nunca se consulta de quién es la conversación. */
  const alcance = (u: UsuarioSesion) => sql`r.rol = 'asistente' AND r.tipo = 'respuesta' AND (${u.rol === 'administrador'} OR r.materia_id = ANY(${u.materias_tutor}::int[]))`;

  app.get(
    '/asistente/guardadas',
    { onRequest: soloTutor, schema: { tags, summary: 'Preguntas y respuestas de las conversaciones guardadas, sin decir de quién son', querystring: estado } },
    async (peticion) => {
      const usuario = quien(peticion);
      const [respuestas, totales] = await Promise.all([
        bd.filas(sql`
          SELECT r.id, m.nombre AS materia, p.contenido AS pregunta, r.contenido AS respuesta, r.fuentes, r.creado_en, r.calificacion, r.calificada_en,
                 v.nombre || ' ' || v.apellido AS calificada_por
          FROM mensajes_asistente r LEFT JOIN materias m ON m.id = r.materia_id LEFT JOIN usuarios v ON v.id = r.calificada_por
          JOIN LATERAL (SELECT contenido FROM mensajes_asistente WHERE conversacion_id = r.conversacion_id AND id < r.id AND rol = 'estudiante' AND contenido <> ${AMPLIAR}
                        ORDER BY id DESC LIMIT 1) p ON true
          WHERE ${alcance(usuario)} AND (r.calificacion IS NULL) = ${peticion.query.estado === 'pendientes'}
          ORDER BY coalesce(r.calificada_en, r.creado_en) DESC LIMIT 50`),
        bd.fila(sql`
          SELECT count(*) AS guardadas, count(r.calificacion) AS calificadas, count(*) FILTER (WHERE r.calificacion = 'correcta') AS correctas
          FROM mensajes_asistente r WHERE ${alcance(usuario)}`),
      ]);
      return { respuestas, totales };
    },
  );

  app.put(
    '/asistente/guardadas/:id',
    {
      onRequest: soloTutor,
      schema: { tags, summary: 'Calificar una respuesta guardada', params: z.object({ id: z.coerce.number().int() }), body: z.object({ calificacion: dictamen }) },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      exigir(
        await bd.fila(sql`
          UPDATE mensajes_asistente r SET calificacion = ${peticion.body.calificacion}, calificada_por = ${usuario.id}, calificada_en = now()
          WHERE r.id = ${peticion.params.id} AND ${alcance(usuario)} RETURNING r.id`),
        'Esa respuesta ya no está guardada o no es de tus materias.',
      );
      registrarUso(usuario.id, 'respuesta_revisada', null, { dictamen: peticion.body.calificacion });
      return respuesta.status(204).send();
    },
  );
};
