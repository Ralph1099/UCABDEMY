import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { esImagen } from '../../comun/archivos.js';
import { registrarUso } from '../../comun/avisos.js';
import { bd, sql } from '../../comun/bd.js';
import { conflicto, exigir, invalido, prohibido } from '../../comun/errores.js';
import { servirMedio } from '../../comun/medios.js';
import { servicios } from '../../comun/servicios.js';
import { conSesion, quien, type UsuarioSesion } from '../../comun/sesion.js';
import { iniciarSubida, TAMANO_PARTE } from '../../comun/subidas.js';
import { abierta, leerTutoria, leerTutoriaPropia, participaEn } from '../agenda/servicio.js';
import { datosDeContenido, validarUbicacion } from '../videos/videos.js';
import { cerrarGrabacion } from './grabaciones.js';
import { avisarSala } from './sala.js';

const tags = ['Tutorías en línea'];
const id = z.object({ id: z.uuid() });
const idArchivo = z.string().regex(/^[\w-]{6,80}$/);

const exigirParticipante = async (tutoriaId: string, usuario: UsuarioSesion) => {
  const tutoria = await leerTutoria(tutoriaId);
  if (!(await participaEn(tutoria, usuario))) throw prohibido('Solo pueden verlo el tutor y quienes se inscribieron.');
  return tutoria;
};

const esSvg = (b: Buffer) => /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(b.subarray(0, 500).toString('utf8'));

