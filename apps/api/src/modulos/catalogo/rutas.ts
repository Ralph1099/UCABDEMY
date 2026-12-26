import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { anotar } from '../../comun/avisos.js';
import { bd, sql } from '../../comun/bd.js';
import { conflicto, exigir, invalido } from '../../comun/errores.js';
import { quien, soloAdministrador } from '../../comun/sesion.js';
import { cargarPlan, escribirPlan, type FilaPlan, leerPlan } from './servicio.js';

const tags = ['Catálogo'];
const id = z.object({ id: z.coerce.number().int() });
const nombre = z.string().trim().min(2).max(120);

export const rutasCatalogo: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/catalogo',
    { schema: { tags, summary: 'Todo el catálogo: carreras, materias, planes, prelaciones y temas' } },
    async () => {
      const [carreras, materias, plan, prelaciones, temas] = await Promise.all([
        bd.filas(sql`SELECT id, nombre, plan FROM carreras WHERE activa ORDER BY nombre, plan DESC`),
        bd.filas(sql`SELECT id, codigo, nombre FROM materias WHERE activa ORDER BY nombre`),
        bd.filas(sql`SELECT carrera_id, materia_id, semestre, unidades_credito, uc_requeridas
                     FROM carrera_materias ORDER BY carrera_id, semestre`),
        bd.filas(sql`SELECT carrera_id, materia_id, requisito_id, tipo FROM prelaciones`),
        bd.filas(sql`SELECT id, materia_id, nombre FROM temas ORDER BY materia_id, orden, id`),
      ]);
      return { carreras, materias, plan, prelaciones, temas };
    },
  );

  const administrador = { onRequest: soloAdministrador };

  app.get(
    '/admin/catalogo',
    { ...administrador, schema: { tags, summary: 'Catálogo con lo que ya no se ofrece y cuánto contenido tiene cada materia' } },
    async () => {
      const [carreras, materias] = await Promise.all([
        bd.filas(sql`
          SELECT c.id, c.nombre, c.plan, c.activa, (SELECT count(*) FROM carrera_materias WHERE carrera_id = c.id) AS materias,
                 (SELECT count(*) FROM usuarios WHERE carrera_id = c.id AND estado = 'activo') AS personas
          FROM carreras c ORDER BY c.nombre, c.plan DESC`),
        bd.filas(sql`
          SELECT m.id, m.codigo, m.nombre, m.activa, (SELECT count(*) FROM temas WHERE materia_id = m.id) AS temas,
                 (SELECT count(*) FROM videos WHERE materia_id = m.id AND estado = 'publicado') AS videos,
                 (SELECT count(*) FROM tutor_materias WHERE materia_id = m.id) AS tutores
          FROM materias m ORDER BY m.nombre, m.codigo`),
      ]);
      return { carreras, materias };
    },
  );

  app.get('/admin/carreras/:id/plan', { ...administrador, schema: { tags, summary: 'Plan de estudios como texto, con una materia por línea', params: id } }, async ({ params }) => ({
    texto: escribirPlan(
      await bd.filas<FilaPlan>(sql`
        SELECT cm.semestre, m.codigo, m.nombre, cm.unidades_credito, cm.uc_requeridas,
               array_remove(array_agg(r.codigo ORDER BY r.codigo) FILTER (WHERE p.tipo = 'prelacion'), NULL) AS prelaciones,
               array_remove(array_agg(r.codigo ORDER BY r.codigo) FILTER (WHERE p.tipo = 'correquisito'), NULL) AS correquisitos
        FROM carrera_materias cm JOIN materias m ON m.id = cm.materia_id
        LEFT JOIN prelaciones p ON p.carrera_id = cm.carrera_id AND p.materia_id = cm.materia_id LEFT JOIN materias r ON r.id = p.requisito_id
        WHERE cm.carrera_id = ${params.id} GROUP BY cm.carrera_id, m.id, cm.semestre, cm.unidades_credito, cm.uc_requeridas ORDER BY cm.semestre, m.nombre`),
    ),
  }));

  app.put(
    '/admin/carreras/:id/plan',
    { ...administrador, schema: { tags, summary: 'Reemplazar el plan de estudios de una carrera, con el mismo formato', params: id, body: z.object({ texto: z.string().max(40_000) }) } },
    async (peticion) => {
      const { params, body } = peticion;
      exigir(await bd.fila(sql`SELECT id FROM carreras WHERE id = ${params.id}`), 'Esa carrera no existe.');
      const filas = leerPlan(body.texto);
      if (filas.length === 0) throw invalido('El plan está vacío.');
      await bd.transaccion((tx) => cargarPlan(tx, params.id, filas));
      await anotar(quien(peticion).id, 'cargar_plan', { carrera_id: params.id, materias: filas.length });
      return { materias: filas.length };
    },
  );

  app.patch(
    '/admin/materias/:id',
    { ...administrador, schema: { tags, summary: 'Cambiar o desactivar una materia', params: id, body: z.object({ nombre, activa: z.boolean() }).partial() } },
    async ({ params, body }) =>
      exigir(
        await bd.fila(sql`
          UPDATE materias SET nombre = coalesce(${body.nombre}, nombre), activa = coalesce(${body.activa}, activa)
          WHERE id = ${params.id} RETURNING id, codigo, nombre, activa`),
      ),
  );

  app.post(
    '/admin/materias/:id/temas',
    { ...administrador, schema: { tags, summary: 'Agregar un tema a una materia', params: id, body: z.object({ nombre }) } },
    async ({ params, body }, respuesta) => {
      const tema = await bd.fila(sql`
        INSERT INTO temas (materia_id, nombre, orden)
        SELECT ${params.id}, ${body.nombre}, coalesce(max(orden), 0) + 1 FROM temas WHERE materia_id = ${params.id}
        ON CONFLICT DO NOTHING RETURNING id, materia_id, nombre`);
      if (!tema) throw conflicto('Esa materia ya tiene un tema con ese nombre.');
      return respuesta.status(201).send(tema);
    },
  );

  app.patch(
    '/admin/temas/:id',
    { ...administrador, schema: { tags, summary: 'Renombrar un tema', params: id, body: z.object({ nombre }) } },
    async ({ params, body }) =>
      exigir(await bd.fila(sql`UPDATE temas SET nombre = ${body.nombre} WHERE id = ${params.id} RETURNING id, materia_id, nombre`)),
  );

  app.delete(
    '/admin/temas/:id',
    { ...administrador, schema: { tags, summary: 'Quitar un tema. Sus videos quedan en la materia, sin tema', params: id } },
    async ({ params }, respuesta) => {
      await bd.ejecutar(sql`DELETE FROM temas WHERE id = ${params.id}`);
      return respuesta.status(204).send();
    },
  );
};
