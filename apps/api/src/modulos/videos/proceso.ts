import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { extractText, getDocumentProxy } from 'unpdf';
import { config } from '../../config.js';
import { avisar } from '../../comun/avisos.js';
import { bd, json, sql, type Bd } from '../../comun/bd.js';
import { analizar, type Analisis, enCarpetaTemporal, ErrorDeProceso, ffmpeg } from '../../comun/medios.js';
import { servicios } from '../../comun/servicios.js';
import { aVector } from '../../comun/vectores.js';
import { type Fragmento, fragmentarPaginas, fragmentarTranscripcion, type Segmento } from './fragmentar.js';
import { transcribir } from './transcripcion.js';

/** Trabajos en segundo plano del módulo de videos. Los ejecuta el proceso trabajador. */

/** Guarda el avance como máximo una vez cada dos segundos. */
function alAvanzar(videoId: string, total: number, desde: number, hasta: number) {
  let ultimo = 0;
  return (segundo: number) => {
    if (total <= 0 || Date.now() - ultimo < 2000) return;
    ultimo = Date.now();
    const progreso = Math.round(desde + Math.min(1, segundo / total) * (hasta - desde));
    bd.ejecutar(sql`UPDATE videos SET progreso = ${progreso} WHERE id = ${videoId}`).catch(() => {});
  };
}

/** Medidas para que el lado menor quede en `lado`, sin ampliar y con números pares, como pide H.264. */
export function ajustarMedidas(ancho: number, alto: number, lado: number): string {
  const factor = Math.min(1, lado / Math.min(ancho, alto));
  const par = (n: number) => Math.max(2, Math.round((n * factor) / 2) * 2);
  return `${par(ancho)}:${par(alto)}`;
}

