import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import rutaFfmpeg from 'ffmpeg-static';
import { config } from '../config.js';
import { servicios } from './servicios.js';

const FFMPEG = process.env.FFMPEG ?? (rutaFfmpeg as unknown as string);

/** Error con una explicación que se le puede mostrar a quien subió el archivo. */
export class ErrorDeProceso extends Error {}

/** Ejecuta ffmpeg e informa el segundo por el que va. */
export function ffmpeg(argumentos: string[], alAvanzar?: (segundo: number) => void): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const proceso = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...(alAvanzar ? ['-progress', 'pipe:1'] : []), ...argumentos], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let registro = '';
    proceso.stderr.on('data', (d) => (registro = (registro + d).slice(-20_000)));
    proceso.stdout.on('data', (d) => {
      const tiempo = /out_time_us=(\d+)/.exec(String(d));
      if (tiempo) alAvanzar?.(Number(tiempo[1]) / 1e6);
    });
    proceso.on('error', rechazar);
    proceso.on('close', (codigo) =>
      codigo === 0 ? resolver(registro) : rechazar(new Error(`ffmpeg terminó con código ${codigo}:\n${registro.slice(-1500)}`)),
    );
  });
}

export interface Analisis {
  /** null cuando el archivo no la declara, como pasa con las grabaciones del navegador. */
  duracion: number | null;
  ancho: number;
  alto: number;
  tieneVideo: boolean;
  tieneAudio: boolean;
}

/** Lee duración, dimensiones y pistas. ffmpeg las imprime y sale con error porque no se le pide ninguna salida. */
export async function analizar(ruta: string): Promise<Analisis> {
  const texto = await new Promise<string>((resolver, rechazar) => {
    const proceso = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-i', ruta], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let salida = '';
    proceso.stderr.on('data', (d) => (salida += d));
    proceso.on('error', rechazar);
    proceso.on('close', () => resolver(salida));
  });
  return leerAnalisis(texto);
}

export function leerAnalisis(texto: string): Analisis {
  const d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(texto);
  // Las carátulas de los archivos de audio aparecen como video, marcadas con "attached pic".
  const video = texto.split('\n').find((l) => /Stream #.*Video:/.test(l) && !l.includes('attached pic'));
  const medidas = /, (\d{2,5})x(\d{2,5})/.exec(video ?? '');
  const girado = /rotation of -?90|displaymatrix: rotation of -?(90|270)/.test(texto);
  const [ancho, alto] = medidas ? [Number(medidas[1]), Number(medidas[2])] : [0, 0];
  return {
    duracion: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : null,
    ancho: girado ? alto : ancho,
    alto: girado ? ancho : alto,
    tieneVideo: Boolean(medidas),
    tieneAudio: /Stream #.*Audio:/.test(texto),
  };
}

/** Lee el audio como muestras de 16 kHz en un canal, que es lo que espera Whisper. */
export async function* muestrasDeAudio(ruta: string): AsyncGenerator<Float32Array> {
  const proceso = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-i', ruta, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let errores = '';
  proceso.stderr.on('data', (d) => (errores += d));
  const cierre = new Promise<number | null>((resolver) => proceso.on('close', resolver));
  let resto: Buffer = Buffer.alloc(0);
  try {
    for await (const trozo of proceso.stdout) {
      const datos = Buffer.concat([resto, trozo as Buffer]);
      const pares = datos.length - (datos.length % 2);
      const muestras = new Float32Array(pares / 2);
      for (let i = 0; i < muestras.length; i++) muestras[i] = datos.readInt16LE(i * 2) / 32768;
      resto = datos.subarray(pares);
      yield muestras;
    }
    if ((await cierre) !== 0) throw new Error(`No se pudo leer el audio: ${errores.slice(-500)}`);
  } finally {
    proceso.kill();
  }
}

/** Da una carpeta temporal a la tarea y la borra al terminar, incluso si falla. */
export async function enCarpetaTemporal<T>(tarea: (carpeta: string) => Promise<T>): Promise<T> {
  await mkdir(config.CARPETA_TEMPORAL, { recursive: true });
  const carpeta = await mkdtemp(path.join(config.CARPETA_TEMPORAL, 'trabajo-'));
  try {
    return await tarea(carpeta);
  } finally {
    await rm(carpeta, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
  }
}

/** Borra las carpetas que dejó a medias un trabajador que se apagó de golpe. Se llama al arrancar, antes del primer trabajo. */
export async function limpiarCarpetaTemporal(): Promise<void> {
  const nombres = await readdir(config.CARPETA_TEMPORAL).catch(() => []);
  const restos = nombres.filter((n) => n.startsWith('trabajo-'));
  await Promise.all(restos.map((n) => rm(path.join(config.CARPETA_TEMPORAL, n), { recursive: true, force: true }).catch(() => {})));
}

/** Envía un archivo del almacenamiento. Atiende el encabezado Range para que el reproductor pueda adelantar. */
export async function servirMedio(peticion: FastifyRequest, respuesta: FastifyReply, clave: string, opciones: { nombre?: string } = {}) {
  if (config.S3_ENLACES_DIRECTOS && !opciones.nombre) return respuesta.redirect(await servicios.almacen.enlaceDirecto(clave), 302);
  const pedido = peticion.headers.range;
  const rango = pedido && /^bytes=(\d+-\d*|-\d+)$/.test(pedido) ? pedido : undefined;
  let objeto;
  try {
    objeto = await servicios.almacen.leer(clave, rango);
  } catch (error) {
    if ((error as { name?: string }).name === 'InvalidRange') return respuesta.status(416).send();
    throw error;
  }
  respuesta
    .status(objeto.rango ? 206 : 200)
    .type(objeto.tipo)
    .header('accept-ranges', 'bytes')
    .header('content-length', objeto.tamano)
    .header('x-content-type-options', 'nosniff')
    .header('cache-control', 'private, max-age=3600');
  if (objeto.rango) respuesta.header('content-range', objeto.rango);
  if (opciones.nombre) respuesta.header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(opciones.nombre)}`);
  return respuesta.send(objeto.cuerpo);
}
