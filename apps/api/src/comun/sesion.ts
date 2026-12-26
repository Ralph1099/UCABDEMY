import type { FastifyReply, FastifyRequest } from 'fastify';
import { config, enProduccion, ZONA_HORARIA } from '../config.js';
import { registrarUso } from './avisos.js';
import { bd, sql } from './bd.js';
import { prohibido, sinSesion } from './errores.js';
import { crearToken, hashDe } from './secretos.js';

export const COOKIE = 'ucabdemy_sesion';

/** La plataforma atiende una sola carrera, Ingeniería Informática: nadie tiene que elegirla. */
export const carreraOfrecida = sql`(SELECT id FROM carreras WHERE activa ORDER BY id LIMIT 1)`;
const DIAS = 30;

export type Rol = 'estudiante' | 'tutor' | 'administrador';

export interface UsuarioSesion {
  id: string;
  nombre: string;
  apellido: string;
  correo: string;
  rol: Rol;
  carrera_id: number | null;
  semestre: number | null;
  tiene_foto: boolean;
  guarda_conversaciones: boolean | null;
  /** Materias en las que está verificado como tutor. */
  materias_tutor: number[];
}

declare module 'fastify' {
  interface FastifyRequest {
    usuario: UsuarioSesion | null;
  }
}

export async function abrirSesion(usuarioId: string, respuesta: FastifyReply, agente?: string): Promise<void> {
  const token = crearToken();
  await bd.ejecutar(sql`
    INSERT INTO sesiones (token_hash, usuario_id, expira_en, agente)
    VALUES (${hashDe(token)}, ${usuarioId}, now() + make_interval(days => ${DIAS}), ${agente?.slice(0, 300)})`);
  respuesta.setCookie(COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.URL_WEB.startsWith('https://'),
    maxAge: DIAS * 24 * 3600,
  });
}

export async function cerrarSesion(token: string | undefined, respuesta: FastifyReply): Promise<void> {
  if (token) await bd.ejecutar(sql`DELETE FROM sesiones WHERE token_hash = ${hashDe(token)}`);
  respuesta.clearCookie(COOKIE, { path: '/' });
}

export async function buscarSesion(token: string | undefined): Promise<UsuarioSesion | null> {
  if (!token) return null;
  const usuario = await bd.fila<UsuarioSesion & { reciente: boolean; vino_hoy: boolean }>(sql`
    SELECT u.id, u.nombre, u.apellido, u.correo, u.rol, coalesce(u.carrera_id, ${carreraOfrecida}) AS carrera_id, u.semestre,
           u.foto_clave IS NOT NULL AS tiene_foto, u.guarda_conversaciones,
           ARRAY(SELECT materia_id FROM tutor_materias WHERE usuario_id = u.id) AS materias_tutor,
           coalesce(u.ultimo_acceso_en > now() - interval '10 minutes', false) AS reciente,
           coalesce((u.ultimo_acceso_en AT TIME ZONE ${ZONA_HORARIA})::date = (now() AT TIME ZONE ${ZONA_HORARIA})::date, false) AS vino_hoy
    FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
    WHERE s.token_hash = ${hashDe(token)} AND s.expira_en > now() AND u.estado = 'activo'`);
  if (!usuario) return null;
  const { reciente, vino_hoy, ...datos } = usuario;
  if (!reciente) {
    // Una página pide varias cosas a la vez. La condición hace que solo una de esas peticiones cuente la visita del día.
    const primera = await bd.ejecutar(sql`
      UPDATE usuarios SET ultimo_acceso_en = now()
      WHERE id = ${datos.id} AND (ultimo_acceso_en IS NULL OR ultimo_acceso_en < now() - interval '10 minutes')`);
    if (primera && !vino_hoy) registrarUso(datos.id, 'visita');
  }
  return datos;
}

/** Usuario de la petición. Responde 401 si no hay sesión. */
export function quien(peticion: FastifyRequest): UsuarioSesion {
  if (!peticion.usuario) throw sinSesion();
  return peticion.usuario;
}

export async function conSesion(peticion: FastifyRequest) {
  quien(peticion);
}

export async function soloAdministrador(peticion: FastifyRequest) {
  if (quien(peticion).rol !== 'administrador') throw prohibido('Esta sección es solo para administradores.');
}

export async function soloTutor(peticion: FastifyRequest) {
  const usuario = quien(peticion);
  if (usuario.rol === 'estudiante') throw prohibido('Esta sección es solo para tutores verificados.');
}

const esAdministrador = (u: UsuarioSesion) => u.rol === 'administrador';

/** El autor de algo o un administrador. */
export const puedeEditar = (u: UsuarioSesion, autorId: string) => u.id === autorId || esAdministrador(u);

/** Verificado como tutor en esa materia, o administrador. */
export const esTutorDe = (u: UsuarioSesion, materiaId: number | null) =>
  esAdministrador(u) || (materiaId !== null && u.materias_tutor.includes(materiaId));

const RED_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

/**
 * Comprueba que la petición venga de la propia aplicación y no de otro sitio abierto en el navegador.
 * En desarrollo se acepta cualquier equipo de la red local, para probar desde el teléfono.
 */
export function origenPermitido(origen: string | undefined): boolean {
  if (!origen) return true; // las peticiones que no salen de un navegador no llevan cookie ajena
  if (origen === config.URL_WEB || config.ORIGENES_PERMITIDOS.includes(origen)) return true;
  if (enProduccion) return false;
  try {
    return RED_LOCAL.test(new URL(origen).hostname);
  } catch {
    return false;
  }
}
