'use client';
import clsx from 'clsx';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { numero, plural } from '@/lib/textos';

/** Promedio con su cantidad de votos: un 5 con un voto no dice lo mismo que un 4,8 con treinta. */
export function Valoracion({ promedio, votos }: { promedio: number | null; votos: number }) {
  if (!votos || promedio === null) return <span className="text-gris">Sin votos</span>;
  return (
    <span className="inline-flex items-center gap-1" title={plural(votos, 'voto', 'votos')}>
      <Star aria-hidden className="size-4 fill-amarillo text-amarillo" />
      <span className="sr-only">Valoración</span>
      <strong className="font-semibold">{numero(promedio, 1)}</strong>
      <span className="text-gris">({votos})</span>
    </span>
  );
}

const TEXTOS = ['', 'No me sirvió', 'Le falta bastante', 'Está bien', 'Me ayudó', 'Me ayudó mucho'];

/** Para poner una valoración de 1 a 5. Tocar la misma estrella la quita. */
export function PonerEstrellas({ valor, alCambiar, etiqueta, sePuedeQuitar = true }: { valor: number | null; alCambiar: (v: number | null) => void; etiqueta: string; sePuedeQuitar?: boolean }) {
  const [sobre, setSobre] = useState(0);
  const mostrado = sobre || valor || 0;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div role="group" aria-label={etiqueta} className="flex" onMouseLeave={() => setSobre(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" aria-label={`${n} de 5: ${TEXTOS[n]}`} aria-pressed={valor === n} onMouseEnter={() => setSobre(n)} onClick={() => alCambiar(valor === n && sePuedeQuitar ? null : n)} className="rounded p-1">
            <Star aria-hidden className={clsx('size-7', n <= mostrado ? 'fill-amarillo text-amarillo' : 'text-gris/50')} />
          </button>
        ))}
      </div>
      <span aria-hidden className="text-gris">{TEXTOS[mostrado]}</span>
    </div>
  );
}