/** Argumentos de ffmpeg para sacar todas las versiones en una sola lectura del original. */
export function argumentosDeConversion(entrada: string, carpeta: string, a: Analisis) {
  const lados = Math.min(a.ancho, a.alto) > 480 ? [360, 720] : [360];
  const salidas = lados.map((lado) => ({ calidad: `${lado}p`, archivo: path.join(carpeta, `${lado}p.mp4`), tipo: 'video/mp4' }));
  const divisiones = lados.map((l) => `[e${l}]`).join('');
  const escalas = lados.map((l) => `[e${l}]scale=${ajustarMedidas(a.ancho, a.alto, l)},setsar=1[v${l}]`).join(';');
  const argumentos = ['-i', entrada, '-filter_complex', `[0:v:0]split=${lados.length}${divisiones};${escalas}`];
  lados.forEach((lado, i) => {
    argumentos.push('-map', `[v${lado}]`, ...(a.tieneAudio ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', '96k', '-ac', '2'] : []));
    argumentos.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', lado === 360 ? '26' : '23', '-pix_fmt', 'yuv420p');
    // Un cuadro clave cada dos segundos permite saltar al minuto exacto sin esperar.
    argumentos.push('-fpsmax', '30', '-force_key_frames', 'expr:gte(t,n_forced*2)', '-movflags', '+faststart', salidas[i]!.archivo);
  });
  if (a.tieneAudio) {
    const audio = path.join(carpeta, 'audio.m4a');
    argumentos.push('-map', '0:a:0', '-vn', '-c:a', 'aac', '-b:a', '48k', '-ac', '1', '-movflags', '+faststart', audio);
    salidas.push({ calidad: 'audio', archivo: audio, tipo: 'audio/mp4' });
  }
  return { argumentos, salidas };
}

export async function convertirVideo({ videoId }: { videoId: string }): Promise<void> {
  const video = await bd.fila<{ autor_id: string; titulo: string; clave_original: string }>(sql`
    UPDATE videos SET progreso = 1 WHERE id = ${videoId} AND estado = 'en_proceso' RETURNING autor_id, titulo, clave_original`);
  if (!video) return; // lo borraron mientras esperaba su turno, o ya estaba convertido cuando se interrumpió el trabajo

  try {
    await enCarpetaTemporal(async (carpeta) => {
      const original = path.join(carpeta, 'original');
      await servicios.almacen.descargar(video.clave_original, original);
      const analisis = await analizar(original);
      if (!analisis.tieneVideo) throw new ErrorDeProceso('El archivo no tiene imagen de video, o está dañado.');
      if ((analisis.duracion ?? 0) > config.MAX_MINUTOS_VIDEO * 60) {
        throw new ErrorDeProceso(`El video dura más de ${config.MAX_MINUTOS_VIDEO} minutos. Divídelo en partes.`);
      }

      const { argumentos, salidas } = argumentosDeConversion(original, carpeta, analisis);
      await ffmpeg(argumentos, alAvanzar(videoId, analisis.duracion ?? 0, 2, 92));
      const duracion = (await analizar(salidas[0]!.archivo)).duracion ?? analisis.duracion ?? 0;

      const miniatura = path.join(carpeta, 'miniatura.jpg');
      const momento = Math.min(duracion * 0.15, 20).toFixed(2);
      await ffmpeg(['-ss', momento, '-i', salidas.at(analisis.tieneAudio ? -2 : -1)!.archivo, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', miniatura]);

      const base = `videos/${videoId}`;
      const calidades: { calidad: string; clave: string; tipo: string; tamano: number }[] = [];
      for (const s of salidas) {
        const clave = `${base}/${path.basename(s.archivo)}`;
        calidades.push({ calidad: s.calidad, tipo: s.tipo, clave, tamano: await servicios.almacen.guardarArchivo(clave, s.archivo, s.tipo) });
      }
      await servicios.almacen.guardarArchivo(`${base}/miniatura.jpg`, miniatura, 'image/jpeg');

      const sigue = await bd.transaccion(async (tx) => {
        const cambio = await tx.ejecutar(sql`
          UPDATE videos SET estado = 'publicado', progreso = 0, duracion_s = ${duracion}, clave_miniatura = ${`${base}/miniatura.jpg`},
                 transcripcion = ${analisis.tieneAudio ? 'pendiente' : 'sin_voz'}, publicado_en = coalesce(publicado_en, now())
          WHERE id = ${videoId}`);
        if (!cambio) return false;
        await tx.ejecutar(sql`DELETE FROM video_calidades WHERE video_id = ${videoId}`);
        for (const c of calidades) {
          await tx.ejecutar(sql`
            INSERT INTO video_calidades (video_id, calidad, clave, tipo_mime, tamano) VALUES (${videoId}, ${c.calidad}, ${c.clave}, ${c.tipo}, ${c.tamano})`);
        }
        return true;
      });
      if (!sigue) {
        await servicios.almacen.borrar([...calidades.map((c) => c.clave), `${base}/miniatura.jpg`]);
        return;
      }
      if (analisis.tieneAudio) await servicios.cola.encolar('transcribir-video', { videoId });
      // La versión de 720p conserva lo necesario; guardar también el original duplicaría el costo de almacenamiento.
      await servicios.almacen.borrar([video.clave_original]);
      await avisar(video.autor_id, { titulo: 'Tu video ya está publicado', cuerpo: video.titulo, enlace: `/videos/${videoId}` });
    });
  } catch (error) {
    if (!(error instanceof ErrorDeProceso)) throw error;
    await rechazarVideo(videoId, error.message);
  }
}

async function rechazarVideo(videoId: string, motivo: string) {
  const video = await bd.fila<{ autor_id: string; titulo: string }>(sql`
    UPDATE videos SET estado = 'error', error = ${motivo} WHERE id = ${videoId} AND estado = 'en_proceso' RETURNING autor_id, titulo`);
  if (video) await avisar(video.autor_id, { titulo: `No se pudo publicar "${video.titulo}"`, cuerpo: motivo, enlace: `/videos/${videoId}` });
}
export const videoFallido = ({ videoId }: { videoId: string }) => rechazarVideo(videoId, 'No se pudo convertir el video. Prueba con otro archivo o formato.');

export async function transcribirVideo({ videoId }: { videoId: string }): Promise<void> {
  const audio = await bd.fila<{ clave: string; duracion_s: number }>(sql`
    SELECT c.clave, v.duracion_s FROM video_calidades c JOIN videos v ON v.id = c.video_id WHERE v.id = ${videoId} AND c.calidad = 'audio'`);
  if (!audio) return;
  await bd.ejecutar(sql`UPDATE videos SET transcripcion = 'en_proceso', progreso = 0 WHERE id = ${videoId}`);
  const segmentos = await enCarpetaTemporal(async (carpeta) => {
    const ruta = path.join(carpeta, 'audio.m4a');
    await servicios.almacen.descargar(audio.clave, ruta);
    return transcribir(ruta, alAvanzar(videoId, audio.duracion_s, 0, 99));
  });
  const estado = segmentos.length > 0 ? 'lista' : 'sin_voz';
  const cambio = await bd.ejecutar(sql`UPDATE videos SET transcripcion = ${estado}, progreso = 0 WHERE id = ${videoId}`);
  if (!cambio || segmentos.length === 0) return;
  await bd.ejecutar(sql`
    INSERT INTO transcripciones (video_id, modelo, segmentos) VALUES (${videoId}, ${config.MODELO_WHISPER}, ${json(segmentos)}::jsonb)
    ON CONFLICT (video_id) DO UPDATE SET modelo = EXCLUDED.modelo, segmentos = EXCLUDED.segmentos, corregida_por = NULL, corregida_en = NULL, creada_en = now()`);
  await servicios.cola.encolar('indexar-video', { videoId });
}

export async function transcripcionFallida({ videoId }: { videoId: string }): Promise<void> {
  await bd.ejecutar(sql`UPDATE videos SET transcripcion = 'error', progreso = 0 WHERE id = ${videoId} AND transcripcion IN ('pendiente', 'en_proceso')`);
}

/** El título y el tema se agregan solo al vector: ayudan a ubicar fragmentos que no nombran el tema. */
async function guardarFragmentos(tx: Bd, origen: { video?: string; material?: string }, materiaId: number, fragmentos: Fragmento[], vectores: number[][]) {
  await tx.ejecutar(origen.video ? sql`DELETE FROM fragmentos WHERE video_id = ${origen.video}` : sql`DELETE FROM fragmentos WHERE material_id = ${origen.material}`);
  for (const [i, f] of fragmentos.entries()) {
    await tx.ejecutar(sql`
      INSERT INTO fragmentos (video_id, material_id, materia_id, orden, texto, inicio_s, fin_s, pagina, vector)
      VALUES (${origen.video}, ${origen.material}, ${materiaId}, ${i}, ${f.texto}, ${f.inicio_s}, ${f.fin_s}, ${f.pagina}, ${aVector(vectores[i]!)}::vector)`);
  }
}

interface Ficha {
  titulo: string;
  materia_id: number;
  materia: string;
  tema: string | null;
}
const conContexto = (ficha: Ficha, f: Fragmento) => `${ficha.materia}. ${ficha.tema ? `${ficha.tema}. ` : ''}${ficha.titulo}. ${f.texto}`;

export async function indexarVideo({ videoId }: { videoId: string }): Promise<void> {
  const video = await bd.fila<Ficha & { segmentos: Segmento[] }>(sql`
    SELECT v.titulo, v.materia_id, m.nombre AS materia, t.nombre AS tema, tr.segmentos
    FROM videos v JOIN transcripciones tr ON tr.video_id = v.id JOIN materias m ON m.id = v.materia_id LEFT JOIN temas t ON t.id = v.tema_id
    WHERE v.id = ${videoId}`);
  if (!video) return;
  const fragmentos = fragmentarTranscripcion(video.segmentos);
  const vectores = await servicios.vectores.pasajes(fragmentos.map((f) => conContexto(video, f)));
  await bd.transaccion((tx) => guardarFragmentos(tx, { video: videoId }, video.materia_id, fragmentos, vectores));
}

export async function indexarMaterial({ materialId }: { materialId: string }): Promise<void> {
  const material = await bd.fila<Ficha & { clave: string; autor_id: string }>(sql`
    SELECT d.titulo, d.materia_id, m.nombre AS materia, t.nombre AS tema, d.clave, d.autor_id
    FROM materiales d JOIN materias m ON m.id = d.materia_id LEFT JOIN temas t ON t.id = d.tema_id WHERE d.id = ${materialId}`);
  if (!material) return;
  try {
    const { paginas, textos } = await enCarpetaTemporal(async (carpeta) => {
      const ruta = path.join(carpeta, 'documento.pdf');
      await servicios.almacen.descargar(material.clave, ruta);
      return leerPdf(await readFile(ruta));
    });
    const fragmentos = fragmentarPaginas(textos);
    const vectores = await servicios.vectores.pasajes(fragmentos.map((f) => conContexto(material, f)));
    // Un documento escaneado se publica igual, pero se avisa que el asistente no puede leerlo.
    const nota = fragmentos.length === 0 ? 'El documento no tiene texto seleccionable. Se puede leer, pero no aparece en las búsquedas ni en el asistente.' : null;
    await bd.transaccion(async (tx) => {
      const cambio = await tx.ejecutar(sql`
        UPDATE materiales SET estado = CASE WHEN estado = 'oculto' THEN estado ELSE 'publicado' END, error = ${nota}, paginas = ${paginas},
               publicado_en = coalesce(publicado_en, now()) WHERE id = ${materialId}`);
      if (cambio) await guardarFragmentos(tx, { material: materialId }, material.materia_id, fragmentos, vectores);
    });
  } catch (error) {
    if (!(error instanceof ErrorDeProceso)) throw error;
    await rechazarMaterial(materialId, error.message);
  }
}

async function rechazarMaterial(materialId: string, motivo: string) {
  const material = await bd.fila<{ autor_id: string; titulo: string }>(sql`
    UPDATE materiales SET estado = 'error', error = ${motivo} WHERE id = ${materialId} AND estado = 'en_proceso' RETURNING autor_id, titulo`);
  if (material) await avisar(material.autor_id, { titulo: `No se pudo publicar "${material.titulo}"`, cuerpo: motivo, enlace: '/biblioteca?tipo=documentos' });
}
export const materialFallido = ({ materialId }: { materialId: string }) => rechazarMaterial(materialId, 'No se pudo leer el documento. Revisa que el PDF abra bien y no tenga contraseña.');

export async function leerPdf(archivo: Buffer): Promise<{ paginas: number; textos: string[] }> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(archivo));
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    return { paginas: totalPages, textos: text };
  } catch (error) {
    throw new ErrorDeProceso('El PDF está dañado o tiene contraseña.', { cause: error });
  }
}
