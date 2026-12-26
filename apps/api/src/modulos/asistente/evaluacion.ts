import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { config } from '../../config.js';
import { anotar, avisar } from '../../comun/avisos.js';
import { bd, json, sql } from '../../comun/bd.js';
import { conflicto, exigir, prohibido } from '../../comun/errores.js';
import { servicios } from '../../comun/servicios.js';
import { esTutorDe, quien, soloAdministrador, soloTutor } from '../../comun/sesion.js';
import { crearProveedor } from './lenguaje.js';
import { responder } from './responder.js';

const tags = ['Asistente de IA'];
const id = z.object({ id: z.coerce.number().int() });
const datos = z.object({
  materia_id: z.number().int(),
  pregunta: z.string().trim().min(5).max(1500),
  respuesta_esperada: z.string().trim().min(2).max(4000),
});

/** Conjunto de preguntas calificadas por tutores para medir la exactitud (meta de la tesis: 80 %). */
export const rutasEvaluacion: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', soloTutor);

  app.get('/evaluacion/preguntas', { schema: { tags, summary: 'Preguntas del conjunto de evaluación' } }, async (peticion) => {
    const usuario = quien(peticion);
    return {
      preguntas: await bd.filas(sql`
        SELECT p.id, p.materia_id, m.nombre AS materia, p.pregunta, p.respuesta_esperada, p.revisada_en, u.nombre || ' ' || u.apellido AS revisada_por
        FROM preguntas_evaluacion p JOIN materias m ON m.id = p.materia_id LEFT JOIN usuarios u ON u.id = p.revisada_por
        WHERE p.activa AND (${usuario.rol === 'administrador'} OR p.materia_id = ANY(${usuario.materias_tutor}::int[])) ORDER BY m.nombre, p.id`),
    };
  });

  const exigirTutor = (usuario: ReturnType<typeof quien>, materiaId: number) => {
    if (!esTutorDe(usuario, materiaId)) throw prohibido('Solo un tutor verificado de esa materia puede hacer esto.');
  };
  /** Solo cuenta como revisada si la escribe o la aprueba un tutor de la materia. */
  const comoRevisor = (usuario: ReturnType<typeof quien>, materiaId: number) => (usuario.materias_tutor.includes(materiaId) ? usuario.id : null);

  app.post('/evaluacion/preguntas', { schema: { tags, summary: 'Agregar una pregunta con su respuesta esperada', body: datos } }, async (peticion, respuesta) => {
    const usuario = quien(peticion);
    const { body } = peticion;
    exigirTutor(usuario, body.materia_id);
    const revisor = comoRevisor(usuario, body.materia_id);
    const pregunta = await bd.fila(sql`
      INSERT INTO preguntas_evaluacion (materia_id, pregunta, respuesta_esperada, revisada_por, revisada_en)
      VALUES (${body.materia_id}, ${body.pregunta}, ${body.respuesta_esperada}, ${revisor}, ${revisor ? new Date() : null}) RETURNING id`);
    return respuesta.status(201).send(pregunta);
  });

  app.put('/evaluacion/preguntas/:id', { schema: { tags, summary: 'Corregir y aprobar una pregunta', params: id, body: datos } }, async (peticion, respuesta) => {
    const usuario = quien(peticion);
    const { body } = peticion;
    const actual = exigir(await bd.fila<{ materia_id: number }>(sql`SELECT materia_id FROM preguntas_evaluacion WHERE id = ${peticion.params.id} AND activa`));
    exigirTutor(usuario, actual.materia_id);
    exigirTutor(usuario, body.materia_id);
    const revisor = comoRevisor(usuario, body.materia_id);
    await bd.ejecutar(sql`
      UPDATE preguntas_evaluacion SET materia_id = ${body.materia_id}, pregunta = ${body.pregunta}, respuesta_esperada = ${body.respuesta_esperada},
             revisada_por = ${revisor}, revisada_en = ${revisor ? new Date() : null} WHERE id = ${peticion.params.id}`);
    return respuesta.status(204).send();
  });

  app.delete('/evaluacion/preguntas/:id', { schema: { tags, summary: 'Quitar una pregunta. Sus resultados anteriores se conservan', params: id } }, async (peticion, respuesta) => {
    const actual = exigir(await bd.fila<{ materia_id: number }>(sql`SELECT materia_id FROM preguntas_evaluacion WHERE id = ${peticion.params.id} AND activa`));
    exigirTutor(quien(peticion), actual.materia_id);
    await bd.ejecutar(sql`UPDATE preguntas_evaluacion SET activa = false WHERE id = ${peticion.params.id}`);
    return respuesta.status(204).send();
  });

  // --- Rondas: el asistente responde todo el conjunto y los tutores califican ----------

  const resumenDeRondas = sql`
    SELECT c.id, c.proveedor, c.modelo, c.total, c.iniciada_en, c.terminada_en, c.error, count(r.id) AS respondidas,
           count(r.calificacion) AS calificadas, count(*) FILTER (WHERE r.calificacion = 'correcta') AS correctas,
           count(*) FILTER (WHERE r.calificacion = 'incompleta') AS incompletas, count(*) FILTER (WHERE r.calificacion = 'incorrecta') AS incorrectas,
           avg(r.milisegundos) AS milisegundos, sum(r.costo_usd) AS costo_usd
    FROM rondas_evaluacion c LEFT JOIN resultados_evaluacion r ON r.ronda_id = c.id`;

  app.get('/evaluacion/rondas', { schema: { tags, summary: 'Rondas de evaluación con su exactitud, tiempo promedio y costo' } }, async () => ({
    proveedor_actual: servicios.lenguaje?.nombre ?? null,
    proveedores: [
      { nombre: 'anthropic', modelo: config.ANTHROPIC_MODELO },
      { nombre: 'abierto', modelo: config.ABIERTO_MODELO },
    ],
    rondas: await bd.filas(sql`${resumenDeRondas} GROUP BY c.id ORDER BY c.id DESC LIMIT 50`),
  }));

  app.post(
    '/evaluacion/rondas',
    { onRequest: soloAdministrador, schema: { tags, summary: 'Hacer responder todo el conjunto a un modelo', body: z.object({ proveedor: z.enum(['anthropic', 'abierto']) }) } },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { id, modelo } = await empezarRonda(peticion.body.proveedor, usuario.id);
      await anotar(usuario.id, 'evaluar_asistente', { ronda: id, modelo });
      return respuesta.status(202).send({ id });
    },
  );

  app.get('/evaluacion/rondas/:id', { schema: { tags, summary: 'Respuestas de una ronda, para calificarlas', params: id } }, async (peticion) => {
    const usuario = quien(peticion);
    const ronda = exigir(await bd.fila(sql`${resumenDeRondas} WHERE c.id = ${peticion.params.id} GROUP BY c.id`));
    const resultados = await bd.filas(sql`
      SELECT r.id, p.materia_id, m.nombre AS materia, p.pregunta, p.respuesta_esperada, p.revisada_en IS NOT NULL AS pregunta_revisada, r.respuesta, r.tipo, r.fuentes,
             r.milisegundos, r.costo_usd, r.calificacion, u.nombre || ' ' || u.apellido AS calificada_por
      FROM resultados_evaluacion r JOIN preguntas_evaluacion p ON p.id = r.pregunta_id JOIN materias m ON m.id = p.materia_id LEFT JOIN usuarios u ON u.id = r.calificada_por
      WHERE r.ronda_id = ${peticion.params.id} AND (${usuario.rol === 'administrador'} OR p.materia_id = ANY(${usuario.materias_tutor}::int[])) ORDER BY m.nombre, p.id`);
    return { ...ronda, resultados };
  });

  app.put(
    '/evaluacion/resultados/:id',
    { schema: { tags, summary: 'Calificar una respuesta', params: id, body: z.object({ calificacion: z.enum(['correcta', 'incompleta', 'incorrecta']).nullable() }) } },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { calificacion } = peticion.body;
      const { materia_id } = exigir(
        await bd.fila<{ materia_id: number }>(sql`
          SELECT p.materia_id FROM resultados_evaluacion r JOIN preguntas_evaluacion p ON p.id = r.pregunta_id WHERE r.id = ${peticion.params.id}`),
      );
      exigirTutor(usuario, materia_id);
      await bd.ejecutar(sql`
        UPDATE resultados_evaluacion SET calificacion = ${calificacion}, calificada_por = ${calificacion ? usuario.id : null}, calificada_en = ${calificacion ? new Date() : null}
        WHERE id = ${peticion.params.id}`);
      return respuesta.status(204).send();
    },
  );
};

