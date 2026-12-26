import type { ExcalidrawElement, FileId } from '@excalidraw/excalidraw/element/types';
import type { BinaryFileData, DataURL } from '@excalidraw/excalidraw/types';
import { errorDe } from './api';

export type { ExcalidrawElement, FileId };

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string;
  }
}

/** Carga Excalidraw solo cuando hace falta, porque pesa más de un mega. Las fuentes salen de la propia plataforma. */
export async function cargarExcalidraw() {
  window.EXCALIDRAW_ASSET_PATH = '/pizarra/';
  return import('@excalidraw/excalidraw');
}
export type Excalidraw = Awaited<ReturnType<typeof cargarExcalidraw>>;

/**
 * Valida los elementos que llegan de la sala o de la base. Excalidraw descarta al restaurar la marca de
 * "trazo terminado" y dibuja las líneas a mano sin su última parte, así que se repone.
 */
export function restaurar(lib: Excalidraw, elementos: readonly ExcalidrawElement[]) {
  return lib.restoreElements(elementos, null).map((e) => (e.type === 'freedraw' ? { ...e, lastCommittedPoint: e.points.at(-1) ?? null } : e));
}

export const aDataUrl = (blob: Blob) =>
  new Promise<DataURL>((listo, fallo) => {
    const lector = new FileReader();
    lector.onload = () => listo(lector.result as DataURL);
    lector.onerror = () => fallo(lector.error);
    lector.readAsDataURL(blob);
  });

/** Trae una imagen o ecuación de la pizarra en la forma que espera Excalidraw. */
export async function leerArchivoDePizarra(tutoriaId: string, archivoId: string): Promise<BinaryFileData> {
  const respuesta = await fetch(`/api/tutorias/${tutoriaId}/pizarra/archivos/${archivoId}`);
  if (!respuesta.ok) throw await errorDe(respuesta);
  const blob = await respuesta.blob();
  return { id: archivoId as FileId, mimeType: blob.type as BinaryFileData['mimeType'], dataURL: await aDataUrl(blob), created: Date.now() };
}
