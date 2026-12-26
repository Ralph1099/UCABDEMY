import { ErrorApi, pedir, SIN_CONEXION } from './api';

/** Envía una parte y avisa cuántos bytes salieron. Usa XMLHttpRequest porque fetch no informa el avance de una carga. */
function enviarParte(ruta: string, trozo: Blob, alAvanzar: (bytes: number) => void, senal: AbortSignal): Promise<void> {
  return new Promise((listo, fallo) => {
    const xhr = new XMLHttpRequest();
    const cancelar = () => xhr.abort();
    xhr.open('PUT', `/api${ruta}`);
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.timeout = 10 * 60_000;
    xhr.upload.onprogress = (e) => alAvanzar(e.loaded);
    xhr.onload = () => {
      if (xhr.status < 300) return listo();
      let error: { codigo?: string; mensaje?: string } = {};
      try {
        error = JSON.parse(xhr.responseText).error;
      } catch {}
      fallo(new ErrorApi(xhr.status, error.codigo ?? 'error', error.mensaje ?? 'El servidor no aceptó el archivo.'));
    };
    xhr.onerror = xhr.ontimeout = () => fallo(SIN_CONEXION());
    xhr.onabort = () => fallo(new DOMException('Cancelada', 'AbortError'));
    xhr.onloadend = () => senal.removeEventListener('abort', cancelar);
    senal.addEventListener('abort', cancelar);
    xhr.send(trozo);
  });
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Repite la parte cuando el problema es la conexión o el servidor, con esperas cada vez más largas. */
export async function subirParte(subidaId: string, numero: number, trozo: Blob, alAvanzar: (bytes: number) => void, senal: AbortSignal): Promise<void> {
  for (let intento = 0; ; intento++) {
    try {
      return await enviarParte(`/subidas/${subidaId}/partes/${numero}`, trozo, alAvanzar, senal);
    } catch (error) {
      const pasajero = error instanceof ErrorApi && (error.estado === 0 || error.estado === 429 || error.estado >= 500);
      if (!pasajero || intento >= 7 || senal.aborted) throw error;
      alAvanzar(0);
      await esperar(Math.min(30_000, 1000 * 2 ** intento));
    }
  }
}

/**
 * Sube un archivo por partes, dos a la vez. Si la página se cierra a mitad de camino,
 * al elegir el mismo archivo continúa desde la última parte recibida.
 */
export async function subirArchivo(archivo: File, proposito: 'video' | 'material', alAvanzar: (fraccion: number) => void, senal: AbortSignal): Promise<string> {
  const recuerdo = `subida:${proposito}:${archivo.name}:${archivo.size}:${archivo.lastModified}`;
  let id = localStorage.getItem(recuerdo);
  let estado = id ? await pedir<{ partes: number[]; tamano_parte: number; completada: boolean }>('GET', `/subidas/${id}`, undefined, senal).catch(() => null) : null;
  if (!id || !estado) {
    const nueva = await pedir<{ id: string; tamano_parte: number }>('POST', '/subidas', { proposito, nombre: archivo.name, tipo: archivo.type || 'application/octet-stream', tamano: archivo.size }, senal);
    id = nueva.id;
    estado = { partes: [], tamano_parte: nueva.tamano_parte, completada: false };
    localStorage.setItem(recuerdo, id);
  }
  if (estado.completada) return id;

  const { tamano_parte: tamano } = estado;
  const total = Math.ceil(archivo.size / tamano);
  const enviados = new Map<number, number>();
  const trozoDe = (n: number) => archivo.slice((n - 1) * tamano, n * tamano);
  const pendientes: number[] = [];
  for (let n = 1; n <= total; n++) {
    if (estado.partes.includes(n)) enviados.set(n, trozoDe(n).size);
    else pendientes.push(n);
  }
  const informar = () => alAvanzar([...enviados.values()].reduce((a, b) => a + b, 0) / archivo.size);
  informar();

  const subidaId = id;
  const enviar = async () => {
    for (let n = pendientes.shift(); n; n = pendientes.shift()) {
      const numero = n;
      const trozo = trozoDe(numero);
      await subirParte(subidaId, numero, trozo, (b) => (enviados.set(numero, Math.min(b, trozo.size)), informar()), senal);
      enviados.set(numero, trozo.size);
      informar();
    }
  };
  // La primera parte va sola: con ella el servidor comprueba que el archivo sea del tipo correcto.
  if (pendientes[0] === 1) {
    const resto = pendientes.splice(1);
    await enviar();
    pendientes.push(...resto);
  }
  await Promise.all([enviar(), enviar()]);
  return subidaId;
}

export function olvidarSubida(archivo: File, proposito: 'video' | 'material') {
  localStorage.removeItem(`subida:${proposito}:${archivo.name}:${archivo.size}:${archivo.lastModified}`);
}
