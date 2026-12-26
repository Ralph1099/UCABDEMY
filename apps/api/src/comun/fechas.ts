import { ZONA_HORARIA } from '../config.js';

const fechaHora = new Intl.DateTimeFormat('es-VE', {
  timeZone: ZONA_HORARIA,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: 'numeric',
  minute: '2-digit',
});

/** "miércoles, 13 de enero, 3:00 p. m." en hora de Venezuela. */
export const describirFecha = (fecha: Date): string => fechaHora.format(fecha);

/** 125 -> "2:05"; 3725 -> "1:02:05" */
export function minutosYSegundos(segundos: number): string {
  const total = Math.max(0, Math.floor(segundos));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export const sumarMinutos = (fecha: Date, minutos: number) => new Date(fecha.getTime() + minutos * 60_000);
