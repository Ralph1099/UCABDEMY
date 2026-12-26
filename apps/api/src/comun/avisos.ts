import { config } from '../config.js';
import { bd, json, sql, type Bd } from './bd.js';
import { servicios } from './servicios.js';

export interface Aviso {
  titulo: string;
  cuerpo?: string;
  /** Ruta dentro de la aplicación, por ejemplo /tutorias/123 */
  enlace?: string;
  /** Además de mostrarse en la aplicación, se envía por correo. */
  correo?: boolean;
}

/** Crea la notificación para cada usuario y, si se pide, encola el correo. */
export async function avisar(usuarios: string | string[], aviso: Aviso, tx: Bd = bd): Promise<void> {
  const ids = [...new Set(Array.isArray(usuarios) ? usuarios : [usuarios])];
  if (ids.length === 0) return;
  await tx.ejecutar(sql`
    INSERT INTO notificaciones (usuario_id, titulo, cuerpo, enlace)
    SELECT id, ${aviso.titulo}, ${aviso.cuerpo ?? ''}, ${aviso.enlace} FROM unnest(${ids}::uuid[]) AS id`);

  if (!aviso.correo) return;
  const destinatarios = await tx.filas<{ correo: string }>(
    sql`SELECT correo FROM usuarios WHERE id = ANY(${ids}::uuid[]) AND estado = 'activo'`,
  );
  for (const { correo } of destinatarios) {
    await servicios.cola.encolar('correo', {
      para: correo,
      asunto: aviso.titulo,
      parrafos: aviso.cuerpo ? [aviso.cuerpo] : [],
      ...(aviso.enlace ? { enlace: { texto: 'Abrir en UCABDEMY', url: config.URL_WEB + aviso.enlace } } : {}),
    });
  }
}

/** Registro de uso para la fase de validación. Nunca interrumpe la operación principal. */
export function registrarUso(usuarioId: string | null, tipo: string, entidadId?: string | null, datos: object = {}): void {
  bd.ejecutar(sql`
    INSERT INTO eventos_uso (usuario_id, tipo, entidad_id, datos)
    VALUES (${usuarioId}, ${tipo}, ${entidadId}, ${json(datos)}::jsonb)`).catch((error) =>
    console.error('No se pudo registrar el uso:', error.message),
  );
}

/** Deja constancia de una acción administrativa. */
export async function anotar(administradorId: string, accion: string, detalle: object, tx: Bd = bd): Promise<void> {
  await tx.ejecutar(
    sql`INSERT INTO bitacora (administrador_id, accion, detalle) VALUES (${administradorId}, ${accion}, ${json(detalle)}::jsonb)`,
  );
}
