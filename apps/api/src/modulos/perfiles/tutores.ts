import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { config } from '../../config.js';
import { esImagen, esPdf } from '../../comun/archivos.js';
import { anotar, avisar, registrarUso } from '../../comun/avisos.js';
import { bd, errorDeBd, sql } from '../../comun/bd.js';
import { conflicto, exigir, invalido, prohibido } from '../../comun/errores.js';
import { leerParametros } from '../../comun/parametros.js';
import { crearToken, hashDe } from '../../comun/secretos.js';
import { servicios } from '../../comun/servicios.js';
import { conSesion, quien, soloAdministrador } from '../../comun/sesion.js';
import { ACIERTOS_MINIMOS, LECCIONES, PREGUNTAS } from './induccion.js';

const tags = ['Perfiles y roles'];
const id = z.object({ id: z.uuid() });
const comentario = z.string().trim().max(1000).default('');

/** Los profesores escriben desde el dominio principal, no desde el de estudiantes. */
const dominiosProfesor = config.DOMINIOS_CORREO.filter((d) => !d.startsWith('est.'));

const idAdministradores = async () =>
  (await bd.filas<{ id: string }>(sql`SELECT id FROM usuarios WHERE rol = 'administrador' AND estado = 'activo'`)).map((f) => f.id);

