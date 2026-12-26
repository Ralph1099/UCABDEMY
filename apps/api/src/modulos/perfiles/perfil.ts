import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bd, sql } from '../../comun/bd.js';
import { exigir, invalido } from '../../comun/errores.js';
import { esImagen } from '../../comun/archivos.js';
import { cifrarClave, compararClave, hashDe } from '../../comun/secretos.js';
import { servicios } from '../../comun/servicios.js';
import { conSesion, COOKIE, quien } from '../../comun/sesion.js';
import { clave } from './cuentas.js';

const tags = ['Perfiles y roles'];

export const rutasPerfil: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', conSesion);

  app.get(
    '/usuarios/:id',
    { schema: { tags, summary: 'Perfil público: videos, valoraciones y sesiones impartidas', params: z.object({ id: z.uuid() }) } },
    async ({ params }) => {
      const perfil = exigir(
        await bd.fila<{ id: string }>(sql`
          SELECT u.id, u.nombre, u.apellido, u.rol, u.semestre, u.biografia, u.foto_clave IS NOT NULL AS tiene_foto, u.creado_en,
                 c.nombre AS carrera
          FROM usuarios u LEFT JOIN carreras c ON c.id = u.carrera_id
          WHERE u.id = ${params.id} AND u.estado = 'activo'`),
        'Ese perfil no existe.',
      );
      const [materias, cifras] = await Promise.all([
        bd.filas(sql`
          SELECT m.id, m.nombre, t.verificado_en FROM tutor_materias t JOIN materias m ON m.id = t.materia_id
          WHERE t.usuario_id = ${params.id} ORDER BY m.nombre`),
        bd.fila(sql`
          SELECT
            (SELECT count(*) FROM videos WHERE autor_id = ${params.id} AND estado = 'publicado') AS videos,
            (SELECT coalesce(sum(vistas), 0) FROM videos WHERE autor_id = ${params.id} AND estado = 'publicado') AS vistas,
            (SELECT avg(r.puntaje) FROM valoraciones r JOIN videos v ON v.id = r.video_id WHERE v.autor_id = ${params.id}) AS valoracion_videos,
            (SELECT count(*) FROM valoraciones r JOIN videos v ON v.id = r.video_id WHERE v.autor_id = ${params.id}) AS votos_videos,
            (SELECT count(*) FROM tutorias WHERE tutor_id = ${params.id} AND estado = 'finalizada') AS sesiones,
            (SELECT count(DISTINCT i.estudiante_id) FROM inscripciones i JOIN tutorias t ON t.id = i.tutoria_id
              WHERE t.tutor_id = ${params.id} AND i.asistencia_en IS NOT NULL) AS estudiantes,
            (SELECT avg(i.puntaje) FROM inscripciones i JOIN tutorias t ON t.id = i.tutoria_id WHERE t.tutor_id = ${params.id}) AS valoracion_tutorias,
            (SELECT count(i.puntaje) FROM inscripciones i JOIN tutorias t ON t.id = i.tutoria_id WHERE t.tutor_id = ${params.id}) AS votos_tutorias`),
      ]);
      return { ...perfil, materias, cifras };
    },
  );

  app.get(
    '/usuarios/:id/foto',
    { schema: { tags, summary: 'Foto de perfil', params: z.object({ id: z.uuid() }) } },
    async ({ params }, respuesta) => {
      const fila = await bd.fila<{ foto_clave: string | null }>(sql`SELECT foto_clave FROM usuarios WHERE id = ${params.id}`);
      const foto = await servicios.almacen.leer(exigir(fila?.foto_clave, 'Sin foto.'));
      return respuesta.type(foto.tipo).header('cache-control', 'private, max-age=300').send(foto.cuerpo);
    },
  );

  app.patch(
    '/perfil',
    {
      schema: {
        tags,
        summary: 'Cambiar los datos propios',
        body: z
          .object({
            nombre: z.string().trim().min(2).max(60),
            apellido: z.string().trim().min(2).max(60),
            biografia: z.string().trim().max(600),
            semestre: z.number().int().min(1).max(12).nullable(),
          })
          .partial(),
      },
    },
    async (peticion, respuesta) => {
      const { body } = peticion;
      const { id } = quien(peticion);
      await bd.ejecutar(sql`
        UPDATE usuarios SET
          nombre = coalesce(${body.nombre}, nombre), apellido = coalesce(${body.apellido}, apellido), biografia = coalesce(${body.biografia}, biografia),
          semestre = CASE WHEN ${'semestre' in body} THEN ${body.semestre}::smallint ELSE semestre END
        WHERE id = ${id}`);
      return respuesta.status(204).send();
    },
  );

  app.put('/perfil/foto', { schema: { tags, summary: 'Subir la foto de perfil (PNG, JPG o WebP)' } }, async (peticion, respuesta) => {
    const foto = peticion.body as Buffer;
    const tipo = esImagen(foto);
    if (!tipo) throw invalido('Sube una imagen PNG, JPG o WebP.');
    if (foto.length > 2 * 1024 * 1024) throw invalido('La foto no puede pesar más de 2 MB.');
    const { id } = quien(peticion);
    const ruta = `fotos/${id}`;
    await servicios.almacen.guardar(ruta, foto, tipo);
    await bd.ejecutar(sql`UPDATE usuarios SET foto_clave = ${ruta} WHERE id = ${id}`);
    return respuesta.status(204).send();
  });

  app.delete('/perfil/foto', { schema: { tags, summary: 'Quitar la foto de perfil' } }, async (peticion, respuesta) => {
    const { id } = quien(peticion);
    await bd.ejecutar(sql`UPDATE usuarios SET foto_clave = NULL WHERE id = ${id}`);
    await servicios.almacen.borrar([`fotos/${id}`]);
    return respuesta.status(204).send();
  });

  app.put(
    '/perfil/clave',
    { schema: { tags, summary: 'Cambiar la contraseña. Cierra las demás sesiones', body: z.object({ actual: z.string().min(1), nueva: clave }) } },
    async (peticion, respuesta) => {
      const { id } = quien(peticion);
      const { clave_hash } = exigir(await bd.fila<{ clave_hash: string }>(sql`SELECT clave_hash FROM usuarios WHERE id = ${id}`));
      if (!(await compararClave(peticion.body.actual, clave_hash))) throw invalido('La contraseña actual no es correcta.');
      const hash = await cifrarClave(peticion.body.nueva);
      await bd.ejecutar(sql`UPDATE usuarios SET clave_hash = ${hash} WHERE id = ${id}`);
      await bd.ejecutar(sql`DELETE FROM sesiones WHERE usuario_id = ${id} AND token_hash <> ${hashDe(peticion.cookies[COOKIE] ?? '')}`);
      return respuesta.status(204).send();
    },
  );

  app.put(
    '/perfil/consentimiento',
    {
      schema: {
        tags,
        summary: 'Autorizar o no que se guarden las conversaciones con el asistente. Al negarlo se borran las guardadas',
        body: z.object({ guardar: z.boolean() }),
      },
    },
    async (peticion, respuesta) => {
      const { id } = quien(peticion);
      await bd.transaccion(async (tx) => {
        await tx.ejecutar(sql`UPDATE usuarios SET guarda_conversaciones = ${peticion.body.guardar}, consentimiento_en = now() WHERE id = ${id}`);
        if (!peticion.body.guardar) await tx.ejecutar(sql`DELETE FROM conversaciones WHERE usuario_id = ${id}`);
      });
      return respuesta.status(204).send();
    },
  );

  app.get('/perfil/materias-aprobadas', { schema: { tags, summary: 'Materias aprobadas que registró el usuario' } }, async (peticion) => ({
    materias: (await bd.filas<{ materia_id: number }>(sql`SELECT materia_id FROM materias_aprobadas WHERE usuario_id = ${quien(peticion).id}`)).map((m) => m.materia_id),
  }));

  app.put(
    '/perfil/materias-aprobadas',
    {
      schema: {
        tags,
        summary: 'Reemplazar la lista de materias aprobadas. Si con ella se completa el semestre, la persona pasa al siguiente; si uno anterior deja de estar completo, vuelve a él',
        body: z.object({ materias: z.array(z.number().int()).max(120) }),
      },
    },
    async (peticion) => {
      const { id, carrera_id } = quien(peticion);
      const { materias } = peticion.body;
      return bd.transaccion(async (tx) => {
        const completos = async () =>
          (await tx.filas<{ semestre: number }>(sql`
            SELECT c.semestre FROM carrera_materias c JOIN materias m ON m.id = c.materia_id LEFT JOIN materias_aprobadas a ON a.materia_id = m.id AND a.usuario_id = ${id}
            WHERE c.carrera_id = ${carrera_id} AND m.activa GROUP BY c.semestre HAVING count(*) = count(a.materia_id)`)).map((f) => f.semestre);
        const antes = await completos();
        await tx.ejecutar(sql`DELETE FROM materias_aprobadas WHERE usuario_id = ${id}`);
        await tx.ejecutar(sql`INSERT INTO materias_aprobadas (usuario_id, materia_id) SELECT ${id}, id FROM materias WHERE id = ANY(${materias}::int[])`);
        const ahora = await completos();
        // Vuelve a un semestre solo si estaba completo y ya no: quien avanzó con una pendiente, o nunca registró las anteriores, se queda donde está.
        const deshechos = antes.filter((s) => !ahora.includes(s));
        const vuelve = deshechos.length > 0 ? Math.min(...deshechos) : null;
        // Desde ahí, va al primero en que le falta algo. Al terminar la malla se queda en el último.
        return (await tx.fila<{ semestre: number | null }>(sql`
          UPDATE usuarios u SET semestre = coalesce((
            SELECT min(c.semestre) FROM carrera_materias c JOIN materias m ON m.id = c.materia_id
            WHERE c.carrera_id = ${carrera_id} AND m.activa AND c.semestre >= least(u.semestre, ${vuelve}::int)
              AND NOT EXISTS (SELECT 1 FROM materias_aprobadas WHERE usuario_id = u.id AND materia_id = m.id)), u.semestre)
          WHERE u.id = ${id} RETURNING semestre`))!;
      });
    },
  );
};
