import path from 'node:path';
import { avisar } from '../../comun/avisos.js';
import { bd, sql } from '../../comun/bd.js';
import { analizar, enCarpetaTemporal, ErrorDeProceso, ffmpeg } from '../../comun/medios.js';
import { servicios } from '../../comun/servicios.js';

/** Convierte la grabación del navegador a MP4, para que cualquier equipo la reproduzca y se pueda adelantar. */
export async function prepararGrabacion({ grabacionId }: { grabacionId: string }): Promise<void> {
  const grabacion = await bd.fila<{ origen: string; tutoria_id: string; titulo: string; tutor_id: string }>(sql`
    SELECT s.clave AS origen, g.tutoria_id, t.titulo, t.tutor_id
    FROM grabaciones g JOIN subidas s ON s.id = g.subida_id JOIN tutorias t ON t.id = g.tutoria_id WHERE g.id = ${grabacionId} AND g.estado <> 'lista'`);
  if (!grabacion) return;
  try {
    await enCarpetaTemporal(async (carpeta) => {
      const original = path.join(carpeta, 'original');
      const salida = path.join(carpeta, 'grabacion.mp4');
      await servicios.almacen.descargar(grabacion.origen, original);
      const { tieneVideo, tieneAudio } = await analizar(original);
      if (!tieneVideo) throw new ErrorDeProceso('La grabación quedó vacía.');
      await ffmpeg([
        '-i', original, '-map', '0:v:0', ...(tieneAudio ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', '96k'] : []),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-fpsmax', '30', '-force_key_frames', 'expr:gte(t,n_forced*2)', '-movflags', '+faststart', salida,
      ]);
      const clave = `grabaciones/${grabacionId}.mp4`;
      const tamano = await servicios.almacen.guardarArchivo(clave, salida, 'video/mp4');
      const { duracion } = await analizar(salida);
      const cambio = await bd.ejecutar(sql`
        UPDATE grabaciones SET estado = 'lista', clave = ${clave}, tamano = ${tamano}, duracion_s = ${duracion}, error = NULL WHERE id = ${grabacionId}`);
      await servicios.almacen.borrar(cambio ? [grabacion.origen] : [grabacion.origen, clave]);
      if (!cambio) return;
    });
    const participantes = await bd.filas<{ id: string }>(sql`
      SELECT estudiante_id AS id FROM inscripciones WHERE tutoria_id = ${grabacion.tutoria_id} AND estado = 'inscrito'`);
    await avisar([grabacion.tutor_id, ...participantes.map((p) => p.id)], {
      titulo: `Ya puedes ver la grabación de "${grabacion.titulo}"`,
      enlace: `/tutorias/${grabacion.tutoria_id}`,
    });
  } catch (error) {
    if (!(error instanceof ErrorDeProceso)) throw error;
    await rechazarGrabacion(grabacionId, error.message);
  }
}

async function rechazarGrabacion(grabacionId: string, motivo: string) {
  await bd.ejecutar(sql`UPDATE grabaciones SET estado = 'error', error = ${motivo} WHERE id = ${grabacionId} AND estado = 'en_proceso'`);
}
export const grabacionFallida = ({ grabacionId }: { grabacionId: string }) => rechazarGrabacion(grabacionId, 'No se pudo preparar la grabación.');
