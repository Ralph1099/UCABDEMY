import { errorDe, ErrorApi, SIN_CONEXION } from './api';
import type { Fuente } from './tipos';

export type Modo = 'pista' | 'ampliar';
export type TipoDeRespuesta = 'respuesta' | 'fragmentos' | 'sin_resultados';

export interface Pregunta {
  pregunta: string;
  modo: Modo;
  materia_id: number | null;
  conversacion_id: string | null;
  historial: { rol: 'estudiante' | 'asistente'; contenido: string }[];
}
export interface FinDeRespuesta {
  tipo: TipoDeRespuesta;
  texto: string;
  fuentes: Fuente[];
  conversacion_id: string | null;
  restantes: number;
}

/** Envía una pregunta y va entregando el texto a medida que se escribe (server-sent events). */
export async function preguntar(cuerpo: Pregunta, alEscribir: (trozo: string) => void, senal: AbortSignal): Promise<FinDeRespuesta> {
  let respuesta: Response;
  try {
    respuesta = await fetch('/api/asistente/preguntas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo), signal: senal });
  } catch (error) {
    if (senal.aborted) throw error;
    throw SIN_CONEXION();
  }
  if (!respuesta.ok || !respuesta.body) throw await errorDe(respuesta);

  const lector = respuesta.body.pipeThrough(new TextDecoderStream()).getReader();
  let pendiente = '';
  for (;;) {
    const { done, value } = await lector.read().catch((error: unknown) => {
      if (senal.aborted) throw error;
      throw SIN_CONEXION();
    });
    if (done) throw new ErrorApi(0, 'interrumpida', 'La respuesta se interrumpió. Intenta de nuevo.');
    const eventos = (pendiente + value).split('\n\n');
    pendiente = eventos.pop()!;
    for (const evento of eventos) {
      const nombre = /^event: (.*)$/m.exec(evento)?.[1];
      const datos = JSON.parse(/^data: (.*)$/m.exec(evento)?.[1] ?? 'null') as { trozo: string } & FinDeRespuesta & { mensaje: string };
      if (nombre === 'texto') alEscribir(datos.trozo);
      if (nombre === 'fin') return datos;
      if (nombre === 'error') throw new ErrorApi(0, 'interrumpida', datos.mensaje);
    }
  }
}

/** Dirección del minuto o la página de donde salió un fragmento. */
export const enlaceDeFuente = (f: Fuente) =>
  f.tipo === 'video' ? `/videos/${f.contenido_id}?t=${Math.floor(f.inicio_s ?? 0)}` : `/api/materiales/${f.contenido_id}/archivo${f.pagina ? `#page=${f.pagina}` : ''}`;
