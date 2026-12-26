import { constants, setPriority } from 'node:os';
import { AlmacenS3 } from './comun/almacen.js';
import { bd } from './comun/bd.js';
import { ColaPostgres } from './comun/cola.js';
import { mantener } from './comun/mantenimiento.js';
import { limpiarCarpetaTemporal } from './comun/medios.js';
import { migrar } from './comun/migraciones.js';
import { configurarServicios } from './comun/servicios.js';
import { VectorizadorE5 } from './comun/vectores.js';
import { config } from './config.js';
import { evaluarAsistente, rondaFallida } from './modulos/asistente/evaluacion.js';
import { crearProveedor } from './modulos/asistente/lenguaje.js';
import { grabacionFallida, prepararGrabacion } from './modulos/tutorias-en-linea/proceso.js';
import { convertirVideo, indexarMaterial, indexarVideo, materialFallido, transcribirVideo, transcripcionFallida, videoFallido } from './modulos/videos/proceso.js';

/** Proceso trabajador: convierte videos, transcribe e indexa sin frenar la API, y hace el mantenimiento de cada minuto. */
// Con menos prioridad, el sistema atiende primero a las páginas y a las salas. ffmpeg la hereda.
setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
await migrar();
const cola = new ColaPostgres();
const almacen = new AlmacenS3();
const vectores = new VectorizadorE5();
configurarServicios({ almacen, cola, vectores, lenguaje: crearProveedor(config.ASISTENTE_PROVEEDOR) });
await Promise.all([almacen.preparar(), cola.iniciar(), limpiarCarpetaTemporal()]);
// Carga el modelo de vectores desde ya, para que el primer video no lo espere. Si falla, se intenta de nuevo al indexar.
vectores.pregunta('calentamiento').catch((error) => console.error(error.message));

/** Anota en la consola cuánto tardó cada trabajo. */
const conRegistro =
  <D>(nombre: string, tarea: (datos: D) => Promise<void>) =>
  async (datos: D) => {
    const inicio = Date.now();
    await tarea(datos);
    console.log(`${nombre} listo en ${((Date.now() - inicio) / 1000).toFixed(1)} s`, datos);
  };

/** Los trabajos pesados van de uno en uno, para no agotar la memoria ni el procesador. */
let turno: Promise<unknown> = Promise.resolve();
const deUnoEnUno =
  <D>(tarea: (datos: D) => Promise<void>) =>
  (datos: D) => {
    const siguiente = turno.then(() => tarea(datos));
    turno = siguiente.catch(() => {});
    return siguiente;
  };

await Promise.all([
  cola.atender('mantenimiento', mantener),
  cola.atender('convertir-video', deUnoEnUno(conRegistro('Conversión de video', convertirVideo)), videoFallido),
  cola.atender('transcribir-video', deUnoEnUno(conRegistro('Transcripción', transcribirVideo)), transcripcionFallida),
  cola.atender('preparar-grabacion', deUnoEnUno(conRegistro('Grabación', prepararGrabacion)), grabacionFallida),
  cola.atender('indexar-video', conRegistro('Indexado de video', indexarVideo)),
  cola.atender('indexar-material', conRegistro('Indexado de documento', indexarMaterial), materialFallido),
  cola.atender('evaluar-asistente', conRegistro('Evaluación del asistente', evaluarAsistente), rondaFallida),
]);
await cola.programar('mantenimiento', '* * * * *');
console.log('Trabajador listo');

let cerrando = false;
for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(senal, async () => {
    if (cerrando) return;
    cerrando = true;
    await cola.detener();
    await bd.cerrar();
    process.exit(0);
  });
}
