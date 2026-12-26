import useSWR, { type SWRConfiguration } from 'swr';

/** Error que devuelve la API, con el mensaje listo para mostrar y los campos que hay que corregir. */
export class ErrorApi extends Error {
  constructor(
    readonly estado: number,
    readonly codigo: string,
    mensaje: string,
    readonly campos: Record<string, string> = {},
  ) {
    super(mensaje);
  }
}

type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export async function errorDe(respuesta: Response): Promise<ErrorApi> {
  const { error } = (await respuesta.json().catch(() => ({}))) as { error?: { codigo: string; mensaje: string; campos?: Record<string, string> } };
  return new ErrorApi(respuesta.status, error?.codigo ?? 'error', error?.mensaje ?? 'El servidor no está respondiendo. Intenta de nuevo en un momento.', error?.campos);
}

export const SIN_CONEXION = () => new ErrorApi(0, 'sin_conexion', 'No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.');

export async function pedir<T = void>(metodo: Metodo, ruta: string, cuerpo?: unknown, senal?: AbortSignal): Promise<T> {
  const binario = cuerpo instanceof Blob;
  let respuesta: Response;
  try {
    respuesta = await fetch(`/api${ruta}`, {
      method: metodo,
      ...(cuerpo === undefined ? {} : { body: binario ? cuerpo : JSON.stringify(cuerpo), headers: { 'content-type': binario ? cuerpo.type || 'application/octet-stream' : 'application/json' } }),
      ...(senal ? { signal: senal } : {}),
    });
  } catch (error) {
    if (senal?.aborted) throw error;
    throw SIN_CONEXION();
  }
  if (!respuesta.ok) throw await errorDe(respuesta);
  return respuesta.status === 204 ? (undefined as T) : ((await respuesta.json()) as T);
}

/** Lee datos de la API y los mantiene al día al volver a la pestaña. Con ruta nula no pide nada. */
export const useDatos = <T>(ruta: string | null, opciones?: SWRConfiguration<T, ErrorApi>) => useSWR<T, ErrorApi>(ruta, (r: string) => pedir<T>('GET', r), opciones);

/** Arma "?a=1&b=2" sin los valores vacíos. */
export function consulta(datos: Record<string, string | number | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(datos)) if (v !== null && v !== undefined && v !== '') q.set(k, String(v));
  const texto = q.toString();
  return texto ? `?${texto}` : '';
}
