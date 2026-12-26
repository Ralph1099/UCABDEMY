import { type ChildProcess, fork } from 'node:child_process';
import { config, enProduccion } from '../config.js';

export const DIMENSIONES = 384;

/** Convierte textos en vectores que representan su significado. */
export interface Vectorizador {
  pregunta(texto: string): Promise<number[]>;
  pasajes(textos: string[]): Promise<number[][]>;
}

/** Texto que espera pgvector: "[0.1,0.2,...]" */
export const aVector = (v: number[]): string => `[${v.join(',')}]`;

/** Carga la biblioteca de modelos con la carpeta local de descargas ya configurada. */
export async function cargarTransformers() {
  const biblioteca = await import('@huggingface/transformers');
  biblioteca.env.cacheDir = config.CARPETA_MODELOS;
  if (enProduccion) biblioteca.env.allowRemoteModels = process.env.DESCARGAR_MODELOS !== 'no';
  return biblioteca;
}

interface Respuesta {
  id: number;
  vectores?: number[][];
  error?: string;
}

/**
 * Modelo multilingüe E5, que corre en esta máquina sin costo ni conexión.
 * E5 exige anteponer "query:" a las preguntas y "passage:" a los textos indexados.
 * Va en un proceso aparte: en Windows tarda hasta quince segundos en cargarse, y mientras tanto quien lo carga no
 * atiende a nadie.
 */
export class VectorizadorE5 implements Vectorizador {
  private proceso?: ChildProcess;
  private pedidos = new Map<number, { resolver: (vectores: number[][]) => void; rechazar: (error: Error) => void }>();
  private ultimo = 0;

  private abrir(): ChildProcess {
    const proceso = fork(new URL('./e5.ts', import.meta.url), { serialization: 'advanced' });
    proceso.on('message', ({ id, vectores, error }: Respuesta) => {
      const pedido = this.pedidos.get(id)!;
      this.pedidos.delete(id);
      if (vectores) pedido.resolver(vectores);
      else pedido.rechazar(new Error(error));
      // Sin nada pendiente, no impide que terminen los comandos de consola.
      if (this.pedidos.size === 0) {
        proceso.unref();
        proceso.channel?.unref();
      }
    });
    // Si se cierra, por ejemplo porque no pudo descargar el modelo, el próximo pedido abre otro.
    const alCerrarse = (motivo: string) => {
      if (this.proceso !== proceso) return;
      const pendientes = this.pedidos;
      this.pedidos = new Map();
      this.proceso = undefined;
      for (const { rechazar } of pendientes.values()) rechazar(new Error(motivo));
    };
    proceso.on('error', (error) => alCerrarse(error.message));
    proceso.on('exit', (codigo) => alCerrarse(`El modelo de vectores se cerró (código ${codigo}).`));
    return proceso;
  }

  private calcular(textos: string[]): Promise<number[][]> {
    const proceso = (this.proceso ??= this.abrir());
    const id = ++this.ultimo;
    return new Promise((resolver, rechazar) => {
      this.pedidos.set(id, { resolver, rechazar });
      proceso.ref();
      proceso.channel?.ref();
      proceso.send({ id, textos });
    });
  }

  async pregunta(texto: string) {
    return (await this.calcular([`query: ${texto}`]))[0]!;
  }

  async pasajes(textos: string[]) {
    const vectores: number[][] = [];
    // Lotes pequeños para no ocupar toda la memoria con documentos largos.
    for (let i = 0; i < textos.length; i += 16) {
      vectores.push(...(await this.calcular(textos.slice(i, i + 16).map((t) => `passage: ${t}`))));
    }
    return vectores;
  }
}
