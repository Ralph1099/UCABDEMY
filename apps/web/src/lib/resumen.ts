'use client';
import { useDatos } from './api';

/** Lo que muestra el panel de administración al entrar. */
export interface Resumen {
  cifras: {
    usuarios: number;
    activos_semana: number;
    estudiantes: number;
    tutores: number;
    videos: number;
    segundos_video: number;
    documentos: number;
    tutorias_dadas: number;
    tutorias_proximas: number;
    asistencias: number;
  };
  pendientes: { solicitudes_tutor: number; denuncias: number; reportes_asistente: number; solicitudes_tutoria: number };
  semanas: { semana: string; usuarios: number; videos_vistos: number; preguntas: number; asistencias: number }[];
  asistente: { preguntas: number; costo_usd: number; milisegundos: number | null; sin_resultados: number; proveedor: string | null; modelo: string | null };
}

export const useResumen = () => useDatos<Resumen>('/admin/resumen');
