import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { avisar, registrarUso } from '../../comun/avisos.js';
import { bd, errorDeBd, sql, todas, type Bd } from '../../comun/bd.js';
import { conflicto, exigir, invalido, prohibido } from '../../comun/errores.js';
import { describirFecha, sumarMinutos } from '../../comun/fechas.js';
import { leerParametros } from '../../comun/parametros.js';
import { crearToken } from '../../comun/secretos.js';
import { conSesion, esTutorDe, quien } from '../../comun/sesion.js';
import { validarUbicacion } from '../videos/videos.js';
import {
  abierta,
  ascenderEspera,
  fichaDeTutoria,
  finalizarTutoria,
  inscribir,
  leerTutoria,
  leerTutoriaPropia,
  participaEn,
  tablasDeTutoria,
} from './servicio.js';

const tags = ['Agenda'];
const id = z.object({ id: z.uuid() });
const modalidad = z.enum(['en_linea', 'presencial']);
const SEMANA = 7 * 24 * 60;

const datos = z.object({
  materia_id: z.number().int(),
  tema_id: z.number().int().nullish(),
  titulo: z.string().trim().min(3).max(160),
  descripcion: z.string().trim().max(2000).default(''),
  inicio: z.iso.datetime({ offset: true }).transform((t) => new Date(t)),
  minutos: z.number().int().min(15).max(240),
  cupo: z.number().int().min(1).max(200),
  lugar: z.string().trim().max(160).nullish(),
  materiales: z.array(z.uuid()).max(20).default([]),
});

async function validarCupo(tipo: 'en_linea' | 'presencial', cupo: number, lugar?: string | null) {
  if (tipo === 'presencial' && !lugar) throw invalido('Escribe el salón o lugar de la tutoría.');
  const { cupo_maximo_en_linea } = await leerParametros();
  if (tipo === 'en_linea' && cupo > cupo_maximo_en_linea) {
    throw invalido(`Una tutoría en línea admite hasta ${cupo_maximo_en_linea} estudiantes, para que la videollamada funcione bien.`);
  }
}

const vincularMateriales = async (tx: Bd, tutoriaId: string, materiales: string[]) => {
  await tx.ejecutar(sql`DELETE FROM tutoria_materiales WHERE tutoria_id = ${tutoriaId}`);
  await tx.ejecutar(sql`
    INSERT INTO tutoria_materiales (tutoria_id, material_id) SELECT ${tutoriaId}, id FROM materiales WHERE id = ANY(${materiales}::uuid[]) AND estado = 'publicado'`);
};

const traducirCruce = (error: unknown): never => {
  if (errorDeBd(error)?.codigo === '23P01') throw conflicto('Ya tienes otra tutoría publicada a esa hora.', 'cruce_de_horario');
  throw error;
};

