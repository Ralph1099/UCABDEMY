import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { config } from '../../config.js';
import { registrarUso } from '../../comun/avisos.js';
import { bd, sql } from '../../comun/bd.js';
import { conflicto, ErrorApi, invalido, prohibido } from '../../comun/errores.js';
import { cifrarClave, compararClave } from '../../comun/secretos.js';
import { abrirSesion, carreraOfrecida, cerrarSesion, COOKIE } from '../../comun/sesion.js';
import { enviarCodigo, usarCodigo } from './codigos.js';

const tags = ['Perfiles y roles'];
export const correo = z.email().max(120).transform((c) => c.toLowerCase());
export const clave = z.string().min(8).max(200);
const codigo = z.string().trim().regex(/^\d{6}$/, 'El código tiene seis números.');

/** Límite por correo y dirección: en el campus muchos equipos comparten la misma IP pública. */
const limite = (max: number) => ({
  rateLimit: {
    max,
    timeWindow: '5 minutes',
    hook: 'preHandler' as const,
    keyGenerator: (p: FastifyRequest) => `${p.ip}:${String((p.body as { correo?: string } | null)?.correo).toLowerCase()}`,
  },
});

// Se compara contra este hash cuando el correo no existe, para que la respuesta tarde lo mismo.
const claveFalsa = cifrarClave('no existe ninguna cuenta con esta clave');

interface Cuenta {
  id: string;
  clave_hash: string;
  estado: 'pendiente' | 'activo' | 'suspendido';
}
const buscarCuenta = (direccion: string) =>
  bd.fila<Cuenta>(sql`SELECT id, clave_hash, estado FROM usuarios WHERE correo = ${direccion}`);

