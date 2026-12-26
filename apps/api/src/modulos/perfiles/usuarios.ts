import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { anotar, avisar } from '../../comun/avisos.js';
import { bd, sql, todas } from '../../comun/bd.js';
import { exigir, invalido } from '../../comun/errores.js';
import { quien, soloAdministrador } from '../../comun/sesion.js';

const tags = ['Perfiles y roles'];

/** Gestión de usuarios para la administración. */
export const rutasUsuarios: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', soloAdministrador);

  app.get(
    '/admin/usuarios',
    {
      schema: {
        tags,
        summary: 'Buscar usuarios',
        querystring: z.object({
          buscar: z.string().trim().optional(),
          rol: z.enum(['estudiante', 'tutor', 'administrador']).optional(),
          estado: z.enum(['pendiente', 'activo', 'suspendido']).optional(),
          pagina: z.coerce.number().int().min(1).default(1),
        }),
      },
    },
    async ({ query }) => {
      const condiciones = [];
      if (query.rol) condiciones.push(sql`u.rol = ${query.rol}`);
      if (query.estado) condiciones.push(sql`u.estado = ${query.estado}`);
      if (query.buscar) {
        condiciones.push(sql`unaccent(u.nombre || ' ' || u.apellido || ' ' || u.correo) ILIKE unaccent(${`%${query.buscar}%`})`);
      }
      const filtro = todas(condiciones);
      const [total, usuarios] = await Promise.all([
        bd.fila<{ n: number }>(sql`SELECT count(*) AS n FROM usuarios u WHERE ${filtro}`),
        bd.filas(sql`
          SELECT u.id, u.nombre, u.apellido, u.correo, u.rol, u.estado, u.semestre, u.foto_clave IS NOT NULL AS tiene_foto, u.creado_en, u.ultimo_acceso_en,
                 c.nombre AS carrera,
                 coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'nombre', m.nombre) ORDER BY m.nombre)
                           FROM tutor_materias t JOIN materias m ON m.id = t.materia_id WHERE t.usuario_id = u.id), '[]') AS materias
          FROM usuarios u LEFT JOIN carreras c ON c.id = u.carrera_id
          WHERE ${filtro} ORDER BY u.apellido, u.nombre LIMIT 25 OFFSET ${(query.pagina - 1) * 25}`),
      ]);
      return { total: total!.n, por_pagina: 25, usuarios };
    },
  );

  app.patch(
    '/admin/usuarios/:id',
    {
      schema: {
        tags,
        summary: 'Dar o quitar el rol de administrador, suspender o reactivar',
        params: z.object({ id: z.uuid() }),
        body: z.object({ administrador: z.boolean(), estado: z.enum(['activo', 'suspendido']) }).partial(),
      },
    },
    async (peticion, respuesta) => {
      const { params, body } = peticion;
      const yo = quien(peticion);
      if (params.id === yo.id) throw invalido('No puedes cambiar tu propia cuenta desde aquí.');
      await bd.transaccion(async (tx) => {
        exigir(await tx.fila(sql`SELECT id FROM usuarios WHERE id = ${params.id} FOR UPDATE`));
        if (body.administrador === true) await tx.ejecutar(sql`UPDATE usuarios SET rol = 'administrador' WHERE id = ${params.id}`);
        if (body.administrador === false) {
          // Al dejar de administrar vuelve a tutor si tiene materias verificadas, o a estudiante.
          await tx.ejecutar(sql`
            UPDATE usuarios SET rol = CASE WHEN EXISTS (SELECT 1 FROM tutor_materias WHERE usuario_id = ${params.id})
              THEN 'tutor'::rol_usuario ELSE 'estudiante'::rol_usuario END WHERE id = ${params.id}`);
        }
        if (body.estado) await tx.ejecutar(sql`UPDATE usuarios SET estado = ${body.estado} WHERE id = ${params.id}`);
        if (body.estado === 'suspendido') await tx.ejecutar(sql`DELETE FROM sesiones WHERE usuario_id = ${params.id}`);
        await anotar(yo.id, 'cambiar_usuario', { usuario: params.id, ...body }, tx);
      });
      return respuesta.status(204).send();
    },
  );

  app.delete(
    '/admin/usuarios/:id/materias/:materia',
    { schema: { tags, summary: 'Retirar la verificación de tutor en una materia', params: z.object({ id: z.uuid(), materia: z.coerce.number().int() }) } },
    async (peticion, respuesta) => {
      const { id, materia } = peticion.params;
      await bd.transaccion(async (tx) => {
        const cambio = await tx.ejecutar(sql`DELETE FROM tutor_materias WHERE usuario_id = ${id} AND materia_id = ${materia}`);
        if (!cambio) return;
        await tx.ejecutar(sql`
          UPDATE usuarios SET rol = 'estudiante' WHERE id = ${id} AND rol = 'tutor'
            AND NOT EXISTS (SELECT 1 FROM tutor_materias WHERE usuario_id = ${id})`);
        await anotar(quien(peticion).id, 'retirar_tutor', { usuario: id, materia }, tx);
        const { nombre } = (await tx.fila<{ nombre: string }>(sql`SELECT nombre FROM materias WHERE id = ${materia}`))!;
        await avisar(id, { titulo: `Se retiró tu verificación como tutor de ${nombre}`, cuerpo: 'Si crees que es un error, escribe a la coordinación.' }, tx);
      });
      return respuesta.status(204).send();
    },
  );
};
