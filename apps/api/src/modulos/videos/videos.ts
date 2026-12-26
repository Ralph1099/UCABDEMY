import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { registrarUso } from '../../comun/avisos.js';
import { bd, json, sql, todas } from '../../comun/bd.js';
import { conflicto, exigir, invalido, noEncontrado, prohibido } from '../../comun/errores.js';
import { servirMedio } from '../../comun/medios.js';
import { servicios } from '../../comun/servicios.js';
import { esTutorDe, puedeEditar, quien, type UsuarioSesion } from '../../comun/sesion.js';
import { completarSubida } from '../../comun/subidas.js';
import { materiasDelMomento } from '../planificacion/cursando.js';
import { buscarContenido, fichaDeVideo, tablasDeVideo } from './consultas.js';
import { aVtt, type Segmento } from './fragmentar.js';

const tags = ['Videos y cursos'];
const id = z.object({ id: z.uuid() });
const POR_PAGINA = 24;

export const datosDeContenido = z.object({
  titulo: z.string().trim().min(3).max(160),
  descripcion: z.string().trim().max(4000).default(''),
  materia_id: z.number().int(),
  tema_id: z.number().int().nullish(),
});

/** Comprueba que la materia exista y que el tema sea de esa materia. */
export async function validarUbicacion(materiaId: number, temaId?: number | null) {
  const valida = await bd.fila(sql`
    SELECT 1 AS si FROM materias m WHERE m.id = ${materiaId} AND m.activa
      AND (${temaId}::int IS NULL OR EXISTS (SELECT 1 FROM temas WHERE id = ${temaId} AND materia_id = m.id))`);
  if (!valida) throw invalido('Elige una materia y un tema que existan en el catálogo.');
}

interface FilaVideo {
  id: string;
  autor_id: string;
  materia_id: number;
  tema_id: number | null;
  titulo: string;
  estado: 'en_proceso' | 'publicado' | 'oculto' | 'error';
  clave_original: string;
  clave_miniatura: string | null;
}

/** Busca un video que el usuario pueda ver. Los que no están publicados solo los ve su autor o la administración. */
export async function videoVisible(videoId: string, usuario: UsuarioSesion): Promise<FilaVideo> {
  const video = await bd.fila<FilaVideo>(sql`
    SELECT id, autor_id, materia_id, tema_id, titulo, estado, clave_original, clave_miniatura FROM videos WHERE id = ${videoId}`);
  if (!video || (video.estado !== 'publicado' && !puedeEditar(usuario, video.autor_id))) throw noEncontrado('Ese video no existe o ya no está disponible.');
  return video;
}