export const rutasCuentas: FastifyPluginAsyncZod = async (app) => {
  app.post(
    '/cuentas',
    {
      config: limite(10),
      schema: {
        tags,
        summary: 'Registrarse con el correo institucional',
        body: z.object({
          nombre: z.string().trim().min(2).max(60),
          apellido: z.string().trim().min(2).max(60),
          correo,
          clave,
          semestre: z.number().int().min(1).max(12).nullish(),
        }),
      },
    },
    async ({ body }, respuesta) => {
      const dominio = body.correo.split('@')[1]!;
      if (!config.DOMINIOS_CORREO.includes(dominio)) {
        throw invalido(`Usa tu correo institucional (@${config.DOMINIOS_CORREO.join(' o @')}).`, 'correo_no_institucional');
      }
      const hash = await cifrarClave(body.clave);
      // Una cuenta sin verificar se puede volver a registrar: quizá el código nunca llegó.
      const usuario = await bd.fila<{ id: string }>(sql`
        INSERT INTO usuarios (nombre, apellido, correo, clave_hash, carrera_id, semestre)
        VALUES (${body.nombre}, ${body.apellido}, ${body.correo}, ${hash}, ${carreraOfrecida}, ${body.semestre})
        ON CONFLICT (correo) DO UPDATE SET nombre = EXCLUDED.nombre, apellido = EXCLUDED.apellido, clave_hash = EXCLUDED.clave_hash,
          carrera_id = EXCLUDED.carrera_id, semestre = EXCLUDED.semestre
        WHERE usuarios.estado = 'pendiente'
        RETURNING id`);
      if (!usuario) throw conflicto('Ya existe una cuenta con ese correo. Inicia sesión o recupera tu contraseña.', 'correo_registrado');
      await enviarCodigo(usuario.id, body.correo, 'verificar_correo');
      return respuesta.status(201).send({ correo: body.correo });
    },
  );

  app.post(
    '/cuentas/verificacion',
    { config: limite(20), schema: { tags, summary: 'Activar la cuenta con el código del correo', body: z.object({ correo, codigo }) } },
    async (peticion, respuesta) => {
      const cuenta = await buscarCuenta(peticion.body.correo);
      if (!cuenta || cuenta.estado === 'suspendido') throw invalido('El código no es correcto.', 'codigo_incorrecto');
      await usarCodigo(cuenta.id, peticion.body.codigo, 'verificar_correo');
      await bd.ejecutar(sql`UPDATE usuarios SET estado = 'activo' WHERE id = ${cuenta.id} AND estado = 'pendiente'`);
      await abrirSesion(cuenta.id, respuesta, peticion.headers['user-agent']);
      registrarUso(cuenta.id, 'registro');
      return respuesta.status(204).send();
    },
  );

  app.post(
    '/cuentas/codigo',
    {
      config: limite(6),
      schema: { tags, summary: 'Pedir un código nuevo', body: z.object({ correo, tipo: z.enum(['verificar_correo', 'restablecer_clave']) }) },
    },
    async ({ body }, respuesta) => {
      const cuenta = await buscarCuenta(body.correo);
      const corresponde = body.tipo === 'verificar_correo' ? 'pendiente' : 'activo';
      // Se responde igual exista o no la cuenta, para no revelar quién está registrado.
      if (cuenta?.estado === corresponde) {
        await enviarCodigo(cuenta.id, body.correo, body.tipo).catch((error) => {
          if (!(error instanceof ErrorApi)) throw error;
        });
      }
      return respuesta.status(204).send();
    },
  );

  app.post(
    '/cuentas/clave',
    { config: limite(10), schema: { tags, summary: 'Crear una contraseña nueva con el código', body: z.object({ correo, codigo, clave }) } },
    async (peticion, respuesta) => {
      const { body } = peticion;
      const cuenta = await buscarCuenta(body.correo);
      if (cuenta?.estado !== 'activo') throw invalido('El código no es correcto.', 'codigo_incorrecto');
      await usarCodigo(cuenta.id, body.codigo, 'restablecer_clave');
      const hash = await cifrarClave(body.clave);
      await bd.transaccion(async (tx) => {
        await tx.ejecutar(sql`UPDATE usuarios SET clave_hash = ${hash} WHERE id = ${cuenta.id}`);
        await tx.ejecutar(sql`DELETE FROM sesiones WHERE usuario_id = ${cuenta.id}`);
      });
      await abrirSesion(cuenta.id, respuesta, peticion.headers['user-agent']);
      return respuesta.status(204).send();
    },
  );

  app.post(
    '/sesion',
    { config: limite(10), schema: { tags, summary: 'Iniciar sesión', body: z.object({ correo, clave: z.string().min(1).max(200) }) } },
    async (peticion, respuesta) => {
      const { body } = peticion;
      const cuenta = await buscarCuenta(body.correo);
      const coincide = await compararClave(body.clave, cuenta?.clave_hash ?? (await claveFalsa));
      if (!cuenta || !coincide) throw new ErrorApi(401, 'credenciales', 'El correo o la contraseña no son correctos.');
      if (cuenta.estado === 'suspendido') throw prohibido('Tu cuenta está suspendida. Escribe a la coordinación del programa.');
      if (cuenta.estado === 'pendiente') {
        await enviarCodigo(cuenta.id, body.correo, 'verificar_correo').catch(() => {});
        throw new ErrorApi(403, 'correo_sin_verificar', 'Falta confirmar tu correo. Te enviamos un código.');
      }
      await abrirSesion(cuenta.id, respuesta, peticion.headers['user-agent']);
      registrarUso(cuenta.id, 'inicio_sesion');
      return respuesta.status(204).send();
    },
  );

  app.get('/sesion', { schema: { tags, summary: 'Usuario con sesión abierta, o null' } }, async ({ usuario }) => ({ usuario }));

  app.delete('/sesion', { schema: { tags, summary: 'Cerrar sesión' } }, async (peticion, respuesta) => {
    await cerrarSesion(peticion.cookies[COOKIE], respuesta);
    return respuesta.status(204).send();
  });
};
