'use client';
import clsx from 'clsx';
import { SendHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { hora } from '@/lib/fechas';
import type { MensajeDeSala } from './protocolo';

export function Chat({ mensajes, yo, alEnviar }: { mensajes: MensajeDeSala[]; yo: string; alEnviar: (texto: string) => boolean }) {
  const [texto, setTexto] = useState('');
  const lista = useRef<HTMLOListElement>(null);
  useEffect(() => {
    lista.current?.scrollTo({ top: lista.current.scrollHeight });
  }, [mensajes.length]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ol ref={lista} aria-live="polite" className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
        {mensajes.length === 0 && <li className="text-gris">Escribe aquí si no puedes hablar. El chat queda guardado con la tutoría.</li>}
        {mensajes.map((m) => (
          <li key={m.id} className={clsx('w-fit max-w-[88%] rounded-lg px-3 py-1.5', m.usuario_id === yo ? 'ml-auto bg-verde-claro' : 'bg-fondo')}>
            <p className="text-sm text-gris">
              {m.usuario_id === yo ? 'Tú' : m.nombre}, {hora(m.creado_en)}
            </p>
            <p className="break-words whitespace-pre-wrap">{m.texto}</p>
          </li>
        ))}
      </ol>
      <form
        className="flex gap-2 border-t border-linea p-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (texto.trim() && alEnviar(texto.trim())) setTexto('');
        }}
      >
        <input value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={1000} aria-label="Mensaje" placeholder="Escribe un mensaje" autoComplete="off" className="h-10 min-w-0 flex-1 rounded-md border border-gris/50 px-3" />
        <button type="submit" aria-label="Enviar" className="rounded-md bg-verde px-3 text-white hover:bg-verde-osc">
          <SendHorizontal aria-hidden className="size-5" />
        </button>
      </form>
    </div>
  );
}
