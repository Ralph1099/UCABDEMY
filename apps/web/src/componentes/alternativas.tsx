'use client';
import { useDatos } from '@/lib/api';
import { useUsuario } from '@/lib/sesion';
import type { FichaTutoria, FichaVideo } from '@/lib/tipos';
import { FilaTutoria, TarjetaVideo } from './fichas';
import { enlace } from './ui';
import Link from 'next/link';

/** Para quien no pudo asistir: otras tutorías de la materia y videos del mismo tema. */
export function Alternativas({ tutoriaId, materiaId, temaId }: { tutoriaId: string; materiaId: number; temaId: number | null }) {
  const yo = useUsuario().id;
  const { data } = useDatos<{ tutorias: FichaTutoria[]; videos: FichaVideo[] }>(`/tutorias/${tutoriaId}/alternativas`);
  if (!data) return null;
  return (
    <section className="space-y-5">
      <h2 className="text-xl">Para ponerte al día</h2>
      {data.tutorias.length > 0 && (
        <div className="rounded-lg border border-linea bg-white">
          {data.tutorias.map((t) => (
            <FilaTutoria key={t.id} t={t} yo={yo} conDia />
          ))}
        </div>
      )}
      {data.videos.length > 0 && (
        <div className="grid gap-5 sm:grid-cols-2">
          {data.videos.map((v) => (
            <TarjetaVideo key={v.id} video={v} />
          ))}
        </div>
      )}
      <p>
        <Link href={`/tutorias/pedir?materia=${materiaId}${temaId ? `&tema=${temaId}` : ''}`} className={enlace}>
          Pedir otra tutoría de este tema
        </Link>
      </p>
    </section>
  );
}
