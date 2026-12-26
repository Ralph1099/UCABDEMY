import { bd, sql } from '../../comun/bd.js';
import { servicios } from '../../comun/servicios.js';
import { completarSubida, descartarSubida } from '../../comun/subidas.js';
import { avisarSala } from './sala.js';

/**
 * Cierra una grabación con las partes que hayan llegado. Si el navegador del tutor se cerró de golpe,
 * se conserva todo lo grabado hasta ese momento.
 */
export async function cerrarGrabacion(grabacionId: string): Promise<'en_proceso' | 'vacia' | 'cerrada'> {
  const g = await bd.fila<{ tutoria_id: string; subida_id: string; usuario_id: string; clave: string; id_multiparte: string; partes: unknown[] }>(sql`
    SELECT g.tutoria_id, g.subida_id, s.usuario_id, s.clave, s.id_multiparte, s.partes
    FROM grabaciones g JOIN subidas s ON s.id = g.subida_id WHERE g.id = ${grabacionId} AND g.estado = 'grabando'`);
  if (!g) return 'cerrada';
  await avisarSala(g.tutoria_id, { tipo: 'grabacion', activa: false });
  if (g.partes.length === 0) {
    await bd.ejecutar(sql`DELETE FROM grabaciones WHERE id = ${grabacionId}`);
    await descartarSubida({ id: g.subida_id, clave: g.clave, id_multiparte: g.id_multiparte });
    return 'vacia';
  }
  await completarSubida(g.subida_id, g.usuario_id, 'grabacion');
  await bd.ejecutar(sql`UPDATE grabaciones SET estado = 'en_proceso', terminada_en = now() WHERE id = ${grabacionId}`);
  await servicios.cola.encolar('preparar-grabacion', { grabacionId });
  return 'en_proceso';
}
