'use client';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef } from 'react';

/** Secciones de una página, cada una con su dirección para poder compartirla y volver atrás. En pantallas angostas se desplazan y la actual queda a la vista. */
export function Pestanas({ etiqueta, actual, opciones }: { etiqueta: string; actual: string; opciones: { id: string; texto: ReactNode; href: string }[] }) {
  const marco = useRef<HTMLElement>(null);
  const textos = opciones.map((o) => String(o.texto)).join('|');
  useEffect(() => {
    const activa = marco.current?.querySelector<HTMLElement>('[aria-current=page]');
    if (activa) marco.current!.scrollLeft = activa.offsetLeft - (marco.current!.clientWidth - activa.offsetWidth) / 2;
  }, [actual, textos]);
  return (
    <nav ref={marco} aria-label={etiqueta} className="relative mb-5 flex gap-1 overflow-x-auto border-b border-linea">
      {opciones.map((o) => (
        <Link key={o.id} href={o.href} scroll={false} aria-current={o.id === actual ? 'page' : undefined} className="-mb-px border-b-3 border-transparent px-3 py-2.5 font-medium whitespace-nowrap text-gris hover:text-tinta aria-[current=page]:border-verde aria-[current=page]:text-verde">
          {o.texto}
        </Link>
      ))}
    </nav>
  );
}
