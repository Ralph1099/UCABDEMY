import { cargarTransformers } from '../../comun/vectores.js';
import { config } from '../../config.js';

/** Proceso de Whisper: recibe una ventana de audio y contesta lo que reconoció. Lo abre `reconocer`, en transcripcion.ts. */
process.on('disconnect', () => process.exit());

const { pipeline } = await cargarTransformers();
const whisper = await pipeline('automatic-speech-recognition', config.MODELO_WHISPER, { dtype: 'q8' });

/**
 * De fábrica, Whisper no puede escribir estos signos, porque en una conversación suelen ser ruido.
 * En un video de matemática hacen falta: sin el +, escribe «x-3» cuando la voz dice «x más tres».
 */
const SIGNOS = /^ ?[+=/<>^]$/;
const prohibidos = whisper.model.generation_config!.suppress_tokens!.filter((t) => !SIGNOS.test(whisper.tokenizer.decode([t])));

process.on('message', async (audio: Float32Array) => {
  process.send!(await whisper(audio, { language: 'spanish', task: 'transcribe', return_timestamps: true, suppress_tokens: prohibidos }));
});
