'use client';
import { CircleCheck, CircleX } from 'lucide-react';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { mutate, SWRConfig } from 'swr';
import type { ErrorApi } from '@/lib/api';

type Avisar = (texto: string, tipo?: 'bien' | 'error') => void;
const Contexto = createContext<Avisar>(() => {});
/** Muestra un aviso breve al pie de la pantalla: "Guardado", "Te inscribiste". */
export const useAvisar = () => useContext(Contexto);

declare global {
  interface Window {
    paginaLista?: boolean;
    formularioEnEspera?: HTMLFormElement;
  }
}

let siguiente = 0;

export function Proveedores({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<{ id: number; texto: string; tipo: 'bien' | 'error' }[]>([]);
  const avisar = useCallback<Avisar>((texto, tipo = 'bien') => {
    const id = ++siguiente;
    setAvisos((a) => [...a.slice(-2), { id, texto, tipo }]);
    setTimeout(() => setAvisos((a) => a.filter((x) => x.id !== id)), 5000);
  }, []);

  useEffect(() => {
    window.paginaLista = true;
    window.formularioEnEspera?.requestSubmit();
  }, []);

  return (
    <SWRConfig
      value={{
        shouldRetryOnError: (e: ErrorApi) => e.estado === 0 || e.estado >= 500,
        errorRetryCount: 4,
        // Si la sesión venció, la página que esté abierta lleva a iniciar sesión.
        onError: (e: ErrorApi, clave) => {
          if (e.estado === 401 && clave !== '/sesion') mutate('/sesion', { usuario: null }, { revalidate: false });
        },
      }}
    >
      <Contexto value={avisar}>
        {children}
        <div role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-3 lg:bottom-6">
          {avisos.map((a) => (
            <div key={a.id} className="flex items-center gap-2 rounded-md bg-tinta px-4 py-3 text-white shadow-lg">
              {a.tipo === 'bien' ? <CircleCheck aria-hidden className="size-5 text-amarillo" /> : <CircleX aria-hidden className="size-5 text-[#ff9d94]" />}
              {a.texto}
            </div>
          ))}
        </div>
      </Contexto>
    </SWRConfig>
  );
}
