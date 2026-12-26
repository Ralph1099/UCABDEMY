'use client';
import clsx from 'clsx';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Encabezado, Espera, Vacio } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { hace } from '@/lib/fechas';

/** La corrección de un tutor puede traer fórmulas. Se carga aparte porque pesa y casi ningún aviso las usa. */
const TextoRico = dynamic(() => import('@/componentes/texto-rico').then((m) => m.TextoRico));
const CON_FORMULAS = /\$[^$\n]+\$/;

interface Notificacion {
  id: number;
  titulo: string;
  cuerpo: string;
  enlace: string | null;
  leida_en: string | null;
  creada_en: string;
}

export default function Notificaciones() {
  const { data, error, mutate } = useDatos<{ sin_leer: number; notificaciones: Notificacion[] }>('/notificaciones');
  // Abrir la página las marca como leídas, pero en esta visita se sigue viendo cuáles eran nuevas.
  const [nuevas, setNuevas] = useState<ReadonlySet<number>>(new Set());
  const marcando = useRef(false);
  useEffect(() => {
    if (!data?.sin_leer || marcando.current) return;
    marcando.current = true;
    setNuevas((n) => new Set([...n, ...data.notificaciones.filter((x) => !x.leida_en).map((x) => x.id)]));
    pedir('POST', '/notificaciones/lectura', {})
      .then(() => mutate())
      .catch(() => {})
      .finally(() => (marcando.current = false));
  }, [data, mutate]);

  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  return (
    <div className="max-w-3xl">
      <Encabezado titulo="Notificaciones" />
      {data.notificaciones.length === 0 ? (
        <Vacio titulo="No tienes notificaciones">Aquí llegan los cambios en tus tutorías, los comentarios a tus videos y las respuestas a lo que reportes.</Vacio>
      ) : (
        <ul className="divide-y divide-linea overflow-hidden rounded-lg border border-linea bg-white">
          {data.notificaciones.map((n) => (
            <li key={n.id} className={clsx('relative border-l-4 px-4 py-3.5', nuevas.has(n.id) ? 'border-amarillo' : 'border-transparent', n.enlace && 'hover:bg-verde-claro/50')}>
              <h2 className="text-lg leading-snug">
                {nuevas.has(n.id) && <span className="sr-only">Nueva: </span>}
                {n.enlace ? (
                  <Link href={n.enlace} className="after:absolute after:inset-0">
                    {n.titulo}
                  </Link>
                ) : (
                  n.titulo
                )}
              </h2>
              {CON_FORMULAS.test(n.cuerpo) ? <TextoRico texto={n.cuerpo} /> : n.cuerpo && <p className="whitespace-pre-line">{n.cuerpo}</p>}
              <p className="text-base text-gris">{hace(n.creada_en)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
