'use client';
import { type FormEvent, useCallback, useState } from 'react';
import { ErrorApi } from './api';

/** Estado de un formulario o botón que habla con la API: si está enviando y qué error hay que mostrar. */
export function useEnvio() {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<ErrorApi | null>(null);

  const enviar = useCallback(async (accion: () => Promise<unknown>) => {
    setEnviando(true);
    setError(null);
    try {
      await accion();
    } catch (e) {
      if (!(e instanceof ErrorApi)) console.error(e);
      setError(e instanceof ErrorApi ? e : new ErrorApi(0, 'error', 'Algo falló en la página. Recárgala e intenta de nuevo.'));
    } finally {
      setEnviando(false);
    }
  }, []);

  return { enviando, error, enviar, setError, campo: (nombre: string) => error?.campos[nombre] };
}

/** Valores de un formulario como textos. */
export function valoresDe(evento: FormEvent<HTMLFormElement>): Record<string, string> {
  evento.preventDefault();
  return Object.fromEntries([...new FormData(evento.currentTarget)].map(([k, v]) => [k, String(v).trim()]));
}
