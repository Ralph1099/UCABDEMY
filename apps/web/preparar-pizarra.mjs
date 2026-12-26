import { cp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Copia las fuentes de Excalidraw a public/, para no pedirlas a un servidor externo. */
const paquete = path.dirname(fileURLToPath(import.meta.resolve('@excalidraw/excalidraw')));
const origen = path.join(paquete, 'fonts');
const destino = path.join(import.meta.dirname, 'public/pizarra/fonts');
await rm(destino, { recursive: true, force: true });
// Xiaolai solo sirve para escribir en chino y pesa 12 MB.
await cp(origen, destino, { recursive: true, filter: (ruta) => !ruta.includes('Xiaolai') });
