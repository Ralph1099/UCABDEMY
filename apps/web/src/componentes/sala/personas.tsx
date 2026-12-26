'use client';
import clsx from 'clsx';
import { Hand, MicOff } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { nombreCompleto } from '@/lib/textos';
import { Avatar } from '../ui';
import type { EstadoDeSala } from './sala-en-vivo';

/** Reproduce un flujo de la llamada en un elemento de audio o video. */
function useFlujo<T extends HTMLMediaElement>(flujo: MediaStream | null) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const e = ref.current;
    if (!e || e.srcObject === flujo) return;
    e.srcObject = flujo;
    if (flujo) e.play().catch(() => {});
  }, [flujo]);
  return ref;
}

/** La voz de cada persona va aparte del recuadro, para que se oiga aunque el recuadro no esté a la vista. */
const Voz = ({ flujo }: { flujo: MediaStream }) => <audio ref={useFlujo<HTMLAudioElement>(flujo)} autoPlay />;
export const Voces = ({ enlaces }: { enlaces: EstadoDeSala['enlaces'] }) => [...enlaces].map(([id, { flujo }]) => <Voz key={id} flujo={flujo} />);

interface Recuadro {
  persona: { id: string; nombre: string; apellido: string; tiene_foto?: boolean };
  etiqueta?: string;
  flujo: MediaStream | null;
  espejo?: boolean;
  microfono: boolean;
  mano: boolean;
  habla: boolean;
  conectando?: boolean;
  grande?: boolean;
}

function Persona({ persona, etiqueta, flujo, espejo, microfono, mano, habla, conectando, grande }: Recuadro) {
  const video = useFlujo<HTMLVideoElement>(flujo);
  return (
    <li className={clsx('relative aspect-video overflow-hidden rounded-md bg-verde-osc text-white ring-3', habla ? 'ring-amarillo' : 'ring-transparent', grande ? 'col-span-2' : '')}>
      {flujo ? (
        <video ref={video} autoPlay playsInline muted className={clsx('size-full object-cover', espejo && '-scale-x-100')} />
      ) : (
        <span className="flex size-full items-center justify-center pb-4">
          <Avatar persona={persona} tamano={grande ? 'size-16 text-2xl' : 'size-11'} />
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-tinta/65 px-1.5 py-0.5 text-sm leading-tight">
        <span className="min-w-0 flex-1 truncate">{etiqueta ?? nombreCompleto(persona)}</span>
        {conectando && <span className="shrink-0 text-amarillo">conectando</span>}
        {!microfono && <MicOff aria-label="Micrófono apagado" className="size-3.5 shrink-0" />}
      </span>
      {mano && (
        <span className="absolute top-1 right-1 rounded bg-amarillo p-1 text-tinta">
          <Hand aria-label="Pide la palabra" className="size-4" />
        </span>
      )}
    </li>
  );
}

export function Personas({ e, yo, soyTutor, className }: { e: EstadoDeSala; yo: Recuadro['persona']; soyTutor: boolean; className?: string }) {
  const miVideo = useMemo(() => (e.camara ? new MediaStream([e.camara]) : null), [e.camara]);
  const propia = <Persona key="yo" persona={yo} etiqueta="Tú" espejo flujo={miVideo} microfono={e.microfono} mano={e.mano} habla={false} grande={soyTutor && e.participantes.length === 0} />;
  // El tutor va primero; después, quienes piden la palabra.
  const otros = [...e.participantes].sort((a, b) => Number(b.es_tutor) - Number(a.es_tutor) || Number(b.mano) - Number(a.mano));
  return (
    <ul className={className}>
      {otros.map((p) => {
        const enlace = e.enlaces.get(p.id);
        return (
          <Persona
            key={p.id}
            persona={{ ...p, id: p.usuario_id }}
            etiqueta={p.es_tutor ? `${p.nombre} (tutor)` : undefined}
            flujo={p.camara && !e.ahorro && enlace ? enlace.flujo : null}
            microfono={p.microfono}
            mano={p.mano}
            habla={e.hablando.has(p.id) && p.microfono}
            conectando={enlace?.estado !== 'connected'}
            grande={p.es_tutor || otros.length === 1}
          />
        );
      })}
      {propia}
    </ul>
  );
}
