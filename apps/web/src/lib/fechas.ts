import { agrupar } from './textos';

/** Todo se muestra en hora de Venezuela, aunque el teléfono tenga otra zona configurada. */
const ZONA = 'America/Caracas';
const formato = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-VE', { timeZone: ZONA, ...o });
const aFecha = (f: string | Date) => (typeof f === 'string' ? new Date(f) : f);

const fDiaLargo = formato({ weekday: 'long', day: 'numeric', month: 'long' });
const fDiaCorto = formato({ weekday: 'short', day: 'numeric', month: 'short' });
const fFecha = formato({ day: 'numeric', month: 'short', year: 'numeric' });
const fHora = formato({ hour: 'numeric', minute: '2-digit' });
const fClave = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA });

const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const diaLargo = (f: string | Date) => mayuscula(fDiaLargo.format(aFecha(f)));
export const diaCorto = (f: string | Date) => mayuscula(fDiaCorto.format(aFecha(f)));
export const fecha = (f: string | Date) => fFecha.format(aFecha(f));
export const hora = (f: string | Date) => fHora.format(aFecha(f)).replace(/\s/g, '\u00a0');
export const rangoDeHoras = (inicio: string, fin: string) => `${hora(inicio)} a ${hora(fin)}`;

/** Día en formato 2026-12-24, para comparar y para los campos de fecha. */
export const claveDeDia = (f: string | Date = new Date()) => fClave.format(aFecha(f));
export const sumarDias = (dias: number, desde = new Date()) => new Date(desde.getTime() + dias * 86_400_000);

/** Junta los elementos de cada día, en el orden en que vienen. */
export const porDia = <T extends { inicio: string }>(lista: T[]) => agrupar(lista, (x) => claveDeDia(x.inicio));

/** "Hoy", "Mañana" o el día completo. */
export function diaCercano(f: string | Date): string {
  const clave = claveDeDia(f);
  if (clave === claveDeDia()) return 'Hoy';
  if (clave === claveDeDia(sumarDias(1))) return 'Mañana';
  return diaLargo(f);
}

/** Une los campos de fecha y hora de un formulario en una fecha con la zona de Venezuela. */
export const aIso = (dia: string, horas: string) => new Date(`${dia}T${horas}:00-04:00`).toISOString();
export const horaDeCampo = (f: string) => new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' }).format(new Date(f));

const relativo = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
export function hace(f: string | Date): string {
  const segundos = (aFecha(f).getTime() - Date.now()) / 1000;
  const abs = Math.abs(segundos);
  if (abs < 60) return 'hace un momento';
  for (const [unidad, tamano, limite] of [['minute', 60, 3600], ['hour', 3600, 86_400], ['day', 86_400, 604_800], ['week', 604_800, 2_629_800], ['month', 2_629_800, 31_557_600]] as const) {
    if (abs < limite) return relativo.format(Math.round(segundos / tamano), unidad);
  }
  return relativo.format(Math.round(segundos / 31_557_600), 'year');
}

/** 81 → "1:21"; 3725 → "1:02:05" */
export function reloj(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos));
  const [h, m, r] = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
