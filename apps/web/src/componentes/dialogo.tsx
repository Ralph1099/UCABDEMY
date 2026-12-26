'use client';
import { X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { useEnvio } from '@/lib/envio';
import { Boton, NotaDeError } from './ui';

/** Ventana sobre la página. Usa <dialog>, que ya atrapa el foco y se cierra con Escape. */
export function Dialogo({ titulo, alCerrar, children, ancho = 'max-w-lg' }: { titulo: string; alCerrar: () => void; children: ReactNode; ancho?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        alCerrar();
      }}
      onMouseDown={(e) => e.target === e.currentTarget && alCerrar()}
      className={`m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-lg bg-white p-0 text-tinta shadow-xl ${ancho}`}
    >
      <div className="p-5">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id={id} className="text-xl">{titulo}</h2>
          <button type="button" onClick={alCerrar} aria-label="Cerrar" className="-mt-1 -mr-1 rounded p-1.5 text-gris hover:bg-fondo">
            <X aria-hidden className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** Pide confirmación antes de algo que no se puede deshacer. */
export function Confirmar({ titulo, children, accion, peligro, alConfirmar, alCerrar }: { titulo: string; children?: ReactNode; accion: string; peligro?: boolean; alConfirmar: () => Promise<unknown>; alCerrar: () => void }) {
  const { enviando, error, enviar } = useEnvio();
  return (
    <Dialogo titulo={titulo} alCerrar={alCerrar}>
      <div className="space-y-4">
        {children}
        <NotaDeError error={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>
            Volver
          </Boton>
          <Boton
            variante={peligro ? 'peligro' : 'principal'}
            cargando={enviando}
            onClick={() =>
              enviar(async () => {
                await alConfirmar();
                alCerrar();
              })
            }
          >
            {accion}
          </Boton>
        </div>
      </div>
    </Dialogo>
  );
}
