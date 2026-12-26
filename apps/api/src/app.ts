import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { LogController } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import { config, enPrueba } from './config.js';
import { errorDeBd } from './comun/bd.js';
import { ErrorApi, prohibido } from './comun/errores.js';
import { buscarSesion, COOKIE, origenPermitido } from './comun/sesion.js';
import { rutasAdministracion } from './modulos/administracion/rutas.js';
import { rutasAgenda } from './modulos/agenda/rutas.js';
import { rutasAsistente } from './modulos/asistente/rutas.js';
import { rutasCatalogo } from './modulos/catalogo/rutas.js';
import { rutasPerfiles } from './modulos/perfiles/rutas.js';
import { rutasPlanificacion } from './modulos/planificacion/rutas.js';
import { rutasEnLinea } from './modulos/tutorias-en-linea/rutas.js';
import { rutasPresenciales } from './modulos/tutorias-presenciales/rutas.js';
import { rutasVideos } from './modulos/videos/rutas.js';

// Mensajes de validación pensados para mostrarse junto al campo del formulario.
z.config({
  customError: (error) => {
    switch (error.code) {
      case 'invalid_type':
        return error.input === undefined || error.input === null ? 'Este dato es obligatorio.' : 'El valor no es válido.';
      case 'too_small':
        if (error.origin === 'string') return Number(error.minimum) <= 1 ? 'Este dato es obligatorio.' : `Escribe al menos ${error.minimum} caracteres.`;
        if (error.origin === 'array') return `Elige al menos ${error.minimum}.`;
        return `Debe ser ${error.minimum} o más.`;
      case 'too_big':
        if (error.origin === 'string') return `Escribe como máximo ${error.maximum} caracteres.`;
        if (error.origin === 'array') return `Elige como máximo ${error.maximum}.`;
        return `Debe ser ${error.maximum} o menos.`;
      case 'invalid_format':
        return error.format === 'email' ? 'Escribe un correo válido.' : 'El formato no es válido.';
      case 'invalid_value':
        return 'Elige una de las opciones.';
      default:
        return undefined;
    }
  },
});

const MODULOS = [
  ['Perfiles y roles', 'Cuentas, sesiones, perfiles y verificación de tutores'],
  ['Catálogo', 'Carreras, materias, prelaciones y temas'],
  ['Videos y cursos', 'Carga, búsqueda, valoración, cursos y documentos'],
  ['Agenda', 'Tutorías en línea y presenciales: publicación, inscripción y solicitudes'],
  ['Tutorías en línea', 'Sala, pizarra compartida y grabaciones'],
  ['Tutorías presenciales', 'Asistencia con QR o código y reportes'],
  ['Planificación', 'Materias del próximo semestre y recomendaciones'],
  ['Asistente de IA', 'Preguntas, conversaciones, revisión y evaluación de exactitud'],
  ['Administración', 'Resumen, parámetros, registros de uso y encuesta SUS'],
] as const;

export async function crearApp() {
  const app = Fastify({
    logger: enPrueba ? false : { level: 'info', transport: undefined },
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: ['loopback', 'linklocal', 'uniquelocal'],
    bodyLimit: 1024 * 1024,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet, { contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } });
  await app.register(cookie);
  await app.register(rateLimit, {
    max: enPrueba ? 100_000 : 600,
    timeWindow: '1 minute',
    keyGenerator: (peticion) => peticion.cookies?.[COOKIE] ?? peticion.ip,
  });
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'API de UCABDEMY',
        version: '1.0.0',
        description: 'Las rutas usan la cookie de sesión que entrega POST /api/sesion.',
      },
      tags: MODULOS.map(([name, description]) => ({ name, description })),
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/api/documentacion' });

  // Los trozos de archivos llegan como binario.
  app.addContentTypeParser(
    ['application/octet-stream', 'image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/gif'],
    { parseAs: 'buffer', bodyLimit: 10 * 1024 * 1024 },
    (_peticion, cuerpo, listo) => listo(null, cuerpo),
  );

  app.decorateRequest('usuario', null);
  app.addHook('onRequest', async (peticion) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(peticion.method) && !origenPermitido(peticion.headers.origin)) {
      throw prohibido('La petición viene de otro sitio.');
    }
    peticion.usuario = await buscarSesion(peticion.cookies[COOKIE]);
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, peticion, respuesta) => {
    const responder = (estado: number, codigo: string, mensaje: string, campos?: Record<string, string>) =>
      respuesta.status(estado).send({ error: { codigo, mensaje, ...(campos ? { campos } : {}) } });

    if (error instanceof ErrorApi) return responder(error.estado, error.codigo, error.message);

    if (hasZodFastifySchemaValidationErrors(error)) {
      const campos: Record<string, string> = {};
      for (const v of error.validation) {
        const campo = v.instancePath.replace(/^\//, '').replaceAll('/', '.') || 'general';
        campos[campo] ??= v.message ?? 'El valor no es válido.';
      }
      return responder(400, 'datos_invalidos', 'Revisa los datos marcados.', campos);
    }

    const deBd = errorDeBd(error);
    if (deBd?.codigo === '23505') return responder(409, 'repetido', 'Ya existe un registro igual.');
    if (deBd?.codigo === '23503') return responder(409, 'en_uso', 'No se puede completar: hay datos relacionados.');
    if (deBd?.codigo === '23514') return responder(400, 'datos_invalidos', 'Alguno de los datos no es válido.');

    const estado = error.statusCode ?? 500;
    if (estado === 429) return responder(429, 'limite_alcanzado', 'Demasiadas peticiones seguidas. Espera un minuto.');
    if (estado === 413) return responder(413, 'muy_grande', 'El archivo es demasiado grande.');
    if (estado < 500) return responder(estado, 'peticion_invalida', 'La petición no es válida.');

    if (enPrueba) console.error(error);
    peticion.log.error({ error, ruta: `${peticion.method} ${peticion.url}` }, 'Error inesperado');
    return responder(500, 'error_interno', 'Algo falló de nuestro lado. Intenta de nuevo.');
  });

  app.setNotFoundHandler((_peticion, respuesta) =>
    respuesta.status(404).send({ error: { codigo: 'no_encontrado', mensaje: 'Esa ruta no existe.' } }),
  );

  app.get('/api/salud', { schema: { hide: true } }, async () => ({ estado: 'bien', entorno: config.ENTORNO }));

  for (const rutas of [
    rutasPerfiles,
    rutasCatalogo,
    rutasVideos,
    rutasAgenda,
    rutasEnLinea,
    rutasPresenciales,
    rutasPlanificacion,
    rutasAsistente,
    rutasAdministracion,
  ]) {
    await app.register(rutas, { prefix: '/api' });
  }

  return app;
}

export type App = Awaited<ReturnType<typeof crearApp>>;
