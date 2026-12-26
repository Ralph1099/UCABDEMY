import { config } from '../config.js';
import { cargarTransformers } from './vectores.js';

/** Proceso del modelo E5: recibe textos y contesta con sus vectores. Lo abre VectorizadorE5, en vectores.ts. */
process.on('disconnect', () => process.exit());

const { pipeline } = await cargarTransformers();
const extraer = await pipeline('feature-extraction', config.MODELO_VECTORES, { dtype: 'q8' });

process.on('message', async ({ id, textos }: { id: number; textos: string[] }) => {
  try {
    process.send!({ id, vectores: (await extraer(textos, { pooling: 'mean', normalize: true })).tolist() });
  } catch (error) {
    process.send!({ id, error: (error as Error).message });
  }
});
