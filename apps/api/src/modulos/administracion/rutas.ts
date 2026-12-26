import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ZONA_HORARIA } from '../../config.js';
import { anotar, registrarUso } from '../../comun/avisos.js';
import { bd, json, sql } from '../../comun/bd.js';
import { conflicto, invalido } from '../../comun/errores.js';
import { aCsv } from '../../comun/csv.js';
import { leerParametros } from '../../comun/parametros.js';
import { servicios } from '../../comun/servicios.js';
import { conSesion, quien, soloAdministrador } from '../../comun/sesion.js';
import { AFIRMACIONES, puntajeSus } from './sus.js';

const tags = ['Administración'];
const rango = z.object({ desde: z.iso.date(), hasta: z.iso.date() });
const dia = sql`(creado_en AT TIME ZONE ${ZONA_HORARIA})::date`;

/** Notificaciones, encuesta de usabilidad, parámetros, registros de uso y resumen. */
export const rutasAdministracion: FastifyPluginAsyncZod = async (app) => {
  const usuario = { onRequest: conSesion };
  const administrador = { onRequest: soloAdministrador };

  // --- Para todos ---------------------------------------------------------------------

  app.get('/notificaciones', { ...usuario, schema: { tags, summary: 'Notificaciones recientes' } }, async (peticion) => {
    const { id } = quien(peticion);
    const [notificaciones, sinLeer] = await Promise.all([
      bd.filas(sql`SELECT id, titulo, cuerpo, enlace, leida_en, creada_en FROM notificaciones WHERE usuario_id = ${id} ORDER BY id DESC LIMIT 60`),
      bd.fila<{ n: number }>(sql`SELECT count(*) AS n FROM notificaciones WHERE usuario_id = ${id} AND leida_en IS NULL`),
    ]);
    return { sin_leer: sinLeer!.n, notificaciones };
  });

  app.post(
    '/notificaciones/lectura',
    { ...usuario, schema: { tags, summary: 'Marcar como leídas algunas notificaciones, o todas si no se indican', body: z.object({ ids: z.array(z.number().int()).max(100).optional() }) } },
    async (peticion, respuesta) => {
      const { ids } = peticion.body;
      await bd.ejecutar(sql`
        UPDATE notificaciones SET leida_en = now() WHERE usuario_id = ${quien(peticion).id} AND leida_en IS NULL AND (${ids ?? null}::bigint[] IS NULL OR id = ANY(${ids ?? null}::bigint[]))`);
      return respuesta.status(204).send();
    },
  );

  app.get('/encuesta', { ...usuario, schema: { tags, summary: 'Encuesta de usabilidad (SUS)' } }, async (peticion) => {
    const [{ encuesta_sus_abierta }, mia] = await Promise.all([
      leerParametros(),
      bd.fila(sql`SELECT respuestas, comentario FROM respuestas_sus WHERE usuario_id = ${quien(peticion).id}`),
    ]);
    return { abierta: encuesta_sus_abierta, afirmaciones: AFIRMACIONES, mi_respuesta: mia ?? null };
  });

  app.put(
    '/encuesta',
    {
      ...usuario,
      schema: {
        tags,
        summary: 'Responder la encuesta. Se puede cambiar mientras siga abierta',
        body: z.object({ respuestas: z.array(z.number().int().min(1).max(5)).length(10), comentario: z.string().trim().max(2000).default('') }),
      },
    },
    async (peticion, respuesta) => {
      const { encuesta_sus_abierta } = await leerParametros();
      if (!encuesta_sus_abierta) throw conflicto('La encuesta no está abierta en este momento.');
      const { id, rol } = quien(peticion);
      if (rol === 'administrador') throw invalido('La encuesta es para estudiantes y tutores.');
      const { respuestas, comentario } = peticion.body;
      await bd.ejecutar(sql`
        INSERT INTO respuestas_sus (usuario_id, respuestas, puntaje, comentario) VALUES (${id}, ${respuestas}, ${puntajeSus(respuestas)}, ${comentario})
        ON CONFLICT (usuario_id) DO UPDATE SET respuestas = EXCLUDED.respuestas, puntaje = EXCLUDED.puntaje, comentario = EXCLUDED.comentario, creada_en = now()`);
      registrarUso(id, 'encuesta_respondida');
      return respuesta.status(204).send();
    },
  );

  // --- Solo administración ----------------------------------------------------------------

  app.get('/admin/resumen', { ...administrador, schema: { tags, summary: 'Cifras generales, pendientes y actividad por semana' } }, async () => {
    const [cifras, pendientes, semanas, asistente] = await Promise.all([
      bd.fila(sql`
        SELECT (SELECT count(*) FROM usuarios WHERE estado = 'activo') AS usuarios,
               (SELECT count(*) FROM usuarios WHERE estado = 'activo' AND ultimo_acceso_en > now() - interval '7 days') AS activos_semana,
               (SELECT count(*) FROM usuarios WHERE estado = 'activo' AND rol = 'estudiante') AS estudiantes,
               (SELECT count(DISTINCT usuario_id) FROM tutor_materias) AS tutores,
               (SELECT count(*) FROM videos WHERE estado = 'publicado') AS videos,
               (SELECT coalesce(sum(duracion_s), 0) FROM videos WHERE estado = 'publicado') AS segundos_video,
               (SELECT count(*) FROM materiales WHERE estado = 'publicado') AS documentos,
               (SELECT count(*) FROM tutorias WHERE estado = 'finalizada') AS tutorias_dadas,
               (SELECT count(*) FROM tutorias WHERE estado IN ('programada', 'en_curso') AND fin > now()) AS tutorias_proximas,
               (SELECT count(*) FROM inscripciones WHERE asistencia_en IS NOT NULL) AS asistencias`),
      bd.fila(sql`
        SELECT (SELECT count(*) FROM solicitudes_tutor WHERE estado = 'pendiente') AS solicitudes_tutor,
               (SELECT count(DISTINCT (tipo, contenido_id)) FROM denuncias WHERE resuelta_en IS NULL) AS denuncias,
               (SELECT count(*) FROM respuestas_reportadas WHERE revisada_en IS NULL) AS reportes_asistente,
               (SELECT count(*) FROM solicitudes_tutoria WHERE estado = 'abierta') AS solicitudes_tutoria`),
      bd.filas(sql`
        SELECT to_char(s.semana, 'YYYY-MM-DD') AS semana, count(DISTINCT e.usuario_id) AS usuarios,
               count(*) FILTER (WHERE e.tipo = 'video_visto') AS videos_vistos, count(*) FILTER (WHERE e.tipo = 'pregunta_asistente') AS preguntas,
               count(*) FILTER (WHERE e.tipo = 'asistencia') AS asistencias
        FROM generate_series(date_trunc('week', now() AT TIME ZONE ${ZONA_HORARIA}) - interval '11 weeks', date_trunc('week', now() AT TIME ZONE ${ZONA_HORARIA}), interval '1 week') s(semana)
        LEFT JOIN eventos_uso e ON e.creado_en AT TIME ZONE ${ZONA_HORARIA} >= s.semana AND e.creado_en AT TIME ZONE ${ZONA_HORARIA} < s.semana + interval '1 week'
        GROUP BY s.semana ORDER BY s.semana`),
      bd.fila(sql`
        SELECT count(*) AS preguntas, coalesce(sum(costo_usd), 0) AS costo_usd, avg(milisegundos) FILTER (WHERE tipo = 'respuesta') AS milisegundos,
               count(*) FILTER (WHERE tipo = 'sin_resultados') AS sin_resultados
        FROM uso_asistente WHERE creado_en > now() - interval '30 days'`),
    ]);
    return { cifras, pendientes, semanas, asistente: { ...asistente, proveedor: servicios.lenguaje?.nombre ?? null, modelo: servicios.lenguaje?.modelo ?? null } };
  });

  /** Las cuatro tareas que se asignan en la prueba piloto. Se deducen del uso: nadie tiene que marcarlas. */
  app.get('/admin/tareas', { ...administrador, schema: { tags, summary: 'Qué tareas de la prueba piloto completó cada estudiante' } }, async () => ({
    estudiantes: await bd.filas(sql`
      SELECT u.id, u.nombre, u.apellido,
             EXISTS (SELECT 1 FROM eventos_uso WHERE usuario_id = u.id AND tipo = 'busqueda') AS buscar_video,
             EXISTS (SELECT 1 FROM inscripciones i JOIN tutorias t ON t.id = i.tutoria_id WHERE i.estudiante_id = u.id AND t.modalidad = 'en_linea' AND i.asistencia_en IS NOT NULL) AS tutoria_en_linea,
             EXISTS (SELECT 1 FROM inscripciones i JOIN tutorias t ON t.id = i.tutoria_id WHERE i.estudiante_id = u.id AND t.modalidad = 'presencial') AS tutoria_presencial,
             EXISTS (SELECT 1 FROM eventos_uso WHERE usuario_id = u.id AND tipo = 'pregunta_asistente') AS asistente
      FROM usuarios u WHERE u.estado = 'activo' AND u.rol = 'estudiante' ORDER BY u.nombre, u.apellido LIMIT 1000`),
  }));

  app.get('/admin/parametros', { ...administrador, schema: { tags, summary: 'Parámetros del sistema' } }, async () => ({
    parametros: await bd.filas(sql`SELECT clave, valor, descripcion, actualizado_en FROM parametros ORDER BY clave`),
  }));

  app.patch(
    '/admin/parametros',
    {
      ...administrador,
      schema: {
        tags,
        summary: 'Cambiar parámetros',
        body: z
          .object({
            nota_minima_tutor: z.number().min(0).max(20),
            preguntas_diarias: z.number().int().min(0).max(1000),
            encuesta_sus_abierta: z.boolean(),
            cupo_maximo_en_linea: z.number().int().min(1).max(20),
            espacio_por_persona_gb: z.number().min(0).max(1000),
          })
          .partial(),
      },
    },
    async (peticion, respuesta) => {
      const { id } = quien(peticion);
      await bd.transaccion(async (tx) => {
        for (const [clave, valor] of Object.entries(peticion.body)) {
          await tx.ejecutar(sql`UPDATE parametros SET valor = ${json(valor)}::jsonb, actualizado_por = ${id}, actualizado_en = now() WHERE clave = ${clave}`);
        }
        await anotar(id, 'cambiar_parametros', peticion.body, tx);
      });
      return respuesta.status(204).send();
    },
  );

  app.get('/admin/uso', { ...administrador, schema: { tags, summary: 'Registros de uso agrupados por tipo', querystring: rango } }, async ({ query }) => {
    const filtro = sql`${dia} BETWEEN ${query.desde}::date AND ${query.hasta}::date`;
    const [tipos, usuarios, asistente] = await Promise.all([
      bd.filas(sql`SELECT tipo, count(*) AS eventos, count(DISTINCT usuario_id) AS usuarios FROM eventos_uso WHERE ${filtro} GROUP BY tipo ORDER BY eventos DESC`),
      bd.fila<{ n: number }>(sql`SELECT count(DISTINCT usuario_id) AS n FROM eventos_uso WHERE ${filtro}`),
      bd.filas(sql`
        SELECT proveedor, modelo, count(*) AS preguntas, avg(milisegundos) AS milisegundos, sum(costo_usd) AS costo_usd FROM uso_asistente
        WHERE ${filtro} AND proveedor <> 'ninguno' GROUP BY 1, 2 ORDER BY preguntas DESC`),
    ]);
    return { usuarios: usuarios!.n, tipos, asistente };
  });

  app.get('/admin/uso.csv', { ...administrador, schema: { tags, summary: 'Registros de uso, uno por fila y sin nombres', querystring: rango } }, async ({ query }, respuesta) => {
    const filas = await bd.filas<Record<string, unknown>>(sql`
      SELECT to_char(creado_en AT TIME ZONE ${ZONA_HORARIA}, 'YYYY-MM-DD HH24:MI:SS') AS fecha, usuario_id, tipo, entidad_id, datos
      FROM eventos_uso WHERE ${dia} BETWEEN ${query.desde}::date AND ${query.hasta}::date ORDER BY id LIMIT 200000`);
    return respuesta
      .type('text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="uso-${query.desde}-a-${query.hasta}.csv"`)
      .send(aCsv(filas, { fecha: 'Fecha', usuario_id: 'Usuario', tipo: 'Evento', entidad_id: 'Elemento', datos: 'Datos' }));
  });

  app.get('/admin/busquedas', { ...administrador, schema: { tags, summary: 'Lo que se buscó en 90 días y no apareció en la biblioteca, sin nombres' } }, async () => ({
    busquedas: await bd.filas(sql`
      SELECT min(datos->>'texto') AS texto, count(*) AS veces, max(creado_en) AS ultima FROM eventos_uso
      WHERE tipo = 'busqueda_sin_resultados' AND creado_en > now() - interval '90 days'
      GROUP BY lower(unaccent(datos->>'texto')) ORDER BY veces DESC, ultima DESC LIMIT 100`),
  }));

  app.get('/admin/encuesta', { ...administrador, schema: { tags, summary: 'Resultados de la encuesta SUS' } }, async () => {
    const [resumen, porAfirmacion, puntajes, comentarios] = await Promise.all([
      bd.fila(sql`
        SELECT count(*) AS respuestas, avg(s.puntaje) AS promedio, stddev_samp(s.puntaje) AS desviacion, avg(s.puntaje) FILTER (WHERE u.rol = 'estudiante') AS promedio_estudiantes,
               avg(s.puntaje) FILTER (WHERE u.rol = 'tutor') AS promedio_tutores
        FROM respuestas_sus s JOIN usuarios u ON u.id = s.usuario_id`),
      bd.filas<{ n: number; promedio: number }>(sql`
        SELECT r.n, avg(r.valor) AS promedio FROM respuestas_sus s, unnest(s.respuestas) WITH ORDINALITY AS r(valor, n) GROUP BY r.n ORDER BY r.n`),
      bd.filas<{ puntaje: number }>(sql`SELECT puntaje FROM respuestas_sus ORDER BY puntaje`),
      bd.filas(sql`SELECT comentario, creada_en FROM respuestas_sus WHERE comentario <> '' ORDER BY creada_en DESC LIMIT 100`),
    ]);
    return {
      ...resumen,
      afirmaciones: AFIRMACIONES.map((texto, i) => ({ texto, promedio: porAfirmacion.find((p) => p.n === i + 1)?.promedio ?? null })),
      puntajes: puntajes.map((p) => p.puntaje),
      comentarios,
    };
  });

  app.get('/admin/encuesta.csv', { ...administrador, schema: { tags, summary: 'Respuestas SUS sin nombres' } }, async (_peticion, respuesta) => {
    const filas = await bd.filas<{ rol: string; respuestas: number[]; puntaje: number; comentario: string }>(sql`
      SELECT u.rol, s.respuestas, s.puntaje, s.comentario FROM respuestas_sus s JOIN usuarios u ON u.id = s.usuario_id ORDER BY s.creada_en`);
    const preguntas = Object.fromEntries(AFIRMACIONES.map((_, i) => [`p${i + 1}`, `P${i + 1}`]));
    return respuesta
      .type('text/csv; charset=utf-8')
      .header('content-disposition', 'attachment; filename="encuesta-sus.csv"')
      .send(
        aCsv(
          filas.map(({ respuestas, ...f }, i) => ({ participante: i + 1, ...f, ...Object.fromEntries(respuestas.map((r, j) => [`p${j + 1}`, r])) })),
          { participante: 'Participante', rol: 'Rol', ...preguntas, puntaje: 'Puntaje SUS', comentario: 'Comentario' },
        ),
      );
  });

  app.get('/admin/bitacora', { ...administrador, schema: { tags, summary: 'Acciones de los administradores' } }, async () => ({
    acciones: await bd.filas(sql`
      SELECT b.id, b.accion, b.detalle, b.creada_en, u.nombre || ' ' || u.apellido AS administrador FROM bitacora b LEFT JOIN usuarios u ON u.id = b.administrador_id
      ORDER BY b.id DESC LIMIT 200`),
  }));
};
