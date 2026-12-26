'use client';
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { reloj } from '@/lib/fechas';
import { peso } from '@/lib/textos';
import type { Video } from '@/lib/tipos';

export interface ControlDeVideo {
  irA: (segundo: number) => void;
}

const NOMBRES = { '720p': 'Alta (720p)', '360p': 'Ligera (360p)', audio: 'Solo audio' } as const;
type Calidad = keyof typeof NOMBRES;

/** Con una conexión lenta o con ahorro de datos empieza en la versión ligera, salvo que la persona ya haya elegido otra. */
function calidadInicial(video: Video): Calidad {
  const hay = (c: string | null): c is Calidad => video.calidades.some((x) => x.calidad === c);
  const guardada = localStorage.getItem('calidad');
  if (hay(guardada)) return guardada;
  const red = (navigator as { connection?: { saveData?: boolean; effectiveType?: string; downlink?: number } }).connection;
  const lenta = red?.saveData || /2g|3g/.test(red?.effectiveType ?? '') || (red?.downlink ?? 10) < 2 || innerWidth < 640;
  return !lenta && hay('720p') ? '720p' : '360p';
}

export function Reproductor({ video, inicio, ref, alTiempo }: { video: Video; inicio: number; ref: Ref<ControlDeVideo>; alTiempo: (segundo: number) => void }) {
  const elemento = useRef<HTMLVideoElement>(null);
  const [calidad, setCalidad] = useState<Calidad>(() => calidadInicial(video));
  const [fallo, setFallo] = useState(false);
  // Al cambiar de calidad se carga otro archivo: hay que volver al mismo segundo.
  const retomar = useRef({ segundo: inicio, sonando: false });
  const guardado = useRef(0);

  const guardar = (final = false) => {
    const v = elemento.current;
    if (!v || !v.duration || v.currentTime < 3) return;
    guardado.current = v.currentTime;
    fetch(`/api/videos/${video.id}/avance`, {
      method: 'PUT',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ segundo: v.currentTime, completado: final || v.currentTime / v.duration > 0.92 }),
    }).catch(() => {});
  };
  const guardarRef = useRef(guardar);
  useEffect(() => {
    guardarRef.current = guardar;
  });
  useEffect(() => {
    const alSalir = () => guardarRef.current();
    window.addEventListener('pagehide', alSalir);
    return () => {
      window.removeEventListener('pagehide', alSalir);
      alSalir();
    };
  }, []);

  useImperativeHandle(ref, () => ({
    irA: (segundo) => {
      const v = elemento.current;
      if (!v) return;
      v.currentTime = segundo;
      v.play().catch(() => {});
      if (v.getBoundingClientRect().top < 0) v.scrollIntoView({ block: 'start' });
    },
  }));

  return (
    <div>
      <div className="aspect-video overflow-hidden rounded-lg bg-black">
        <video
          key={calidad}
          ref={elemento}
          src={`/api/videos/${video.id}/medios/${calidad}`}
          poster={video.tiene_miniatura ? `/api/videos/${video.id}/miniatura` : undefined}
          controls
          playsInline
          preload="metadata"
          className="size-full"
          aria-label={video.titulo}
          onLoadedMetadata={(e) => {
            setFallo(false);
            const v = e.currentTarget;
            if (retomar.current.segundo > 0) v.currentTime = Math.min(retomar.current.segundo, v.duration - 1);
            if (retomar.current.sonando) v.play().catch(() => {});
          }}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            alTiempo(t);
            if (Math.abs(t - guardado.current) > 10) guardar();
          }}
          onPause={() => guardar()}
          onEnded={() => guardar(true)}
          onError={() => setFallo(true)}
        >
          {video.transcripcion === 'lista' && <track kind="subtitles" srcLang="es" label="Español" src={`/api/videos/${video.id}/subtitulos.vtt`} />}
        </video>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <label className="flex items-center gap-2 text-gris">
          Calidad
          <select
            value={calidad}
            className="h-9 rounded-md border border-gris/50 bg-white px-2 text-tinta"
            onChange={(e) => {
              const v = elemento.current;
              retomar.current = { segundo: v?.currentTime ?? 0, sonando: !!v && !v.paused };
              localStorage.setItem('calidad', e.target.value);
              setCalidad(e.target.value as Calidad);
            }}
          >
            {(Object.keys(NOMBRES) as Calidad[]).map((c) => {
              const datos = video.calidades.find((x) => x.calidad === c);
              return (
                datos && (
                  <option key={c} value={c}>
                    {NOMBRES[c]}, {peso(datos.tamano)}
                  </option>
                )
              );
            })}
          </select>
        </label>
        {fallo ? <span role="alert" className="text-rojo">No se pudo cargar el video. Revisa tu conexión o elige otra calidad.</span> : inicio > 0 && <span className="text-gris">Empieza en el minuto {reloj(inicio)}</span>}
      </div>
    </div>
  );
}
