import { crearApp } from './app.js';
import { AlmacenS3 } from './comun/almacen.js';
import { bd } from './comun/bd.js';
import { ColaPostgres } from './comun/cola.js';
import { enviarCorreo } from './comun/correo.js';
import { migrar } from './comun/migraciones.js';
import { configurarServicios } from './comun/servicios.js';
import { VectorizadorE5 } from './comun/vectores.js';
import { config } from './config.js';
import { crearProveedor } from './modulos/asistente/lenguaje.js';
import { conectarSalas } from './modulos/tutorias-en-linea/sala.js';

/** Proceso de la API: atiende HTTP y las salas por WebSocket, y envía los correos. */
await migrar();
const cola = new ColaPostgres();
const almacen = new AlmacenS3();
const vectores = new VectorizadorE5();
configurarServicios({ almacen, cola, vectores, lenguaje: crearProveedor(config.ASISTENTE_PROVEEDOR) });
await Promise.all([almacen.preparar(), cola.iniciar()]);
// Los correos salen de aquí y no del trabajador, que pasa ratos ocupado: hay quien espera un código para entrar.
await cola.atender('correo', enviarCorreo);

const app = await crearApp();
const cerrarSalas = conectarSalas(app.server);
await app.listen({ port: config.PUERTO_API, host: '0.0.0.0' });

// Carga el modelo de vectores al arrancar, para que la primera búsqueda no espere.
vectores.pregunta('calentamiento').catch((error) => app.log.warn(`La búsqueda por significado no está disponible: ${error.message}`));

let cerrando = false;
for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(senal, async () => {
    if (cerrando) return;
    cerrando = true;
    await cerrarSalas();
    await app.close();
    await cola.detener();
    await bd.cerrar();
    process.exit(0);
  });
}
