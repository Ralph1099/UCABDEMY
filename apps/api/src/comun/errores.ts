/** Error con un mensaje que el usuario puede leer. Cualquier otro error se responde como 500 sin detalles. */
export class ErrorApi extends Error {
  constructor(
    readonly estado: number,
    readonly codigo: string,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

export const invalido = (mensaje: string, codigo = 'datos_invalidos') => new ErrorApi(400, codigo, mensaje);
export const sinSesion = () => new ErrorApi(401, 'sin_sesion', 'Inicia sesión para continuar.');
export const prohibido = (mensaje = 'No tienes permiso para hacer esto.') => new ErrorApi(403, 'prohibido', mensaje);
export const noEncontrado = (mensaje = 'No encontramos lo que buscas.') => new ErrorApi(404, 'no_encontrado', mensaje);
export const conflicto = (mensaje: string, codigo = 'conflicto') => new ErrorApi(409, codigo, mensaje);
export const demasiado = (mensaje: string) => new ErrorApi(429, 'limite_alcanzado', mensaje);

/** Devuelve el valor o responde 404 si no existe. */
export function exigir<T>(valor: T | null | undefined, mensaje?: string): T {
  if (valor === null || valor === undefined) throw noEncontrado(mensaje);
  return valor;
}