export const rutasTutores: FastifyPluginAsyncZod = async (app) => {
  const estudiante = { onRequest: conSesion };
  const administrador = { onRequest: soloAdministrador };

  // --- Quien quiere ser tutor -------------------------------------------------

  app.get('/ser-tutor', { ...estudiante, schema: { tags, summary: 'Requisitos cumplidos y solicitudes propias' } }, async (peticion) => {
    const { id: usuarioId } = quien(peticion);
    const [parametros, induccion, solicitudes] = await Promise.all([
      leerParametros(),
      bd.fila(sql`SELECT aciertos, completada_en FROM inducciones WHERE usuario_id = ${usuarioId}`),
      bd.filas(sql`
        SELECT s.id, s.materia_id, m.nombre AS materia, s.nota, s.profesor_nombre, s.profesor_correo, s.recomendacion, s.estado,
               s.motivo_rechazo, s.constancia_clave IS NOT NULL AS tiene_constancia, s.creada_en, s.revisada_en
        FROM solicitudes_tutor s JOIN materias m ON m.id = s.materia_id
        WHERE s.usuario_id = ${usuarioId} ORDER BY s.creada_en DESC`),
    ]);
    return { nota_minima: parametros.nota_minima_tutor, dominios_profesor: dominiosProfesor, induccion: induccion ?? null, solicitudes };
  });

  app.get('/ser-tutor/induccion', { ...estudiante, schema: { tags, summary: 'Lecciones y preguntas de la inducción' } }, async () => ({
    lecciones: LECCIONES,
    aciertos_minimos: ACIERTOS_MINIMOS,
    preguntas: PREGUNTAS.map(({ pregunta, opciones }) => ({ pregunta, opciones })),
  }));

  app.post(
    '/ser-tutor/induccion',
    {
      ...estudiante,
      schema: {
        tags,
        summary: 'Responder la inducción',
        body: z.object({ respuestas: z.array(z.number().int().min(0).max(5)).length(PREGUNTAS.length) }),
      },
    },
    async (peticion) => {
      const correccion = PREGUNTAS.map((p, i) => ({
        acierto: p.correcta === peticion.body.respuestas[i],
        correcta: p.correcta,
        explicacion: p.explicacion,
      }));
      const aciertos = correccion.filter((c) => c.acierto).length;
      const aprobada = aciertos >= ACIERTOS_MINIMOS;
      if (aprobada) {
        await bd.ejecutar(sql`
          INSERT INTO inducciones (usuario_id, aciertos) VALUES (${quien(peticion).id}, ${aciertos}) ON CONFLICT DO NOTHING`);
      }
      return { aprobada, aciertos, correccion };
    },
  );

  app.post(
    '/ser-tutor/solicitudes',
    {
      ...estudiante,
      schema: {
        tags,
        summary: 'Solicitar ser tutor de una materia. Se pide la recomendación al profesor por correo',
        body: z.object({
          materia_id: z.number().int(),
          nota: z.number().min(0).max(20),
          motivacion: comentario,
          profesor_nombre: z.string().trim().min(4).max(120),
          profesor_correo: z.email().transform((c) => c.toLowerCase()),
        }),
      },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { body } = peticion;
      const { nota_minima_tutor } = await leerParametros();
      if (body.nota < nota_minima_tutor) throw invalido(`La nota mínima para ser tutor es ${nota_minima_tutor}.`, 'nota_insuficiente');
      if (!dominiosProfesor.includes(body.profesor_correo.split('@')[1]!)) {
        throw invalido(`El correo del profesor debe ser institucional (@${dominiosProfesor.join(' o @')}).`);
      }
      if (body.profesor_correo === usuario.correo) throw invalido('No puedes recomendarte a ti mismo.');
      if (usuario.materias_tutor.includes(body.materia_id)) throw conflicto('Ya eres tutor de esa materia.');
      const materia = exigir(await bd.fila<{ nombre: string }>(sql`SELECT nombre FROM materias WHERE id = ${body.materia_id}`), 'Esa materia no existe.');

      const token = crearToken();
      const solicitud = await bd
        .fila<{ id: string }>(sql`
          INSERT INTO solicitudes_tutor (usuario_id, materia_id, nota, motivacion, profesor_nombre, profesor_correo, recomendacion_token_hash)
          VALUES (${usuario.id}, ${body.materia_id}, ${body.nota}, ${body.motivacion}, ${body.profesor_nombre}, ${body.profesor_correo}, ${hashDe(token)})
          RETURNING id`)
        .catch((error) => {
          if (errorDeBd(error)?.restriccion === 'una_solicitud_pendiente') throw conflicto('Ya tienes una solicitud pendiente para esa materia.');
          throw error;
        });

      const nombre = `${usuario.nombre} ${usuario.apellido}`;
      await servicios.cola.encolar('correo', {
        para: body.profesor_correo,
        asunto: `${nombre} pide su recomendación como tutor de ${materia.nombre}`,
        parrafos: [
          `${body.profesor_nombre}: ${nombre} quiere dar tutorías de ${materia.nombre} a otros estudiantes y lo indicó como referencia.`,
          'Puede confirmar o negar la recomendación en el siguiente enlace. No necesita crear una cuenta.',
        ],
        enlace: { texto: 'Responder la solicitud', url: `${config.URL_WEB}/recomendacion/${token}` },
      });
      await avisar(await idAdministradores(), {
        titulo: 'Nueva solicitud de tutor',
        cuerpo: `${nombre} quiere ser tutor de ${materia.nombre}.`,
        enlace: '/admin/tutores',
      });
      registrarUso(usuario.id, 'solicitud_tutor', solicitud!.id);
      return respuesta.status(201).send(solicitud);
    },
  );

  app.addContentTypeParser('application/pdf', { parseAs: 'buffer', bodyLimit: 10 * 1024 * 1024 }, (_p, cuerpo, listo) => listo(null, cuerpo));

  app.put(
    '/ser-tutor/solicitudes/:id/constancia',
    { ...estudiante, schema: { tags, summary: 'Adjuntar la constancia de notas (PDF o imagen)', params: id } },
    async (peticion, respuesta) => {
      const archivo = peticion.body as Buffer;
      const tipo = esPdf(archivo) ? 'application/pdf' : esImagen(archivo);
      if (!tipo) throw invalido('Adjunta un PDF o una imagen.');
      const ruta = `constancias/${peticion.params.id}`;
      const cambio = await bd.ejecutar(sql`
        UPDATE solicitudes_tutor SET constancia_clave = ${ruta}
        WHERE id = ${peticion.params.id} AND usuario_id = ${quien(peticion).id} AND estado = 'pendiente'`);
      if (!cambio) throw prohibido('Esa solicitud ya no se puede cambiar.');
      await servicios.almacen.guardar(ruta, archivo, tipo);
      return respuesta.status(204).send();
    },
  );

  // --- Profesor que recomienda, sin cuenta --------------------------------------

  const token = z.object({ token: z.string().min(20).max(100) });

  app.get('/recomendaciones/:token', { schema: { tags, summary: 'Datos de la recomendación pedida a un profesor', params: token } }, async ({ params }) =>
    exigir(
      await bd.fila(sql`
        SELECT u.nombre || ' ' || u.apellido AS estudiante, m.nombre AS materia, s.nota, s.motivacion, s.profesor_nombre, s.recomendacion, s.estado
        FROM solicitudes_tutor s JOIN usuarios u ON u.id = s.usuario_id JOIN materias m ON m.id = s.materia_id
        WHERE s.recomendacion_token_hash = ${hashDe(params.token)}`),
      'Este enlace no es válido.',
    ),
  );

  app.post(
    '/recomendaciones/:token',
    { schema: { tags, summary: 'Confirmar o negar la recomendación', params: token, body: z.object({ decision: z.enum(['confirmada', 'rechazada']), comentario }) } },
    async ({ params, body }, respuesta) => {
      const solicitud = await bd.fila<{ usuario_id: string }>(sql`
        UPDATE solicitudes_tutor SET recomendacion = ${body.decision}, recomendacion_comentario = ${body.comentario}, recomendacion_en = now()
        WHERE recomendacion_token_hash = ${hashDe(params.token)} AND recomendacion = 'pendiente' AND estado = 'pendiente'
        RETURNING usuario_id`);
      if (!solicitud) throw conflicto('Esta solicitud ya fue respondida.');
      await avisar(solicitud.usuario_id, {
        titulo: body.decision === 'confirmada' ? 'Tu profesor confirmó la recomendación' : 'Tu profesor no confirmó la recomendación',
        enlace: '/ser-tutor',
      });
      return respuesta.status(204).send();
    },
  );

  // --- Administración -------------------------------------------------------------

  app.get(
    '/admin/solicitudes-tutor',
    { ...administrador, schema: { tags, summary: 'Solicitudes con el estado de cada requisito', querystring: z.object({ estado: z.enum(['pendiente', 'aprobada', 'rechazada']).default('pendiente') }) } },
    async ({ query }) => ({
      nota_minima: (await leerParametros()).nota_minima_tutor,
      solicitudes: await bd.filas(sql`
        SELECT s.id, s.usuario_id, u.nombre, u.apellido, u.correo, u.semestre, u.foto_clave IS NOT NULL AS tiene_foto, c.nombre AS carrera,
               s.materia_id, m.nombre AS materia, s.nota, s.motivacion, s.constancia_clave IS NOT NULL AS tiene_constancia,
               s.profesor_nombre, s.profesor_correo, s.recomendacion, s.recomendacion_comentario, s.recomendacion_en,
               i.completada_en AS induccion_en, s.estado, s.motivo_rechazo, s.creada_en, s.revisada_en
        FROM solicitudes_tutor s
        JOIN usuarios u ON u.id = s.usuario_id
        JOIN materias m ON m.id = s.materia_id
        LEFT JOIN carreras c ON c.id = u.carrera_id
        LEFT JOIN inducciones i ON i.usuario_id = s.usuario_id
        WHERE s.estado = ${query.estado} ORDER BY s.revisada_en DESC, s.creada_en LIMIT 200`),
    }),
  );

  app.get(
    '/admin/solicitudes-tutor/:id/constancia',
    { ...administrador, schema: { tags, summary: 'Ver la constancia de notas adjunta', params: id } },
    async ({ params }, respuesta) => {
      const fila = await bd.fila<{ constancia_clave: string | null }>(sql`SELECT constancia_clave FROM solicitudes_tutor WHERE id = ${params.id}`);
      const archivo = await servicios.almacen.leer(exigir(fila?.constancia_clave, 'No adjuntó constancia.'));
      return respuesta.type(archivo.tipo).header('content-disposition', 'inline').header('cache-control', 'no-store').send(archivo.cuerpo);
    },
  );

  app.post(
    '/admin/solicitudes-tutor/:id/recomendacion',
    { ...administrador, schema: { tags, summary: 'Registrar una recomendación recibida por otro medio', params: id, body: z.object({ comentario: z.string().trim().min(5).max(1000) }) } },
    async (peticion, respuesta) => {
      const cambio = await bd.ejecutar(sql`
        UPDATE solicitudes_tutor SET recomendacion = 'confirmada', recomendacion_comentario = ${peticion.body.comentario}, recomendacion_en = now()
        WHERE id = ${peticion.params.id} AND estado = 'pendiente'`);
      if (!cambio) throw conflicto('Esa solicitud ya fue resuelta.');
      await anotar(quien(peticion).id, 'registrar_recomendacion', { solicitud: peticion.params.id, comentario: peticion.body.comentario });
      return respuesta.status(204).send();
    },
  );

  app.post(
    '/admin/solicitudes-tutor/:id/resolucion',
    {
      ...administrador,
      schema: {
        tags,
        summary: 'Aprobar o rechazar. Para aprobar deben estar los tres requisitos',
        params: id,
        body: z.object({ decision: z.enum(['aprobada', 'rechazada']), motivo: comentario }),
      },
    },
    async (peticion, respuesta) => {
      const { decision, motivo } = peticion.body;
      const administradorId = quien(peticion).id;
      if (decision === 'rechazada' && motivo.length < 5) throw invalido('Explica el motivo para que el estudiante pueda corregirlo.');

      await bd.transaccion(async (tx) => {
        const s = exigir(
          await tx.fila<{ usuario_id: string; materia_id: number; estado: string; recomendacion: string; materia: string; induccion: boolean }>(sql`
            SELECT s.usuario_id, s.materia_id, s.estado, s.recomendacion, m.nombre AS materia,
                   EXISTS (SELECT 1 FROM inducciones WHERE usuario_id = s.usuario_id) AS induccion
            FROM solicitudes_tutor s JOIN materias m ON m.id = s.materia_id WHERE s.id = ${peticion.params.id} FOR UPDATE OF s`),
        );
        if (s.estado !== 'pendiente') throw conflicto('Esa solicitud ya fue resuelta.');
        if (decision === 'aprobada') {
          if (s.recomendacion !== 'confirmada') throw conflicto('Falta la recomendación del profesor.');
          if (!s.induccion) throw conflicto('Falta que complete la inducción.');
          await tx.ejecutar(sql`
            INSERT INTO tutor_materias (usuario_id, materia_id, verificado_por) VALUES (${s.usuario_id}, ${s.materia_id}, ${administradorId})
            ON CONFLICT DO NOTHING`);
          await tx.ejecutar(sql`UPDATE usuarios SET rol = 'tutor' WHERE id = ${s.usuario_id} AND rol = 'estudiante'`);
        }
        await tx.ejecutar(sql`
          UPDATE solicitudes_tutor SET estado = ${decision}, motivo_rechazo = ${decision === 'rechazada' ? motivo : null},
                 revisada_por = ${administradorId}, revisada_en = now()
          WHERE id = ${peticion.params.id}`);
        await anotar(administradorId, `solicitud_tutor_${decision}`, { solicitud: peticion.params.id, motivo }, tx);
        await avisar(
          s.usuario_id,
          decision === 'aprobada'
            ? { titulo: `Ya eres tutor de ${s.materia}`, cuerpo: 'Publica tu primer horario para que los estudiantes se inscriban.', enlace: '/tutorias/nueva', correo: true }
            : { titulo: `Tu solicitud para ${s.materia} no fue aprobada`, cuerpo: motivo, enlace: '/ser-tutor', correo: true },
          tx,
        );
      });
      return respuesta.status(204).send();
    },
  );
};
