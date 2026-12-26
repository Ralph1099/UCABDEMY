import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { rutasCuentas } from './cuentas.js';
import { rutasPerfil } from './perfil.js';
import { rutasTutores } from './tutores.js';
import { rutasUsuarios } from './usuarios.js';

/** Módulo de perfiles y roles. */
export const rutasPerfiles: FastifyPluginAsyncZod = async (app) => {
  await app.register(rutasCuentas);
  await app.register(rutasPerfil);
  await app.register(rutasTutores);
  await app.register(rutasUsuarios);
};
