'use client';
import clsx from 'clsx';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDatos } from '@/lib/api';
import { reloj } from '@/lib/fechas';
import { plano } from '@/lib/textos';
import type { Segmento, Video } from '@/lib/tipos';
import { enlace, Espera } from './ui';

/** Texto de lo que se dice, que avanza con el video. Tocar una frase lleva a ese momento. */
export function Transcripcion({ video, segundo, irA }: { video: Video; segundo: number; irA: (s: number) => void }) {
  const lista = video.transcripcion === 'lista';
  const { data, error } = useDatos<{ segmentos: Segmento[]; corregida_en: string | null }>(lista ? `/videos/${video.id}/transcripcion` : null);
  const [buscar, setBuscar] = useState('');
  const caja = useRef<HTMLOListElement>(null);
  const segmentos = useMemo(() => data?.segmentos ?? [], [data]);
  const actual = segmentos.findLastIndex((s) => s.inicio <= segundo + 0.2);
  const visibles = useMemo(() => {
    const b = plano(buscar.trim());
    return segmentos.map((s, i) => ({ ...s, i })).filter((s) => !b || plano(s.texto).includes(b));
  }, [segmentos, buscar]);

  // Solo se desplaza la caja, nunca la página, y no mientras la persona busca algo.
  useEffect(() => {
    if (buscar || segundo === 0) return;
    const c = caja.current;
    const fila = c?.querySelector<HTMLElement>('[aria-current]');
    if (c && fila) c.scrollTo({ top: fila.offsetTop - c.clientHeight / 3, behavior: 'smooth' });
  }, [actual, buscar, segundo]);

  return (
    <section className="flex max-h-[32rem] flex-col rounded-lg border border-linea bg-white lg:max-h-[34rem]">
      <div className="border-b border-linea p-4">
        <h2 className="text-lg">Transcripción</h2>
        {lista && (
          <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar en la transcripción" placeholder="Buscar en lo que se dice" className="mt-2 h-10 w-full rounded-md border border-gris/50 px-3 placeholder:text-gris" />
        )}
      </div>
      {lista ? (
        data ? (
          <>
            <ol ref={caja} className="relative flex-1 overflow-y-auto p-2">
              {visibles.map((s) => (
                <li key={s.i}>
                  <button type="button" aria-current={s.i === actual ? 'true' : undefined} onClick={() => irA(s.inicio)} className={clsx('flex w-full gap-3 rounded px-2 py-1.5 text-left hover:bg-verde-claro', s.i === actual && 'bg-amarillo-claro')}>
                    <span className="w-11 shrink-0 text-right font-medium text-verde tabular-nums">{reloj(s.inicio)}</span>
                    <span>{s.texto}</span>
                  </button>
                </li>
              ))}
              {visibles.length === 0 && <li className="p-3 text-gris">Nada coincide con «{buscar}».</li>}
            </ol>
            <p className="border-t border-linea px-4 py-2.5 text-base text-gris">
              {data.corregida_en ? 'Revisada por una persona.' : 'Escrita por un programa: puede tener errores.'}{' '}
              {video.puede_corregir && (
                <Link href={`/videos/${video.id}/transcripcion`} className={enlace}>
                  Corregir
                </Link>
              )}
            </p>
          </>
        ) : (
          <div className="p-4"><Espera error={error} filas={5} alto="h-8" /></div>
        )
      ) : (
        <p className="p-4 text-gris">
          {video.transcripcion === 'sin_voz'
            ? 'No se detectó voz en este video.'
            : video.transcripcion === 'error'
              ? 'No se pudo transcribir este video.'
              : video.transcripcion === 'en_proceso'
                ? `Se está escribiendo la transcripción: ${video.progreso} %. Mientras tanto puedes ver el video.`
                : 'La transcripción está en cola. Mientras tanto puedes ver el video.'}
        </p>
      )}
    </section>
  );
}
