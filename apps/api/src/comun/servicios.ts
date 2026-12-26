import type { ProveedorLenguaje } from '../modulos/asistente/lenguaje.js';
import type { Almacen } from './almacen.js';
import type { Cola } from './cola.js';
import type { Vectorizador } from './vectores.js';

/** Servicios externos que usa la lógica. Las pruebas los reemplazan por versiones en memoria. */
export interface Servicios {
  almacen: Almacen;
  cola: Cola;
  vectores: Vectorizador;
  lenguaje: ProveedorLenguaje | null;
}

export const servicios = {} as Servicios;

export function configurarServicios(nuevos: Partial<Servicios>) {
  Object.assign(servicios, nuevos);
}
