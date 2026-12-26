import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { registrarUso } from '../../comun/avisos.js';
import { bd, sql } from '../../comun/bd.js';
import { invalido } from '../../comun/errores.js';
import { conSesion, quien } from '../../comun/sesion.js';
import { fichaDeTutoria, tablasDeTutoria } from '../agenda/servicio.js';
import { proximosPeriodos } from './periodos.js';
import { introducciones, recomendar } from './recomendaciones.js';

const tags = ['Planificación'];
const periodo = z.object({ periodo: z.string().regex(/^\d{4}-[12]$/) });

const leerPlan = async (usuarioId: string, id: string) =>
  (await bd.fila<{ materias: number[]; temas: number[]; actualizado_en: Date | null }>(sql`
    SELECT ARRAY(SELECT materia_id FROM plan_materias WHERE plan_id = p.id) AS materias, ARRAY(SELECT tema_id FROM plan_temas WHERE plan_id = p.id) AS temas, p.actualizado_en
    FROM planes p WHERE p.usuario_id = ${usuarioId} AND p.periodo = ${id}`)) ?? { materias: [], temas: [], actualizado_en: null };

/** Planificación del próximo semestre y contenido recomendado. */
export const rutasPlanificacion: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', conSesion);

  app.get('/planificacion', { schema: { tags, summary: 'Períodos que se pueden planificar y cuántas materias tiene cada uno' } }, async (peticion) => {
    const elegidas = await bd.filas<{ periodo: string; materias: number }>(sql`
      SELECT p.periodo, count(*) AS materias FROM planes p JOIN plan_materias m ON m.plan_id = p.id WHERE p.usuario_id = ${quien(peticion).id} GROUP BY p.periodo`);
    return { periodos: proximosPeriodos().map((p) => ({ ...p, materias: elegidas.find((e) => e.periodo === p.id)?.materias ?? 0 })) };
  });

  app.get('/planificacion/:periodo', { schema: { tags, summary: 'Materias y temas elegidos para un período', params: periodo } }, async (peticion) =>
    leerPlan(quien(peticion).id, peticion.params.periodo),
  );

  app.put(
    '/planificacion/:periodo',
    {
      schema: {
        tags,
        summary: 'Guardar las materias y los temas del período',
        params: periodo,
        body: z.object({ materias: z.array(z.number().int()).max(12), temas: z.array(z.number().int()).max(80).default([]) }),
      },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { materias, temas } = peticion.body;
      const { n } = (await bd.fila<{ n: number }>(sql`SELECT count(*) AS n FROM materias WHERE id = ANY(${materias}::int[]) AND activa`))!;
      if (n !== new Set(materias).size) throw invalido('Alguna de las materias no existe.');
      await bd.transaccion(async (tx) => {
        const plan = (await tx.fila<{ id: string }>(sql`
          INSERT INTO planes (usuario_id, periodo) VALUES (${usuario.id}, ${peticion.params.periodo})
          ON CONFLICT (usuario_id, periodo) DO UPDATE SET actualizado_en = now() RETURNING id`))!;
        await tx.ejecutar(sql`DELETE FROM plan_materias WHERE plan_id = ${plan.id}`);
        await tx.ejecutar(sql`DELETE FROM plan_temas WHERE plan_id = ${plan.id}`);
        await tx.ejecutar(sql`INSERT INTO plan_materias (plan_id, materia_id) SELECT ${plan.id}, m FROM unnest(${materias}::int[]) m ON CONFLICT DO NOTHING`);
        // Un tema solo cuenta si su materia está en el plan.
        await tx.ejecutar(sql`
          INSERT INTO plan_temas (plan_id, tema_id) SELECT ${plan.id}, id FROM temas WHERE id = ANY(${temas}::int[]) AND materia_id = ANY(${materias}::int[])`);
      });
      registrarUso(usuario.id, 'plan_guardado', peticion.params.periodo, { materias: materias.length, temas: temas.length });
      return respuesta.status(204).send();
    },
  );

  app.get(
    '/planificacion/:periodo/recomendaciones',
    { schema: { tags, summary: 'Videos introductorios de las materias que vienen, contenido para repasar ordenado por reglas y tutorías próximas', params: periodo } },
    async (peticion) => {
      const usuario = quien(peticion);
      const plan = await leerPlan(usuario.id, peticion.params.periodo);
      if (plan.materias.length === 0) return { antes: { semestre: null, materias: [] }, contenido: [], tutorias: [] };
      const [antes, contenido, tutorias] = await Promise.all([
        introducciones(usuario, plan.materias),
        recomendar({ usuarioId: usuario.id, carreraId: usuario.carrera_id, materias: plan.materias, temas: plan.temas }),
        bd.filas(sql`
          SELECT ${fichaDeTutoria} FROM ${tablasDeTutoria(usuario.id)}
          WHERE t.materia_id = ANY(${plan.materias}::int[]) AND t.estado = 'programada' AND t.inicio > now() AND t.tutor_id <> ${usuario.id}
          ORDER BY (t.tema_id = ANY(${plan.temas}::int[])) DESC NULLS LAST, t.inicio LIMIT 6`),
      ]);
      return { antes, contenido, tutorias };
    },
  );
};