/** Encarga al trabajador que un modelo responda todas las preguntas del conjunto. */
export async function empezarRonda(proveedor: 'anthropic' | 'abierto', usuarioId: string | null): Promise<{ id: number; modelo: string; total: number }> {
  const { total } = (await bd.fila<{ total: number }>(sql`SELECT count(*) AS total FROM preguntas_evaluacion WHERE activa`))!;
  if (total === 0) throw conflicto('Primero agrega preguntas al conjunto de evaluación.');
  if (await bd.fila(sql`SELECT 1 AS si FROM rondas_evaluacion WHERE terminada_en IS NULL`)) throw conflicto('Hay otra ronda en marcha. Espera a que termine.');
  const modelo = proveedor === 'anthropic' ? config.ANTHROPIC_MODELO : config.ABIERTO_MODELO;
  const { id } = (await bd.fila<{ id: number }>(sql`
    INSERT INTO rondas_evaluacion (proveedor, modelo, total, iniciada_por) VALUES (${proveedor}, ${modelo}, ${total}, ${usuarioId}) RETURNING id`))!;
  await servicios.cola.encolar('evaluar-asistente', { rondaId: id });
  return { id, modelo, total };
}

/**
 * Trabajo en segundo plano: responde cada pregunta con la explicación completa y mide tiempo y costo.
 * Si se interrumpe o el modelo deja de responder, se repite más tarde y sigue con las preguntas que faltan.
 */
