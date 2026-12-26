import { buscarFragmentos, type FragmentoEncontrado, puedeServir, seParece } from '../../comun/fragmentos.js';
import { servicios } from '../../comun/servicios.js';
import { AMPLIAR, armarTurnos, INSTRUCCIONES, type Modo, SIN_RESPALDO } from './instrucciones.js';
import { ProveedorNoDisponible, type ProveedorLenguaje, RespuestaRechazada, type Turno, type Uso } from './lenguaje.js';

const FRAGMENTOS_POR_PREGUNTA = 6;

export interface Fuente {
  n: number;
  tipo: 'video' | 'material';
  contenido_id: string;
  titulo: string;
  materia: string;
  inicio_s: number | null;
  pagina: number | null;
  extracto: string;
}

export interface Respuesta {
  /** respuesta: la redactó el modelo. fragmentos: el modelo no está y se muestran los pasajes. sin_resultados: nada relacionado. */
  tipo: 'respuesta' | 'fragmentos' | 'sin_resultados';
  texto: string;
  fuentes: Fuente[];
  uso: Uso | null;
  /** El modelo está configurado pero no respondió. La evaluación se detiene en vez de anotar un resultado falso. */
  modeloCaido?: boolean;
}

export const TEXTO_SIN_RESULTADOS =
  'No encontré nada sobre eso en los videos y documentos de la plataforma, así que prefiero no inventar una respuesta. Puedes preguntarlo con otras palabras o pedir una tutoría para verlo con alguien.';
const TEXTO_FRAGMENTOS = 'Ahora mismo no puedo redactar una respuesta, pero estos son los pasajes que más se relacionan con tu pregunta.';
const TEXTO_RECHAZO = 'No puedo ayudarte con esa pregunta. Si es de una de tus materias, prueba a escribirla de otra forma o consúltala en una tutoría.';

async function recuperar(texto: string, materiaId: number | null | undefined): Promise<FragmentoEncontrado[]> {
  const vector = await servicios.vectores.pregunta(texto);
  const candidatos = await buscarFragmentos({ texto, vector, materiaId, limite: 12 });
  return candidatos.filter(puedeServir).slice(0, FRAGMENTOS_POR_PREGUNTA);
}

/** Una pregunta de seguimiento ("¿y si es negativo?") no se entiende sola: si así no aparece nada claro, se busca también junto con la anterior. */
async function recuperarEnConversacion(pregunta: string, historial: Turno[], materiaId: number | null | undefined): Promise<FragmentoEncontrado[]> {
  const solos = await recuperar(pregunta, materiaId);
  const anterior = historial.findLast((t) => t.rol === 'estudiante' && t.contenido !== AMPLIAR)?.contenido;
  if (!anterior || anterior === pregunta || solos.some(seParece)) return solos;
  const juntos = await recuperar(`${anterior}\n${pregunta}`, materiaId);
  return [...solos, ...juntos.filter((f) => !solos.some((s) => s.id === f.id))].slice(0, FRAGMENTOS_POR_PREGUNTA);
}

const aFuente = (f: FragmentoEncontrado, i: number): Fuente => ({
  n: i + 1,
  tipo: f.tipo,
  contenido_id: f.contenido_id,
  titulo: f.titulo,
  materia: f.materia,
  inicio_s: f.inicio_s,
  pagina: f.pagina,
  extracto: f.texto.length > 320 ? `${f.texto.slice(0, 320).trimEnd()}…` : f.texto,
});

/** Busca, consulta al modelo y arma la respuesta con sus fuentes. `alEscribir` recibe el texto a medida que llega. */
export async function responder(p: {
  pregunta: string;
  historial?: Turno[];
  materiaId?: number | null | undefined;
  modo: Modo;
  lenguaje: ProveedorLenguaje | null;
  alEscribir?: (trozo: string) => void;
  senal?: AbortSignal;
}): Promise<Respuesta> {
  const historial = p.historial ?? [];
  // Sin modelo, cada pregunta va por su cuenta: nadie revisaría si los pasajes de la anterior siguen viniendo al caso.
  const fragmentos = p.lenguaje ? await recuperarEnConversacion(p.pregunta, historial, p.materiaId) : await recuperar(p.pregunta, p.materiaId);
  const sinResultados: Respuesta = { tipo: 'sin_resultados', texto: TEXTO_SIN_RESULTADOS, fuentes: [], uso: null };
  if (fragmentos.length === 0) return sinResultados;
  const fuentes = fragmentos.map(aFuente);
  const pasajes = fragmentos.filter(seParece).slice(0, 3).map(aFuente);
  const soloFragmentos: Respuesta = pasajes.length > 0 ? { tipo: 'fragmentos', texto: TEXTO_FRAGMENTOS, fuentes: pasajes, uso: null } : sinResultados;
  if (!p.lenguaje) return soloFragmentos;

  // Se retiene el comienzo hasta saber si el modelo va a responder o a decir que no tiene respaldo.
  let retenido: string | null = '';
  const alEscribir = (trozo: string) => {
    if (retenido === null) return p.alEscribir?.(trozo);
    retenido += trozo;
    if (retenido.length < SIN_RESPALDO.length && SIN_RESPALDO.startsWith(retenido.trimStart())) return;
    if (retenido.trimStart().startsWith(SIN_RESPALDO)) return;
    p.alEscribir?.(retenido);
    retenido = null;
  };

  try {
    const { texto, uso } = await p.lenguaje.generar({
      instrucciones: INSTRUCCIONES,
      turnos: armarTurnos({ pregunta: p.pregunta, historial, fragmentos, modo: p.modo }),
      alEscribir,
      senal: p.senal,
    });
    if (!texto.trim() || texto.includes(SIN_RESPALDO)) return { ...sinResultados, uso };
    return { tipo: 'respuesta', texto: texto.trim(), fuentes: fuentesCitadas(texto, fuentes), uso };
  } catch (error) {
    if (error instanceof RespuestaRechazada) return { tipo: 'sin_resultados', texto: TEXTO_RECHAZO, fuentes: [], uso: null };
    if (error instanceof ProveedorNoDisponible) {
      console.error('Asistente:', error.message);
      return { ...soloFragmentos, modeloCaido: true };
    }
    throw error;
  }
}

/** Fuentes que la respuesta menciona. Si el modelo olvidó citar, se muestran las tres más cercanas. */
export function fuentesCitadas(texto: string, fuentes: Fuente[]): Fuente[] {
  const citadas = new Set([...texto.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])));
  const usadas = fuentes.filter((f) => citadas.has(f.n));
  return usadas.length > 0 ? usadas : fuentes.slice(0, 3);
}