export const rutasDeVideo: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/videos',
    {
      schema: {
        tags,
        summary: 'Buscar y listar videos. Con "buscar" también revisa lo que se dice en cada video',
        querystring: z.object({
          buscar: z.string().trim().max(200).optional(),
          materia: z.coerce.number().int().optional(),
          tema: z.coerce.number().int().optional(),
          autor: z.uuid().optional(),
          orden: z.enum(['recientes', 'valorados', 'vistos']).default('recientes'),
          pagina: z.coerce.number().int().min(1).default(1),
        }),
      },
    },
    async (peticion) => {
      const { query } = peticion;
      const usuario = quien(peticion);

      if (query.buscar) {
        const encontrados = await buscarContenido({ texto: query.buscar, tipo: 'video', materiaId: query.materia, temaId: query.tema });
        const ids = [...encontrados.keys()];
        const videos = await bd.filas<{ id: string }>(sql`
          SELECT ${fichaDeVideo} FROM ${tablasDeVideo} WHERE v.id = ANY(${ids}::uuid[]) ORDER BY array_position(${ids}::uuid[], v.id)`);
        registrarUso(usuario.id, 'busqueda', null, { materia: query.materia, resultados: videos.length });
        // Lo que nadie encuentra indica qué contenido falta. Se anota sin decir quién lo buscó.
        if (videos.length === 0) registrarUso(null, 'busqueda_sin_resultados', null, { texto: query.buscar });
        return { total: videos.length, por_pagina: videos.length, videos: videos.map((v) => ({ ...v, coincidencia: encontrados.get(v.id) })) };
      }

      const condiciones = [];
      if (query.autor && puedeEditar(usuario, query.autor)) condiciones.push(sql`v.autor_id = ${query.autor}`);
      else {
        condiciones.push(sql`v.estado = 'publicado'`);
        if (query.autor) condiciones.push(sql`v.autor_id = ${query.autor}`);
      }
      if (query.materia) condiciones.push(sql`v.materia_id = ${query.materia}`);
      if (query.tema) condiciones.push(sql`v.tema_id = ${query.tema}`);
      const orden = {
        recientes: sql`coalesce(v.publicado_en, v.creado_en) DESC`,
        valorados: sql`r.ponderada DESC, v.publicado_en DESC`,
        vistos: sql`v.vistas DESC, v.publicado_en DESC`,
      }[query.orden];
      const filtro = todas(condiciones);
      const [total, videos] = await Promise.all([
        bd.fila<{ n: number }>(sql`SELECT count(*) AS n FROM videos v WHERE ${filtro}`),
        bd.filas(sql`
          SELECT ${fichaDeVideo} FROM ${tablasDeVideo} WHERE ${filtro}
          ORDER BY ${orden}, v.id LIMIT ${POR_PAGINA} OFFSET ${(query.pagina - 1) * POR_PAGINA}`),
      ]);
      return { total: total!.n, por_pagina: POR_PAGINA, videos };
    },
  );

  app.get('/videos/continuar', { schema: { tags, summary: 'Videos que el usuario dejó a medias' } }, async (peticion) => ({
    videos: await bd.filas(sql`
      SELECT ${fichaDeVideo}, a.ultimo_segundo FROM ${tablasDeVideo} JOIN visualizaciones a ON a.video_id = v.id
      WHERE a.usuario_id = ${quien(peticion).id} AND NOT a.completado AND a.ultimo_segundo > 5 AND v.estado = 'publicado'
      ORDER BY a.actualizada_en DESC LIMIT 6`),
  }));

  app.get(
    '/videos/mis-materias',
    { schema: { tags, summary: 'Videos de las materias que el usuario está cursando o, si ya terminó el semestre, de las del siguiente' } },
    async (peticion) => {
      const usuario = quien(peticion);
      const momento = await materiasDelMomento(usuario);
      const ids = momento.materias.map((m) => m.id);
      // Uno de cada materia por turno, para que la que tiene más videos no ocupe toda la lista. Los ya vistos van al final.
      const videos = await bd.filas(sql`
        SELECT ${fichaDeVideo} FROM ${tablasDeVideo} LEFT JOIN visualizaciones a ON a.video_id = v.id AND a.usuario_id = ${usuario.id}
        WHERE v.estado = 'publicado' AND v.materia_id = ANY(${ids}::int[])
        ORDER BY coalesce(a.completado, false),
          row_number() OVER (PARTITION BY v.materia_id, coalesce(a.completado, false) ORDER BY r.ponderada DESC, v.publicado_en DESC),
          r.ponderada DESC, v.id
        LIMIT 8`);
      return { ...momento, videos };
    },
  );

  app.post(
    '/videos',
    { schema: { tags, summary: 'Publicar un video ya cargado', body: datosDeContenido.extend({ subida_id: z.uuid(), introductorio: z.boolean().default(false) }) } },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { body } = peticion;
      await validarUbicacion(body.materia_id, body.tema_id);
      const subida = await completarSubida(body.subida_id, usuario.id, 'video');
      const repetido = await bd.fila<{ id: string }>(sql`SELECT id FROM videos WHERE clave_original = ${subida.clave}`);
      if (repetido) return respuesta.send(repetido);
      const video = (await bd.fila<{ id: string }>(sql`
        INSERT INTO videos (autor_id, materia_id, tema_id, titulo, descripcion, introductorio, clave_original)
        VALUES (${usuario.id}, ${body.materia_id}, ${body.tema_id}, ${body.titulo}, ${body.descripcion}, ${body.introductorio}, ${subida.clave}) RETURNING id`))!;
      await servicios.cola.encolar('convertir-video', { videoId: video.id });
      registrarUso(usuario.id, 'video_subido', video.id);
      return respuesta.status(201).send(video);
    },
  );

  app.get('/videos/:id', { schema: { tags, summary: 'Detalle de un video', params: id } }, async (peticion) => {
    const usuario = quien(peticion);
    const { autor_id, materia_id, tema_id } = await videoVisible(peticion.params.id, usuario);
    const [ficha, propio, calidades, cursos, relacionados] = await Promise.all([
      bd.fila(sql`SELECT ${fichaDeVideo} FROM ${tablasDeVideo} WHERE v.id = ${peticion.params.id}`),
      bd.fila(sql`
        SELECT (SELECT puntaje FROM valoraciones WHERE video_id = ${peticion.params.id} AND usuario_id = ${usuario.id}) AS mi_valoracion,
               coalesce((SELECT ultimo_segundo FROM visualizaciones WHERE video_id = ${peticion.params.id} AND usuario_id = ${usuario.id} AND NOT completado), 0) AS ultimo_segundo`),
      bd.filas(sql`SELECT calidad, tipo_mime, tamano FROM video_calidades WHERE video_id = ${peticion.params.id} ORDER BY tamano DESC`),
      bd.filas(sql`
        SELECT c.id, c.titulo FROM curso_videos cv JOIN cursos c ON c.id = cv.curso_id WHERE cv.video_id = ${peticion.params.id} AND NOT c.oculto`),
      bd.filas(sql`
        SELECT ${fichaDeVideo} FROM ${tablasDeVideo}
        WHERE v.estado = 'publicado' AND v.materia_id = ${materia_id} AND v.id <> ${peticion.params.id}
        ORDER BY (v.tema_id IS NOT DISTINCT FROM ${tema_id}::int) DESC, r.ponderada DESC LIMIT 6`),
    ]);
    return {
      ...ficha,
      ...propio,
      calidades,
      cursos,
      relacionados,
      puede_editar: puedeEditar(usuario, autor_id),
      puede_corregir: puedeEditar(usuario, autor_id) || esTutorDe(usuario, materia_id),
    };
  });

  app.patch(
    '/videos/:id',
    { schema: { tags, summary: 'Cambiar los datos de un video', params: id, body: datosDeContenido.extend({ introductorio: z.boolean().optional() }) } },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const video = await videoVisible(peticion.params.id, usuario);
      if (!puedeEditar(usuario, video.autor_id)) throw prohibido();
      const { body } = peticion;
      await validarUbicacion(body.materia_id, body.tema_id);
      await bd.ejecutar(sql`
        UPDATE videos SET titulo = ${body.titulo}, descripcion = ${body.descripcion}, materia_id = ${body.materia_id}, tema_id = ${body.tema_id},
          introductorio = coalesce(${body.introductorio}, introductorio)
        WHERE id = ${video.id}`);
      // La materia, el tema y el título forman parte de lo indexado.
      if (body.materia_id !== video.materia_id || (body.tema_id ?? null) !== video.tema_id || body.titulo !== video.titulo) {
        await bd.ejecutar(sql`UPDATE fragmentos SET materia_id = ${body.materia_id} WHERE video_id = ${video.id}`);
        await servicios.cola.encolar('indexar-video', { videoId: video.id });
      }
      return respuesta.status(204).send();
    },
  );

  app.delete('/videos/:id', { schema: { tags, summary: 'Borrar un video y sus archivos', params: id } }, async (peticion, respuesta) => {
    const usuario = quien(peticion);
    const video = await videoVisible(peticion.params.id, usuario);
    if (!puedeEditar(usuario, video.autor_id)) throw prohibido();
    const calidades = await bd.filas<{ clave: string }>(sql`SELECT clave FROM video_calidades WHERE video_id = ${video.id}`);
    await bd.ejecutar(sql`DELETE FROM videos WHERE id = ${video.id}`);
    await servicios.almacen.borrar([video.clave_original, ...calidades.map((c) => c.clave), ...(video.clave_miniatura ? [video.clave_miniatura] : [])]);
    return respuesta.status(204).send();
  });

  app.post(
    '/videos/:id/reproceso',
    { schema: { tags, summary: 'Reintentar la conversión o la transcripción que falló', params: id } },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const video = await videoVisible(peticion.params.id, usuario);
      if (!puedeEditar(usuario, video.autor_id)) throw prohibido();
      if (video.estado === 'error') {
        await bd.ejecutar(sql`UPDATE videos SET estado = 'en_proceso', progreso = 0, error = NULL WHERE id = ${video.id}`);
        await servicios.cola.encolar('convertir-video', { videoId: video.id });
      } else if (await bd.ejecutar(sql`UPDATE videos SET transcripcion = 'pendiente' WHERE id = ${video.id} AND transcripcion IN ('error', 'sin_voz')`)) {
        await servicios.cola.encolar('transcribir-video', { videoId: video.id });
      } else throw conflicto('Este video no tiene nada pendiente por repetir.');
      return respuesta.status(202).send();
    },
  );

  app.get(
    '/videos/:id/medios/:calidad',
    { schema: { tags, summary: 'Archivo de video o audio. Admite Range', params: id.extend({ calidad: z.enum(['audio', '360p', '720p']) }) } },
    async (peticion, respuesta) => {
      const video = await videoVisible(peticion.params.id, quien(peticion));
      const medio = await bd.fila<{ clave: string }>(sql`
        SELECT clave FROM video_calidades WHERE video_id = ${video.id} AND calidad = ${peticion.params.calidad}`);
      return servirMedio(peticion, respuesta, exigir(medio).clave);
    },
  );

  app.get('/videos/:id/miniatura', { schema: { tags, summary: 'Imagen de portada', params: id } }, async (peticion, respuesta) => {
    const video = await videoVisible(peticion.params.id, quien(peticion));
    return servirMedio(peticion, respuesta, exigir(video.clave_miniatura));
  });

  const leerTranscripcion = async (videoId: string) =>
    exigir(
      await bd.fila<{ segmentos: Segmento[]; modelo: string; corregida_en: Date | null }>(sql`
        SELECT segmentos, modelo, corregida_en FROM transcripciones WHERE video_id = ${videoId}`),
      'Este video todavía no tiene transcripción.',
    );

  app.get('/videos/:id/transcripcion', { schema: { tags, summary: 'Transcripción con el segundo de cada frase', params: id } }, async (peticion) =>
    leerTranscripcion((await videoVisible(peticion.params.id, quien(peticion))).id),
  );

  app.get('/videos/:id/subtitulos.vtt', { schema: { tags, summary: 'Subtítulos en WebVTT', params: id } }, async (peticion, respuesta) => {
    const { segmentos } = await leerTranscripcion((await videoVisible(peticion.params.id, quien(peticion))).id);
    return respuesta.type('text/vtt; charset=utf-8').header('cache-control', 'private, no-cache').send(aVtt(segmentos));
  });

  app.put(
    '/videos/:id/transcripcion',
    {
      bodyLimit: 5 * 1024 * 1024,
      schema: {
        tags,
        summary: 'Corregir el texto de la transcripción. Vuelve a indexar el video',
        params: id,
        body: z.object({ textos: z.array(z.string().max(2000)).max(10_000) }),
      },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const video = await videoVisible(peticion.params.id, usuario);
      if (!puedeEditar(usuario, video.autor_id) && !esTutorDe(usuario, video.materia_id)) throw prohibido();
      const { segmentos } = await leerTranscripcion(video.id);
      const { textos } = peticion.body;
      if (textos.length !== segmentos.length) throw conflicto('La transcripción cambió mientras la editabas. Recarga la página.');
      const corregidos = segmentos.map((s, i) => ({ ...s, texto: textos[i]!.trim() })).filter((s) => s.texto);
      if (corregidos.length === 0) throw invalido('La transcripción no puede quedar vacía.');
      await bd.ejecutar(sql`
        UPDATE transcripciones SET segmentos = ${json(corregidos)}::jsonb, corregida_por = ${usuario.id}, corregida_en = now() WHERE video_id = ${video.id}`);
      await servicios.cola.encolar('indexar-video', { videoId: video.id });
      return respuesta.status(204).send();
    },
  );
};