export async function evaluarAsistente({ rondaId }: { rondaId: number }, crear = crearProveedor): Promise<void> {
  const ronda = await bd.fila<{ proveedor: 'anthropic' | 'abierto' }>(sql`SELECT proveedor FROM rondas_evaluacion WHERE id = ${rondaId} AND terminada_en IS NULL`);
  if (!ronda) return;
  try {
    const lenguaje = crear(ronda.proveedor);
    const preguntas = await bd.filas<{ id: number; materia_id: number; pregunta: string }>(sql`
      SELECT id, materia_id, pregunta FROM preguntas_evaluacion p
      WHERE activa AND NOT EXISTS (SELECT 1 FROM resultados_evaluacion WHERE ronda_id = ${rondaId} AND pregunta_id = p.id) ORDER BY id`);
    // La primera búsqueda carga el modelo de vectores en memoria. Se hace antes para no sumarle esos segundos a la primera respuesta.
    await servicios.vectores.pregunta('preparar');
    for (const p of preguntas) {
      const inicio = Date.now();
      const r = await responder({ pregunta: p.pregunta, materiaId: p.materia_id, modo: 'ampliar', lenguaje });
      if (r.modeloCaido) throw new Error('El modelo no está disponible. Revisa la configuración del asistente en el servidor.');
      await bd.ejecutar(sql`
        INSERT INTO resultados_evaluacion (ronda_id, pregunta_id, respuesta, tipo, fuentes, milisegundos, costo_usd)
        VALUES (${rondaId}, ${p.id}, ${r.texto}, ${r.tipo}, ${json(r.fuentes)}::jsonb, ${Date.now() - inicio}, ${r.uso?.costo_usd ?? 0}) ON CONFLICT DO NOTHING`);
    }
  } catch (error) {
    await bd.ejecutar(sql`UPDATE rondas_evaluacion SET error = ${(error as Error).message} WHERE id = ${rondaId}`);
    throw error;
  }
  await bd.ejecutar(sql`UPDATE rondas_evaluacion SET error = NULL WHERE id = ${rondaId}`);
  await cerrarRonda(rondaId);
}

/** Cierra la ronda con lo que alcanzó a responder. Conserva el último error, que explica por qué se detuvo. */
export const rondaFallida = async ({ rondaId }: { rondaId: number }) => {
  await bd.ejecutar(sql`UPDATE rondas_evaluacion SET error = coalesce(error, 'Se interrumpió varias veces.') WHERE id = ${rondaId}`);
  await cerrarRonda(rondaId);
};

async function cerrarRonda(rondaId: number) {
  const ronda = await bd.fila<{ iniciada_por: string | null; error: string | null }>(sql`
    UPDATE rondas_evaluacion SET terminada_en = now() WHERE id = ${rondaId} AND terminada_en IS NULL RETURNING iniciada_por, error`);
  if (!ronda?.iniciada_por) return;
  await avisar(ronda.iniciada_por, {
    titulo: ronda.error ? 'La evaluación del asistente se detuvo' : 'La evaluación del asistente está lista para calificar',
    cuerpo: ronda.error ?? '',
    enlace: `/revision/evaluacion/${rondaId}`,
  });
}