/** Pizarra, archivos y grabaciones de las tutorías en línea. La sala en vivo va por WebSocket en /ws/sala/:id. */
export const rutasEnLinea: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', conSesion);

  app.get('/tutorias/:id/recursos', { schema: { tags, summary: 'Grabaciones y pizarra que dejó una tutoría', params: id } }, async (peticion) => {
    const tutoria = await exigirParticipante(peticion.params.id, quien(peticion));
    const [pizarra, grabaciones] = await Promise.all([
      bd.fila(sql`SELECT jsonb_array_length(elementos) AS elementos, actualizada_en FROM pizarras WHERE tutoria_id = ${tutoria.id} AND jsonb_array_length(elementos) > 0`),
      bd.filas(sql`
        SELECT id, estado, duracion_s, tamano, error, video_id, iniciada_en FROM grabaciones WHERE tutoria_id = ${tutoria.id} AND estado <> 'grabando' ORDER BY iniciada_en`),
    ]);
    return { pizarra: pizarra ?? null, grabaciones };
  });

  app.get('/tutorias/:id/pizarra', { schema: { tags, summary: 'Contenido de la pizarra, para verla o exportarla a PDF', params: id } }, async (peticion) => {
    const usuario = quien(peticion);
    const tutoria = await exigirParticipante(peticion.params.id, usuario);
    const [pizarra, archivos] = await Promise.all([
      bd.fila<{ elementos: unknown[] }>(sql`SELECT elementos, actualizada_en FROM pizarras WHERE tutoria_id = ${tutoria.id}`),
      bd.filas<{ archivo_id: string }>(sql`SELECT archivo_id FROM pizarra_archivos WHERE tutoria_id = ${tutoria.id}`),
    ]);
    registrarUso(usuario.id, 'pizarra_abierta', tutoria.id);
    return { titulo: tutoria.titulo, elementos: pizarra?.elementos ?? [], archivos: archivos.map((a) => a.archivo_id) };
  });

  app.put(
    '/tutorias/:id/pizarra/archivos/:archivo',
    { schema: { tags, summary: 'Guardar una imagen o ecuación de la pizarra', params: id.extend({ archivo: idArchivo }) } },
    async (peticion, respuesta) => {
      const tutoria = await exigirParticipante(peticion.params.id, quien(peticion));
      if (!abierta(tutoria)) throw conflicto('La tutoría ya terminó.');
      const contenido = peticion.body as Buffer;
      const tipo = esImagen(contenido) ?? (Buffer.isBuffer(contenido) && esSvg(contenido) ? 'image/svg+xml' : null);
      if (!tipo) throw invalido('La pizarra admite imágenes PNG, JPG, WebP, GIF o SVG.');
      const { n } = (await bd.fila<{ n: number }>(sql`SELECT count(*) AS n FROM pizarra_archivos WHERE tutoria_id = ${tutoria.id}`))!;
      if (n >= 300) throw conflicto('La pizarra ya tiene demasiadas imágenes.');
      const clave = `pizarras/${tutoria.id}/${peticion.params.archivo}`;
      await servicios.almacen.guardar(clave, contenido, tipo);
      await bd.ejecutar(sql`
        INSERT INTO pizarra_archivos (tutoria_id, archivo_id, clave, tipo_mime) VALUES (${tutoria.id}, ${peticion.params.archivo}, ${clave}, ${tipo}) ON CONFLICT DO NOTHING`);
      await avisarSala(tutoria.id, { tipo: 'archivo', id: peticion.params.archivo });
      return respuesta.status(204).send();
    },
  );

  app.get(
    '/tutorias/:id/pizarra/archivos/:archivo',
    { schema: { tags, summary: 'Imagen de la pizarra', params: id.extend({ archivo: idArchivo }) } },
    async (peticion, respuesta) => {
      const tutoria = await exigirParticipante(peticion.params.id, quien(peticion));
      const archivo = await bd.fila<{ clave: string }>(sql`
        SELECT clave FROM pizarra_archivos WHERE tutoria_id = ${tutoria.id} AND archivo_id = ${peticion.params.archivo}`);
      const objeto = await servicios.almacen.leer(exigir(archivo).clave);
      return respuesta
        .type(objeto.tipo)
        .header('cache-control', 'private, max-age=86400, immutable')
        // Un SVG puede traer código. Abierto en su propia pestaña, el navegador no lo ejecuta.
        .header('content-security-policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:")
        .send(objeto.cuerpo);
    },
  );

  // --- Grabaciones ----------------------------------------------------------------

  app.post(
    '/tutorias/:id/grabaciones',
    { schema: { tags, summary: 'Empezar a grabar. Las partes se envían con PUT /subidas/{id}/partes/{numero}', params: id, body: z.object({ tipo: z.string().max(100) }) } },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const tutoria = await leerTutoriaPropia(peticion.params.id, usuario);
      if (tutoria.modalidad !== 'en_linea' || !abierta(tutoria)) throw conflicto('Esta tutoría no se puede grabar.');
      // Una grabación anterior que quedó abierta (se cerró el navegador) se guarda antes de empezar otra.
      const abiertas = await bd.filas<{ id: string }>(sql`SELECT id FROM grabaciones WHERE tutoria_id = ${tutoria.id} AND estado = 'grabando'`);
      for (const g of abiertas) await cerrarGrabacion(g.id);

      const subida = await iniciarSubida({ usuarioId: usuario.id, proposito: 'grabacion', nombre: `${tutoria.titulo}.webm`, tipo: peticion.body.tipo, tamano: null });
      const grabacion = await bd.fila<{ id: string }>(sql`INSERT INTO grabaciones (tutoria_id, subida_id) VALUES (${tutoria.id}, ${subida}) RETURNING id`);
      await avisarSala(tutoria.id, { tipo: 'grabacion', activa: true });
      registrarUso(usuario.id, 'grabacion_iniciada', tutoria.id);
      return respuesta.status(201).send({ id: grabacion!.id, subida_id: subida, tamano_parte: TAMANO_PARTE });
    },
  );

  const leerGrabacion = async (grabacionId: string) =>
    exigir(
      await bd.fila<{ id: string; tutoria_id: string; estado: string; clave: string | null; video_id: string | null }>(sql`
        SELECT id, tutoria_id, estado, clave, video_id FROM grabaciones WHERE id = ${grabacionId}`),
      'Esa grabación no existe.',
    );

  app.post('/grabaciones/:id/cierre', { schema: { tags, summary: 'Terminar la grabación', params: id } }, async (peticion) => {
    const grabacion = await leerGrabacion(peticion.params.id);
    await leerTutoriaPropia(grabacion.tutoria_id, quien(peticion));
    return { estado: await cerrarGrabacion(grabacion.id) };
  });

  app.get('/grabaciones/:id/medio', { schema: { tags, summary: 'Ver la grabación. Admite Range', params: id } }, async (peticion, respuesta) => {
    const usuario = quien(peticion);
    const grabacion = await leerGrabacion(peticion.params.id);
    await exigirParticipante(grabacion.tutoria_id, usuario);
    if (!peticion.headers.range || peticion.headers.range === 'bytes=0-') registrarUso(usuario.id, 'grabacion_vista', grabacion.id);
    return servirMedio(peticion, respuesta, exigir(grabacion.clave, 'La grabación todavía se está preparando.'));
  });

  app.delete('/grabaciones/:id', { schema: { tags, summary: 'Borrar una grabación', params: id } }, async (peticion, respuesta) => {
    const grabacion = await leerGrabacion(peticion.params.id);
    await leerTutoriaPropia(grabacion.tutoria_id, quien(peticion));
    await bd.ejecutar(sql`DELETE FROM grabaciones WHERE id = ${grabacion.id}`);
    if (grabacion.clave) await servicios.almacen.borrar([grabacion.clave]);
    return respuesta.status(204).send();
  });

  app.post(
    '/grabaciones/:id/publicacion',
    {
      schema: {
        tags,
        summary: 'Publicar la grabación como video de la biblioteca',
        params: id,
        // La grabación tiene la voz de los estudiantes: el tutor confirma que están de acuerdo.
        body: datosDeContenido.extend({ con_autorizacion: z.literal(true, 'Confirma que los participantes están de acuerdo.') }),
      },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { body } = peticion;
      const grabacion = await leerGrabacion(peticion.params.id);
      const tutoria = await leerTutoriaPropia(grabacion.tutoria_id, usuario);
      if (grabacion.video_id) throw conflicto('Esta grabación ya está publicada.');
      const origen = exigir(grabacion.clave, 'La grabación todavía se está preparando.');
      await validarUbicacion(body.materia_id, body.tema_id);
      const copia = `subidas/${randomUUID()}`;
      await servicios.almacen.copiar(origen, copia);
      const video = await bd.transaccion(async (tx) => {
        const nuevo = (await tx.fila<{ id: string }>(sql`
          INSERT INTO videos (autor_id, materia_id, tema_id, titulo, descripcion, clave_original)
          VALUES (${tutoria.tutor_id}, ${body.materia_id}, ${body.tema_id}, ${body.titulo}, ${body.descripcion}, ${copia}) RETURNING id`))!;
        await tx.ejecutar(sql`UPDATE grabaciones SET video_id = ${nuevo.id} WHERE id = ${grabacion.id}`);
        return nuevo;
      });
      await servicios.cola.encolar('convertir-video', { videoId: video.id });
      return respuesta.status(201).send(video);
    },
  );
};
