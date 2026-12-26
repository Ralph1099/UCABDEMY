import { VectorizadorE5 } from '../src/comun/vectores.js';
import { config } from '../src/config.js';
import { reconocer } from '../src/modulos/videos/transcripcion.js';

/**
 * Descarga los modelos de transcripción y de búsqueda (unos 400 MB) y comprueba que funcionen.
 * Hace falta internet solo esta vez: después corren en esta máquina. Uso: npm run modelos
 */
console.log(`Descargando en ${config.CARPETA_MODELOS}`);

const vector = await new VectorizadorE5().pregunta('regla de la cadena');
console.log(`Búsqueda (${config.MODELO_VECTORES}): lista, ${vector.length} dimensiones`);

await reconocer(new Float32Array(16_000));
console.log(`Transcripción (${config.MODELO_WHISPER}): lista`);
process.exit(0);
