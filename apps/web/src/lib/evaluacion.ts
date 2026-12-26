import { numero } from './textos';
import type { Fuente } from './tipos';

/** Metas del trabajo de grado para dar por validada la plataforma. */
export const METAS = { sus: 70, exactitud: 80, preguntas: 50, estudiantes: 30, tutores: 5, videos: 20 } as const;

export type Dictamen = 'correcta' | 'incompleta' | 'incorrecta';
export const DICTAMENES: readonly (readonly [Dictamen, string])[] = [
  ['correcta', 'Correcta'],
  ['incompleta', 'Incompleta'],
  ['incorrecta', 'Incorrecta'],
];

export type Proveedor = 'anthropic' | 'abierto';
export const PROVEEDORES: Record<Proveedor, string> = { anthropic: 'API comercial', abierto: 'Modelo abierto' };

/** Una pasada del conjunto de preguntas por un modelo. */
export interface Ronda {
  id: number;
  proveedor: Proveedor;
  modelo: string;
  total: number;
  iniciada_en: string;
  terminada_en: string | null;
  error: string | null;
  respondidas: number;
  calificadas: number;
  correctas: number;
  incompletas: number;
  incorrectas: number;
  milisegundos: number | null;
  costo_usd: number | null;
}
export interface Rondas {
  proveedores: { nombre: Proveedor; modelo: string }[];
  rondas: Ronda[];
}
export interface PreguntaDePrueba {
  id: number;
  materia_id: number;
  materia: string;
  pregunta: string;
  respuesta_esperada: string;
  revisada_en: string | null;
  revisada_por: string | null;
}
export interface Resultado {
  id: number;
  materia_id: number;
  materia: string;
  pregunta: string;
  respuesta_esperada: string;
  pregunta_revisada: boolean;
  respuesta: string;
  tipo: 'respuesta' | 'fragmentos' | 'sin_resultados';
  fuentes: Fuente[];
  milisegundos: number;
  costo_usd: number;
  calificacion: Dictamen | null;
  calificada_por: string | null;
}

/** Una respuesta de las conversaciones guardadas con autorización. */
export interface RespuestaGuardada {
  id: number;
  materia: string | null;
  pregunta: string;
  respuesta: string;
  fuentes: Fuente[];
  creado_en: string;
  calificacion: Dictamen | null;
  calificada_por: string | null;
}
export interface Guardadas {
  respuestas: RespuestaGuardada[];
  totales: { guardadas: number; calificadas: number; correctas: number };
}

export const segundos = (ms: number | null) => (ms === null ? '–' : `${numero(ms / 1000, 1)}\u00a0s`);
export const dolares = (usd: number | null) => (usd === null ? '–' : `US$\u00a0${numero(usd, usd > 0 && usd < 0.1 ? 4 : 2)}`);
