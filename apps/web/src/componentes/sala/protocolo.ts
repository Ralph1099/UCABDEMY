import type { ExcalidrawElement } from '@/lib/excalidraw';

/** Mensajes que cruzan la sala por WebSocket. El servidor está en apps/api/src/modulos/tutorias-en-linea/sala.ts */

export interface Participante {
  id: string;
  usuario_id: string;
  nombre: string;
  apellido: string;
  tiene_foto: boolean;
  es_tutor: boolean;
  microfono: boolean;
  camara: boolean;
  mano: boolean;
  ahorro: boolean;
}

export interface MensajeDeSala {
  id: number;
  usuario_id: string;
  nombre: string;
  texto: string;
  creado_en: string;
}

export type Senal = { descripcion: RTCSessionDescriptionInit } | { candidato: RTCIceCandidateInit } | { reiniciar: true };

export type DelServidor =
  | { tipo: 'bienvenida'; yo: string; participantes: Participante[]; elementos: ExcalidrawElement[]; archivos: string[]; mensajes: MensajeDeSala[]; hielo: RTCIceServer[]; grabando: boolean }
  | { tipo: 'entra' | 'estado'; participante: Participante }
  | { tipo: 'sale'; id: string }
  | { tipo: 'senal'; de: string; datos: Senal }
  | { tipo: 'pizarra'; elementos: ExcalidrawElement[] }
  | { tipo: 'archivo'; id: string }
  | { tipo: 'puntero'; id: string; x: number; y: number; laser: boolean }
  | { tipo: 'mensaje'; mensaje: MensajeDeSala }
  | { tipo: 'grabacion'; activa: boolean }
  | { tipo: 'fin' };

export type AlServidor =
  | { tipo: 'senal'; para: string; datos: Senal }
  | { tipo: 'estado'; microfono?: boolean; camara?: boolean; mano?: boolean; ahorro?: boolean }
  | { tipo: 'pizarra'; elementos: readonly ExcalidrawElement[] }
  | { tipo: 'puntero'; x: number; y: number; laser: boolean }
  | { tipo: 'mensaje'; texto: string }
  | { tipo: 'terminar' };

/** Motivos por los que el servidor cierra la conexión y no tiene sentido reintentar. */
export const CIERRES: Record<number, string> = {
  4401: 'Tu sesión venció. Vuelve a entrar con tu correo.',
  4403: 'No estás inscrito en esta tutoría. Reserva tu cupo para poder entrar.',
  4409: 'Entraste a esta sala desde otra pestaña o dispositivo.',
  4410: 'La tutoría terminó.',
  4425: 'La sala todavía no está abierta. Los estudiantes pueden entrar quince minutos antes de la hora.',
};
