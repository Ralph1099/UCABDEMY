import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { conSesion } from '../../comun/sesion.js';
import { rutasComunidad } from './comunidad.js';
import { rutasCursos } from './cursos.js';
import { rutasMateriales } from './materiales.js';
import { rutasSubidas } from './subidas.js';
import { rutasDeVideo } from './videos.js';

/** Módulo de videos y cursos pregrabados. */
export const rutasVideos: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', conSesion);
  await app.register(rutasSubidas);
  await app.register(rutasDeVideo);
  await app.register(rutasComunidad);
  await app.register(rutasCursos);
  await app.register(rutasMateriales);
};
