/**
 * Estado de la pizarra compartida. Los elementos son los de Excalidraw: cada cambio sube su
 * "version" y trae un "versionNonce" al azar para desempatar. Con esas dos cifras, todos los
 * navegadores y el servidor llegan al mismo resultado aunque los mensajes lleguen desordenados.
 */
export interface Elemento {
  id: string;
  type: string;
  version: number;
  versionNonce: number;
  isDeleted?: boolean;
  fileId?: string | null;
  [campo: string]: unknown;
}

const MAXIMO_ELEMENTOS = 20_000;

/** Los elementos que incrustan páginas externas no se aceptan. */
const PROHIBIDOS = new Set(['iframe', 'embeddable', 'magicframe']);

const esElemento = (e: unknown): e is Elemento => {
  const x = e as Elemento | null;
  return (
    typeof x === 'object' && x !== null && typeof x.id === 'string' && x.id.length <= 60 && typeof x.type === 'string' &&
    Number.isFinite(x.version) && Number.isFinite(x.versionNonce) && !PROHIBIDOS.has(x.type)
  );
};

/** El cambio gana si es más nuevo; con la misma versión gana el versionNonce menor, igual que en Excalidraw. */
export const esMasReciente = (nuevo: Elemento, actual: Elemento | undefined) =>
  !actual || nuevo.version > actual.version || (nuevo.version === actual.version && nuevo.versionNonce < actual.versionNonce);

export class Pizarra {
  private readonly elementos = new Map<string, Elemento>();

  constructor(iniciales: unknown[] = []) {
    this.aplicar(iniciales);
  }

  /** Incorpora los cambios y devuelve solo los que modificaron algo, que son los que hay que reenviar. */
  aplicar(cambios: unknown): Elemento[] {
    if (!Array.isArray(cambios)) return [];
    const aceptados: Elemento[] = [];
    for (const e of cambios) {
      if (!esElemento(e)) continue;
      const actual = this.elementos.get(e.id);
      if (!actual && this.elementos.size >= MAXIMO_ELEMENTOS) continue;
      if (!esMasReciente(e, actual)) continue;
      this.elementos.set(e.id, e);
      aceptados.push(e);
    }
    return aceptados;
  }

  /** Todos los elementos en orden de dibujo, incluidos los borrados: así quien se reconecta no los revive. */
  todos(): Elemento[] {
    return [...this.elementos.values()].sort((a, b) => comparar(a.index, b.index));
  }

  visibles(): Elemento[] {
    return this.todos().filter((e) => !e.isDeleted);
  }
}

const comparar = (a: unknown, b: unknown) => (typeof a === 'string' && typeof b === 'string' ? (a < b ? -1 : a > b ? 1 : 0) : 0);
