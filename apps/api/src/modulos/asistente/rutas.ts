import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { conSesion } from '../../comun/sesion.js';
import { rutasEvaluacion } from './evaluacion.js';
import { rutasPreguntas } from './preguntas.js';
import { rutasRevision } from './revision.js';

/** Módulo del asistente de IA. */
export const rutasAsistente: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', conSesion);
  await app.register(rutasPreguntas);
  await app.register(rutasRevision);
  await app.register(rutasEvaluacion);
};