/** Agenda común de tutorías en línea y presenciales. */
export const rutasAgenda: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', conSesion);

  app.get(
    '/tutorias',
    {
      schema: {
        tags,
        summary: 'Agenda de tutorías',
        querystring: z.object({
          vista: z.enum(['proximas', 'inscritas', 'imparto', 'historial']).default('proximas'),
          materia: z.coerce.number().int().optional(),
          tema: z.coerce.number().int().optional(),
          tutor: z.uuid().optional(),
          modalidad: modalidad.optional(),
          limite: z.coerce.number().int().min(1).max(100).default(60),
        }),
      },
    },
    async (peticion) => {
      const { query } = peticion;
      const usuario = quien(peticion);
      const vigentes = sql`t.estado IN ('programada', 'en_curso') AND t.fin > now() - interval '30 minutes'`;
      const condiciones = {
        proximas: [sql`t.estado IN ('programada', 'en_curso') AND t.fin > now()`],
        inscritas: [vigentes, sql`i.estado IS NOT NULL`],
        imparto: [vigentes, sql`t.tutor_id = ${usuario.id}`],
        historial: [sql`(t.tutor_id = ${usuario.id} OR i.estado = 'inscrito')`, sql`NOT (${vigentes})`],
      }[query.vista];
      if (query.materia) condiciones.push(sql`t.materia_id = ${query.materia}`);
      if (query.tema) condiciones.push(sql`t.tema_id = ${query.tema}`);
      if (query.tutor) condiciones.push(sql`t.tutor_id = ${query.tutor}`);
      if (query.modalidad) condiciones.push(sql`t.modalidad = ${query.modalidad}`);
      return {
        tutorias: await bd.filas(sql`
          SELECT ${fichaDeTutoria} FROM ${tablasDeTutoria(usuario.id)} WHERE ${todas(condiciones)}
          ORDER BY ${query.vista === 'historial' ? sql`t.inicio DESC` : sql`t.inicio`}, t.id LIMIT ${query.limite}`),
      };
    },
  );

  app.get('/tutorias/:id', { schema: { tags, summary: 'Detalle de una tutoría', params: id } }, async (peticion) => {
    const usuario = quien(peticion);
    const tutoria = await leerTutoria(peticion.params.id);
    const dirige = tutoria.tutor_id === usuario.id || usuario.rol === 'administrador';
    const [ficha, participa, materiales, inscripciones, opiniones, tutor] = await Promise.all([
      bd.fila(sql`SELECT ${fichaDeTutoria} FROM ${tablasDeTutoria(usuario.id)} WHERE t.id = ${tutoria.id}`),
      participaEn(tutoria, usuario),
      bd.filas(sql`
        SELECT d.id, d.titulo, d.paginas FROM tutoria_materiales tm JOIN materiales d ON d.id = tm.material_id
        WHERE tm.tutoria_id = ${tutoria.id} AND d.estado = 'publicado' ORDER BY d.titulo`),
      dirige
        ? bd.filas(sql`
            SELECT u.id, u.nombre, u.apellido, u.correo, u.foto_clave IS NOT NULL AS tiene_foto, i.estado, i.asistencia_en, i.metodo
            FROM inscripciones i JOIN usuarios u ON u.id = i.estudiante_id
            WHERE i.tutoria_id = ${tutoria.id} AND i.estado <> 'cancelada' ORDER BY i.estado, i.creada_en`)
        : null,
      // Sin nombres, para que los estudiantes opinen con libertad.
      dirige ? bd.filas(sql`SELECT puntaje, comentario FROM inscripciones WHERE tutoria_id = ${tutoria.id} AND puntaje IS NOT NULL ORDER BY puntaje DESC, comentario`) : null,
      bd.fila(sql`
        SELECT avg(i.puntaje) AS valoracion, count(i.puntaje) AS votos, count(DISTINCT t.id) FILTER (WHERE t.estado = 'finalizada') AS sesiones
        FROM tutorias t LEFT JOIN inscripciones i ON i.tutoria_id = t.id WHERE t.tutor_id = ${tutoria.tutor_id}`),
    ]);
    return { ...ficha, materiales, inscripciones, opiniones, tutor_cifras: tutor, dirige, participa };
  });

  app.post(
    '/tutorias',
    {
      schema: {
        tags,
        summary: 'Publicar una tutoría, una vez o cada semana',
        body: datos.extend({ modalidad, semanas: z.number().int().min(1).max(18).default(1), solicitud_id: z.uuid().nullish() }),
      },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { body } = peticion;
      if (!esTutorDe(usuario, body.materia_id)) throw prohibido('Solo puedes publicar tutorías de las materias en las que estás verificado.');
      if (body.inicio.getTime() < Date.now() - 5 * 60_000) throw invalido('La fecha ya pasó.');
      await validarUbicacion(body.materia_id, body.tema_id);
      await validarCupo(body.modalidad, body.cupo, body.lugar);

      const ids = await bd
        .transaccion(async (tx) => {
          const serie = body.semanas > 1 ? randomUUID() : null;
          const nuevas: string[] = [];
          for (let semana = 0; semana < body.semanas; semana++) {
            const inicio = sumarMinutos(body.inicio, semana * SEMANA);
            const { id: nueva } = (await tx.fila<{ id: string }>(sql`
              INSERT INTO tutorias (tutor_id, materia_id, tema_id, modalidad, titulo, descripcion, inicio, fin, cupo, lugar, serie_id, secreto_asistencia)
              VALUES (${usuario.id}, ${body.materia_id}, ${body.tema_id}, ${body.modalidad}, ${body.titulo}, ${body.descripcion}, ${inicio},
                      ${sumarMinutos(inicio, body.minutos)}, ${body.cupo}, ${body.lugar}, ${serie}, ${crearToken()}) RETURNING id`))!;
            await vincularMateriales(tx, nueva, body.materiales);
            nuevas.push(nueva);
          }
          if (body.solicitud_id) {
            const solicitud = await tx.fila<{ estudiante_id: string }>(sql`
              UPDATE solicitudes_tutoria SET estado = 'atendida', atendida_en = now(), tutoria_id = ${nuevas[0]}
              WHERE id = ${body.solicitud_id} AND estado = 'abierta' AND materia_id = ${body.materia_id} RETURNING estudiante_id`);
            if (solicitud) {
              await avisar(
                solicitud.estudiante_id,
                {
                  titulo: `${usuario.nombre} ${usuario.apellido} abrió la tutoría que pediste`,
                  cuerpo: `${body.titulo}, ${describirFecha(body.inicio)}. Inscríbete para asegurar tu cupo.`,
                  enlace: `/tutorias/${nuevas[0]}`,
                  correo: true,
                },
                tx,
              );
            }
          }
          return nuevas;
        })
        .catch(traducirCruce);
      registrarUso(usuario.id, 'tutoria_publicada', ids[0], { modalidad: body.modalidad, semanas: body.semanas });
      return respuesta.status(201).send({ id: ids[0], ids });
    },
  );

  app.put('/tutorias/:id', { schema: { tags, summary: 'Cambiar una tutoría. Avisa a los inscritos si cambia la hora o el lugar', params: id, body: datos } }, async (peticion, respuesta) => {
    const usuario = quien(peticion);
    const { body } = peticion;
    await validarUbicacion(body.materia_id, body.tema_id);
    await bd
      .transaccion(async (tx) => {
        const antes = await leerTutoriaPropia(peticion.params.id, usuario, tx, true);
        if (!abierta(antes)) throw conflicto('Esta tutoría ya terminó o fue cancelada.');
        if (body.materia_id !== antes.materia_id && !esTutorDe(usuario, body.materia_id)) throw prohibido('No estás verificado en esa materia.');
        await validarCupo(antes.modalidad, body.cupo, body.lugar);
        const { n } = (await tx.fila<{ n: number }>(sql`SELECT count(*) AS n FROM inscripciones WHERE tutoria_id = ${antes.id} AND estado = 'inscrito'`))!;
        if (body.cupo < n) throw conflicto(`Ya hay ${n} inscritos. El cupo no puede ser menor.`);

        const despues = (await tx.fila<typeof antes>(sql`
          UPDATE tutorias SET materia_id = ${body.materia_id}, tema_id = ${body.tema_id}, titulo = ${body.titulo}, descripcion = ${body.descripcion},
                 inicio = ${body.inicio}, fin = ${sumarMinutos(body.inicio, body.minutos)}, cupo = ${body.cupo}, lugar = ${body.lugar},
                 recordatorio_en = CASE WHEN inicio = ${body.inicio} THEN recordatorio_en END
          WHERE id = ${antes.id} RETURNING *`))!;
        await vincularMateriales(tx, antes.id, body.materiales);
        if (antes.inicio.getTime() !== despues.inicio.getTime() || antes.lugar !== despues.lugar) {
          const inscritos = await tx.filas<{ estudiante_id: string }>(sql`
            SELECT estudiante_id FROM inscripciones WHERE tutoria_id = ${antes.id} AND estado <> 'cancelada'`);
          await avisar(
            inscritos.map((i) => i.estudiante_id),
            {
              titulo: `Cambió la tutoría "${despues.titulo}"`,
              cuerpo: `Ahora es el ${describirFecha(despues.inicio)}${despues.lugar ? `, en ${despues.lugar}` : ''}.`,
              enlace: `/tutorias/${antes.id}`,
              correo: true,
            },
            tx,
          );
        }
        await ascenderEspera(tx, despues);
      })
      .catch(traducirCruce);
    return respuesta.status(204).send();
  });

  app.post(
    '/tutorias/:id/cancelacion',
    {
      schema: {
        tags,
        summary: 'Cancelar una tutoría, o esta y las siguientes de la serie. También una ya cerrada a la que no asistió nadie',
        params: id,
        body: z.object({ motivo: z.string().trim().min(5).max(500), siguientes: z.boolean().default(false) }),
      },
    },
    async (peticion, respuesta) => {
      const { motivo, siguientes } = peticion.body;
      await bd.transaccion(async (tx) => {
        const tutoria = await leerTutoriaPropia(peticion.params.id, quien(peticion), tx, true);
        // Si se fue la luz y no entró nadie, la sesión se cierra sola. El tutor lo explica después y deja de contar como falta de los inscritos.
        const nadieFue =
          tutoria.estado === 'finalizada' && !(await tx.fila(sql`SELECT 1 AS si FROM inscripciones WHERE tutoria_id = ${tutoria.id} AND asistencia_en IS NOT NULL LIMIT 1`));
        if (!abierta(tutoria) && !nadieFue) throw conflicto('Esta tutoría ya terminó o fue cancelada.');
        const canceladas = await tx.filas<{ id: string; titulo: string; inicio: Date }>(sql`
          UPDATE tutorias SET estado = 'cancelada', motivo_cancelacion = ${motivo}
          WHERE id = ${tutoria.id}
             OR (${siguientes} AND serie_id = ${tutoria.serie_id} AND inicio > ${tutoria.inicio} AND estado IN ('programada', 'en_curso'))
          RETURNING id, titulo, inicio`);
        for (const c of canceladas) {
          const inscritos = await tx.filas<{ estudiante_id: string }>(sql`
            SELECT estudiante_id FROM inscripciones WHERE tutoria_id = ${c.id} AND estado <> 'cancelada'`);
          await avisar(
            inscritos.map((i) => i.estudiante_id),
            { titulo: `Se canceló "${c.titulo}"`, cuerpo: `Era el ${describirFecha(c.inicio)}. Motivo: ${motivo}`, enlace: `/tutorias/${c.id}`, correo: true },
            tx,
          );
        }
      });
      return respuesta.status(204).send();
    },
  );

  app.post('/tutorias/:id/finalizacion', { schema: { tags, summary: 'Dar por terminada una tutoría', params: id } }, async (peticion, respuesta) => {
    const tutoria = await leerTutoriaPropia(peticion.params.id, quien(peticion));
    if (tutoria.inicio > new Date()) throw conflicto('La tutoría todavía no ha empezado. Si no se va a dar, cancélala.');
    if (!(await finalizarTutoria(tutoria.id))) throw conflicto('Esta tutoría ya terminó.');
    return respuesta.status(204).send();
  });

  app.post('/tutorias/:id/inscripcion', { schema: { tags, summary: 'Inscribirse. Sin cupos, queda en lista de espera', params: id } }, async (peticion) => ({
    estado: await inscribir(peticion.params.id, quien(peticion)),
  }));

  app.delete('/tutorias/:id/inscripcion', { schema: { tags, summary: 'Cancelar la inscripción. El cupo pasa a quien espera', params: id } }, async (peticion, respuesta) => {
    const usuario = quien(peticion);
    await bd.transaccion(async (tx) => {
      const tutoria = await leerTutoria(peticion.params.id, tx, true);
      const cambio = await tx.ejecutar(sql`
        UPDATE inscripciones SET estado = 'cancelada' WHERE tutoria_id = ${tutoria.id} AND estudiante_id = ${usuario.id} AND estado <> 'cancelada' AND asistencia_en IS NULL`);
      if (!cambio) throw conflicto('No tienes una inscripción que se pueda cancelar.');
      await ascenderEspera(tx, tutoria);
    });
    registrarUso(usuario.id, 'inscripcion_cancelada', peticion.params.id);
    return respuesta.status(204).send();
  });

  app.put(
    '/tutorias/:id/valoracion',
    {
      schema: {
        tags,
        summary: 'Valorar una tutoría a la que se asistió',
        params: id,
        body: z.object({ puntaje: z.number().int().min(1).max(5), comentario: z.string().trim().max(1000).default('') }),
      },
    },
    async (peticion, respuesta) => {
      const { puntaje, comentario } = peticion.body;
      const cambio = await bd.ejecutar(sql`
        UPDATE inscripciones i SET puntaje = ${puntaje}, comentario = ${comentario} FROM tutorias t
        WHERE t.id = i.tutoria_id AND t.id = ${peticion.params.id} AND i.estudiante_id = ${quien(peticion).id}
          AND i.asistencia_en IS NOT NULL AND (t.estado = 'finalizada' OR t.fin < now())`);
      if (!cambio) throw conflicto('Puedes valorar una tutoría cuando termina y si asististe.');
      registrarUso(quien(peticion).id, 'tutoria_valorada', peticion.params.id, { puntaje });
      return respuesta.status(204).send();
    },
  );

  // --- Solicitudes: cuando no hay un horario publicado que sirva -------------------

  app.get(
    '/solicitudes-tutoria',
    { schema: { tags, summary: 'Solicitudes propias, o las que el tutor puede atender', querystring: z.object({ vista: z.enum(['mias', 'atender']).default('mias') }) } },
    async (peticion) => {
      const usuario = quien(peticion);
      const condicion =
        peticion.query.vista === 'mias'
          ? sql`s.estudiante_id = ${usuario.id}`
          : sql`s.estado = 'abierta' AND s.estudiante_id <> ${usuario.id} AND (${usuario.rol === 'administrador'} OR s.materia_id = ANY(${usuario.materias_tutor}::int[]))`;
      return {
        solicitudes: await bd.filas(sql`
          SELECT s.id, s.materia_id, m.nombre AS materia, s.tema_id, te.nombre AS tema, s.modalidad, s.detalle, s.disponibilidad, s.estado, s.creada_en, s.tutoria_id,
                 jsonb_build_object('id', u.id, 'nombre', u.nombre, 'apellido', u.apellido, 'tiene_foto', u.foto_clave IS NOT NULL) AS estudiante
          FROM solicitudes_tutoria s JOIN materias m ON m.id = s.materia_id JOIN usuarios u ON u.id = s.estudiante_id LEFT JOIN temas te ON te.id = s.tema_id
          WHERE ${condicion} ORDER BY s.creada_en DESC LIMIT 60`),
      };
    },
  );

  app.post(
    '/solicitudes-tutoria',
    {
      schema: {
        tags,
        summary: 'Pedir una tutoría que no está en la agenda',
        body: z.object({
          materia_id: z.number().int(),
          tema_id: z.number().int().nullish(),
          modalidad: modalidad.nullish(),
          detalle: z.string().trim().min(5).max(1000),
          disponibilidad: z.string().trim().max(300).default(''),
        }),
      },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { body } = peticion;
      await validarUbicacion(body.materia_id, body.tema_id);
      const { n } = (await bd.fila<{ n: number }>(sql`SELECT count(*) AS n FROM solicitudes_tutoria WHERE estudiante_id = ${usuario.id} AND estado = 'abierta'`))!;
      if (n >= 5) throw conflicto('Ya tienes cinco solicitudes abiertas. Cierra alguna para pedir otra.');
      const solicitud = await bd.fila<{ id: string }>(sql`
        INSERT INTO solicitudes_tutoria (estudiante_id, materia_id, tema_id, modalidad, detalle, disponibilidad)
        VALUES (${usuario.id}, ${body.materia_id}, ${body.tema_id}, ${body.modalidad}, ${body.detalle}, ${body.disponibilidad}) RETURNING id`);
      const tutores = await bd.filas<{ usuario_id: string; materia: string }>(sql`
        SELECT t.usuario_id, m.nombre AS materia FROM tutor_materias t JOIN materias m ON m.id = t.materia_id
        WHERE t.materia_id = ${body.materia_id} AND t.usuario_id <> ${usuario.id}`);
      await avisar(
        tutores.map((t) => t.usuario_id),
        { titulo: `Piden una tutoría de ${tutores[0]?.materia}`, cuerpo: body.detalle.slice(0, 160), enlace: '/tutorias?vista=solicitudes' },
      );
      registrarUso(usuario.id, 'solicitud_tutoria', solicitud!.id);
      return respuesta.status(201).send({ ...solicitud, tutores: tutores.length });
    },
  );

  app.delete('/solicitudes-tutoria/:id', { schema: { tags, summary: 'Cerrar una solicitud propia', params: id } }, async (peticion, respuesta) => {
    exigir(
      await bd.fila(sql`
        UPDATE solicitudes_tutoria SET estado = 'cerrada' WHERE id = ${peticion.params.id} AND estudiante_id = ${quien(peticion).id} AND estado = 'abierta' RETURNING id`),
      'Esa solicitud ya no está abierta.',
    );
    return respuesta.status(204).send();
  });
};
