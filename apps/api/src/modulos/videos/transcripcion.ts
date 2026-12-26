import { type ChildProcess, fork } from 'node:child_process';
import { muestrasDeAudio } from '../../comun/medios.js';
import type { Segmento } from './fragmentar.js';

const HZ = 16_000;
const VENTANA = 29 * HZ;
const CORTE_DESDE = 20 * HZ;
const CUADRO = HZ / 10;

/** Frases que Whisper inventa cuando hay música o silencio, aprendidas de subtítulos de internet. */
const INVENTOS =
  /amara\.org|subt[ií]tulos (realizados|creados|por la comunidad)|gracias por ver (el|este) v[ií]deo|suscr[ií]bete (al canal|a mi canal)|m[úu]sica\]?$/i;

const volumen = (m: Float32Array, desde: number, hasta: number) => {
  let suma = 0;
  for (let i = desde; i < hasta; i++) suma += m[i]! * m[i]!;
  return Math.sqrt(suma / Math.max(1, hasta - desde));
};

/** Punto más silencioso entre los segundos 20 y 29 de la ventana, para no cortar una palabra. */
export function puntoDeCorte(muestras: Float32Array): number {
  let mejor = VENTANA;
  let minimo = Infinity;
  for (let i = CORTE_DESDE; i + 3 * CUADRO <= VENTANA; i += CUADRO) {
    const v = volumen(muestras, i, i + 3 * CUADRO);
    if (v < minimo) {
      minimo = v;
      mejor = i + Math.floor(1.5 * CUADRO);
    }
  }
  return mejor;
}

/** Hay voz si al menos tres décimas de segundo superan un volumen mínimo. */
export function tieneVoz(muestras: Float32Array): boolean {
  let cuadros = 0;
  for (let i = 0; i + CUADRO <= muestras.length; i += CUADRO) if (volumen(muestras, i, i + CUADRO) > 0.008) cuadros++;
  return cuadros >= 3;
}

/** Descarta textos inventados y bucles en los que el modelo repite la misma frase. */
export function depurar(segmentos: Segmento[]): Segmento[] {
  const limpios: Segmento[] = [];
  for (const s of segmentos) {
    const texto = s.texto.replace(/\s+/g, ' ').trim();
    if (!/[\p{L}\d]/u.test(texto) || INVENTOS.test(texto)) continue;
    const iguales = limpios.slice(-2);
    if (iguales.length === 2 && iguales.every((p) => p.texto.toLowerCase() === texto.toLowerCase())) continue;
    limpios.push({ inicio: Math.round(s.inicio * 100) / 100, fin: Math.round(s.fin * 100) / 100, texto });
  }
  return limpios;
}

interface Reconocido {
  text: string;
  chunks?: { timestamp: [number, number | null]; text: string }[];
}

let whisper: ChildProcess | undefined;

/**
 * Whisper corre en esta máquina: el audio no sale de la institución.
 * Va en un proceso aparte porque cargarlo y analizar cada ventana toma varios segundos sin pausas, y mientras tanto
 * las señales de vida de los trabajos y los recordatorios se quedarían esperando.
 * Atiende una ventana a la vez. Si se cierra por un fallo, la siguiente abre otro.
 */
export function reconocer(audio: Float32Array): Promise<Reconocido> {
  if (!whisper?.connected) whisper = fork(new URL('./whisper.ts', import.meta.url), { serialization: 'advanced' });
  const proceso = whisper;
  return new Promise((resolver, rechazar) => {
    const alCerrarse = (codigo: number | null) => rechazar(new Error(`Whisper se cerró antes de responder (código ${codigo}).`));
    proceso.once('error', rechazar).once('exit', alCerrarse);
    proceso.once('message', (reconocido) => {
      proceso.off('error', rechazar).off('exit', alCerrarse);
      resolver(reconocido as Reconocido);
    });
    proceso.send(audio);
  });
}

/** Transcribe un archivo de audio o video en español, por ventanas de menos de 30 segundos. */
export async function transcribir(ruta: string, alAvanzar?: (segundo: number) => void): Promise<Segmento[]> {
  const segmentos: Segmento[] = [];
  let pendiente = new Float32Array(0);
  let desplazamiento = 0;

  const procesar = async (muestras: Float32Array) => {
    if (tieneVoz(muestras)) {
      const largo = muestras.length / HZ;
      const { text, chunks } = await reconocer(muestras);
      for (const c of chunks?.length ? chunks : [{ timestamp: [0, largo] as [number, number], text }]) {
        const inicio = Math.min(c.timestamp[0], largo);
        const fin = Math.min(c.timestamp[1] ?? largo, largo);
        segmentos.push({ inicio: desplazamiento + inicio, fin: desplazamiento + Math.max(fin, inicio), texto: c.text });
      }
    }
    desplazamiento += muestras.length / HZ;
    alAvanzar?.(desplazamiento);
  };

  for await (const trozo of muestrasDeAudio(ruta)) {
    const unido = new Float32Array(pendiente.length + trozo.length);
    unido.set(pendiente);
    unido.set(trozo, pendiente.length);
    pendiente = unido;
    while (pendiente.length >= VENTANA) {
      const corte = puntoDeCorte(pendiente);
      await procesar(pendiente.slice(0, corte));
      pendiente = pendiente.slice(corte);
    }
  }
  if (pendiente.length > CUADRO) await procesar(pendiente);
  return depurar(segmentos);
}
