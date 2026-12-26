'use client';
import { useEffect, useState } from 'react';

/** La hora actual, que se refresca sola. Permite habilitar "Entrar a la sala" sin recargar la página. */
export function useAhora(cadaMs = 15_000): number {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), cadaMs);
    return () => clearInterval(t);
  }, [cadaMs]);
  return ahora;
}

/** Minutos antes de la hora en que se abre la sala y se puede registrar la asistencia. */
export const MINUTOS_ANTES = 15;
export const abreEn = (inicio: string) => new Date(inicio).getTime() - MINUTOS_ANTES * 60_000;
