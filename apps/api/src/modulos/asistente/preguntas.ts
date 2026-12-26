import { PassThrough } from 'node:stream';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ZONA_HORARIA } from '../../config.js';
import { registrarUso } from '../../comun/avisos.js';
import { bd, json, sql } from '../../comun/bd.js';
import { conflicto, demasiado, exigir } from '../../comun/errores.js';
import { leerParametros } from '../../comun/parametros.js';
import { servicios } from '../../comun/servicios.js';
import { quien } from '../../comun/sesion.js';
import { AMPLIAR } from './instrucciones.js';
import { responder, type Respuesta } from './responder.js';
import { materiaCitada } from './revision.js';

const tags = ['Asistente de IA'];
const id = z.object({ id: z.uuid() });

const usadasHoy = async (usuarioId: string) =>
  (await bd.fila<{ n: number }>(sql`
    SELECT count(*) AS n FROM uso_asistente
    WHERE usuario_id = ${usuarioId} AND creado_en >= date_trunc('day', now() AT TIME ZONE ${ZONA_HORARIA}) AT TIME ZONE ${ZONA_HORARIA}`))!.n;

/** Quienes tienen una respuesta en curso. Evita que un usuario ocupe el modelo con muchas preguntas a la vez. */
const enCurso = new Set<string>();

