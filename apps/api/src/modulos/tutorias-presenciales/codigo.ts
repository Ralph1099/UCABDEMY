import { createHmac } from 'node:crypto';

/** El código de asistencia cambia cada minuto, para que no sirva enviarlo a quien no está en el salón. */
export const SEGUNDOS_POR_CODIGO = 60;

/** Se aceptan el código actual y los dos anteriores: entre dos y tres minutos para escribirlo o escanearlo. */
const ANTERIORES = 2;

const ventana = (momento: number) => Math.floor(momento / 1000 / SEGUNDOS_POR_CODIGO);

function deVentana(secreto: string, numero: number): string {
  const resumen = createHmac('sha256', secreto).update(`asistencia:${numero}`).digest();
  return String(resumen.readUInt32BE(0) % 1_000_000).padStart(6, '0');
}

export const codigoActual = (secreto: string, momento = Date.now()) => ({
  codigo: deVentana(secreto, ventana(momento)),
  /** Cuánto le queda. Se envía así, y no como una hora, porque el reloj del equipo que proyecta puede estar mal. */
  segundos: SEGUNDOS_POR_CODIGO - (Math.floor(momento / 1000) % SEGUNDOS_POR_CODIGO),
});

export function codigoValido(secreto: string, codigo: string, momento = Date.now()): boolean {
  const actual = ventana(momento);
  for (let i = 0; i <= ANTERIORES; i++) if (deVentana(secreto, actual - i) === codigo) return true;
  return false;
}
