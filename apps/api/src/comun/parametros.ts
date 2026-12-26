import { bd, sql } from './bd.js';

/** Parámetros que la administración puede cambiar sin tocar el código. */
export interface Parametros {
  nota_minima_tutor: number;
  preguntas_diarias: number;
  encuesta_sus_abierta: boolean;
  cupo_maximo_en_linea: number;
  espacio_por_persona_gb: number;
}

export async function leerParametros(): Promise<Parametros> {
  const filas = await bd.filas<{ clave: string; valor: unknown }>(sql`SELECT clave, valor FROM parametros`);
  return Object.fromEntries(filas.map((f) => [f.clave, f.valor])) as unknown as Parametros;
}