export const rutasPreguntas: FastifyPluginAsyncZod = async (app) => {
  app.get('/asistente', { schema: { tags, summary: 'Estado del asistente y preguntas que quedan hoy' } }, async (peticion) => {
    const usuario = quien(peticion);
    const [{ preguntas_diarias }, usadas] = await Promise.all([leerParametros(), usadasHoy(usuario.id)]);
    return {
      proveedor: servicios.lenguaje?.nombre ?? null,
      modelo: servicios.lenguaje?.modelo ?? null,
      limite: preguntas_diarias,
      restantes: Math.max(0, preguntas_diarias - usadas),
      guarda_conversaciones: usuario.guarda_conversaciones,
    };
  });

  app.post(
    '/asistente/preguntas',
    {
      schema: {
        tags,
        summary: 'Preguntar. Responde por partes (text/event-stream) con los eventos texto, fin y error',
        body: z.object({
          pregunta: z.string().trim().min(3).max(1500),
          modo: z.enum(['pista', 'ampliar']).default('pista'),
          materia_id: z.number().int().nullish(),
          conversacion_id: z.uuid().nullish(),
          historial: z.array(z.object({ rol: z.enum(['estudiante', 'asistente']), contenido: z.string().max(12_000) })).max(20).default([]),
        }),
      },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { body } = peticion;
      const [{ preguntas_diarias }, usadas] = await Promise.all([leerParametros(), usadasHoy(usuario.id)]);
      if (usadas >= preguntas_diarias) throw demasiado(`Llegaste al límite de ${preguntas_diarias} preguntas por hoy. Mañana puedes seguir, o pide una tutoría.`);
      if (enCurso.has(usuario.id)) throw conflicto('Espera a que termine la respuesta anterior.', 'pregunta_en_curso');
      enCurso.add(usuario.id);

      const canal = new PassThrough();
      const cancelar = new AbortController();
      canal.on('close', () => cancelar.abort());
      const emitir = (evento: string, datos: object) => canal.writable && canal.write(`event: ${evento}\ndata: ${JSON.stringify(datos)}\n\n`);

      const trabajar = async () => {
        const inicio = Date.now();
        const lenguaje = servicios.lenguaje;
        const contar = (tipo: Respuesta['tipo'] | 'interrumpida', uso: Respuesta['uso']) =>
          bd.ejecutar(sql`
            INSERT INTO uso_asistente (usuario_id, materia_id, proveedor, modelo, tipo, tokens_entrada, tokens_salida, costo_usd, milisegundos)
            VALUES (${usuario.id}, ${body.materia_id}, ${uso ? lenguaje!.nombre : 'ninguno'}, ${uso?.modelo ?? 'ninguno'}, ${tipo},
                    ${uso?.entrada ?? 0}, ${uso?.salida ?? 0}, ${uso?.costo_usd ?? 0}, ${Date.now() - inicio})`);
        try {
          const r = await responder({
            pregunta: body.pregunta,
            historial: body.historial,
            materiaId: body.materia_id,
            modo: body.modo,
            lenguaje,
            alEscribir: (trozo) => emitir('texto', { trozo }),
            senal: cancelar.signal,
          });
          await contar(r.tipo, r.uso);
          registrarUso(usuario.id, 'pregunta_asistente', null, { tipo: r.tipo, modo: body.modo, materia: body.materia_id });
          const conversacion = usuario.guarda_conversaciones ? await guardar(usuario.id, body, r) : null;
          emitir('fin', { tipo: r.tipo, texto: r.texto, fuentes: r.fuentes, conversacion_id: conversacion, restantes: preguntas_diarias - usadas - 1 });
        } catch (error) {
          if (cancelar.signal.aborted) {
            // Detener la respuesta a la mitad también consume el modelo, así que cuenta para el límite diario.
            await contar('interrumpida', null).catch((e: unknown) => peticion.log.error(e));
          } else {
            peticion.log.error({ error }, 'Falló una respuesta del asistente');
            emitir('error', { mensaje: 'La respuesta se interrumpió. Intenta de nuevo.' });
          }
        } finally {
          enCurso.delete(usuario.id);
          canal.end();
        }
      };
      void trabajar();
      return respuesta
        .type('text/event-stream; charset=utf-8')
        .header('cache-control', 'no-cache, no-transform')
        .header('x-accel-buffering', 'no')
        .send(canal);
    },
  );

  async function guardar(usuarioId: string, body: { pregunta: string; modo: string; materia_id?: number | null | undefined; conversacion_id?: string | null | undefined }, r: Respuesta) {
    const materia = body.materia_id ?? (await materiaCitada(r.fuentes));
    return bd.transaccion(async (tx) => {
      const actual = body.conversacion_id
        ? await tx.fila<{ id: string }>(sql`
            UPDATE conversaciones SET actualizada_en = now() WHERE id = ${body.conversacion_id} AND usuario_id = ${usuarioId} RETURNING id`)
        : undefined;
      const conversacion =
        actual ??
        (await tx.fila<{ id: string }>(sql`
          INSERT INTO conversaciones (usuario_id, materia_id, titulo) VALUES (${usuarioId}, ${body.materia_id}, ${body.pregunta.slice(0, 90)}) RETURNING id`))!;
      await tx.ejecutar(sql`
        INSERT INTO mensajes_asistente (conversacion_id, rol, contenido) VALUES (${conversacion.id}, 'estudiante', ${body.modo === 'ampliar' ? AMPLIAR : body.pregunta})`);
      await tx.ejecutar(sql`
        INSERT INTO mensajes_asistente (conversacion_id, rol, contenido, fuentes, tipo, materia_id)
        VALUES (${conversacion.id}, 'asistente', ${r.texto}, ${json(r.fuentes)}::jsonb, ${r.tipo}, ${materia})`);
      return conversacion.id;
    });
  }

  // --- Conversaciones guardadas -----------------------------------------------------

  app.get('/asistente/conversaciones', { schema: { tags, summary: 'Conversaciones guardadas del usuario' } }, async (peticion) => ({
    conversaciones: await bd.filas(sql`
      SELECT c.id, c.titulo, c.materia_id, m.nombre AS materia, c.actualizada_en FROM conversaciones c LEFT JOIN materias m ON m.id = c.materia_id
      WHERE c.usuario_id = ${quien(peticion).id} ORDER BY c.actualizada_en DESC LIMIT 100`),
  }));

  app.get('/asistente/conversaciones/:id', { schema: { tags, summary: 'Mensajes de una conversación', params: id } }, async (peticion) => {
    const conversacion = exigir(
      await bd.fila(sql`SELECT id, titulo, materia_id FROM conversaciones WHERE id = ${peticion.params.id} AND usuario_id = ${quien(peticion).id}`),
      'Esa conversación no existe.',
    );
    const mensajes = await bd.filas(sql`SELECT id, rol, contenido, fuentes, tipo, creado_en FROM mensajes_asistente WHERE conversacion_id = ${peticion.params.id} ORDER BY id`);
    return { ...conversacion, mensajes };
  });

  app.delete('/asistente/conversaciones/:id', { schema: { tags, summary: 'Borrar una conversación', params: id } }, async (peticion, respuesta) => {
    await bd.ejecutar(sql`DELETE FROM conversaciones WHERE id = ${peticion.params.id} AND usuario_id = ${quien(peticion).id}`);
    return respuesta.status(204).send();
  });
};
