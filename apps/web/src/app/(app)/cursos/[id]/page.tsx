'use client';
import { CircleCheck, Pencil, Play, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Confirmar } from '@/componentes/dialogo';
import { Autoria, Miniatura } from '@/componentes/fichas';
import { useAvisar } from '@/componentes/proveedores';
import { Barra, Boton, Encabezado, EnlaceBoton, Espera } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { plural } from '@/lib/textos';
import type { FichaCurso, FichaVideo } from '@/lib/tipos';

interface Curso extends Omit<FichaCurso, 'videos'> {
  videos: (FichaVideo & { completado: boolean; ultimo_segundo: number })[];
  puede_editar: boolean;
}

export default function PaginaDeCurso() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const avisar = useAvisar();
  const [borrar, setBorrar] = useState(false);
  const { data: curso, error, mutate } = useDatos<Curso>(`/cursos/${id}`);
  if (!curso) return <Espera error={error} alReintentar={() => mutate()} />;
  const vistos = curso.videos.filter((v) => v.completado).length;
  const siguiente = curso.videos.find((v) => !v.completado) ?? curso.videos[0];
  const minutos = Math.max(1, Math.round(curso.videos.reduce((s, v) => s + (v.duracion_s ?? 0), 0) / 60));

  return (
    <div className="mx-auto max-w-3xl">
      <Encabezado
        titulo={curso.titulo}
        accion={
          curso.puede_editar && (
            <>
              <EnlaceBoton href={`/cursos/${id}/editar`} variante="secundario" tamano="chico">
                <Pencil aria-hidden className="size-4" /> Editar
              </EnlaceBoton>
              <Boton variante="suave" tamano="chico" onClick={() => setBorrar(true)}>
                <Trash2 aria-hidden className="size-4" /> Borrar
              </Boton>
            </>
          )
        }
      >
        {curso.materia}, {plural(curso.videos.length, 'video', 'videos')}, {minutos} min. <Autoria persona={curso.autor} />
      </Encabezado>
      {curso.descripcion && <p className="mb-6 max-w-prose whitespace-pre-wrap">{curso.descripcion}</p>}

      {siguiente && (
        <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-linea bg-white p-4">
          <div className="min-w-48 flex-1">
            <p className="mb-1.5 font-medium">
              {vistos === curso.videos.length ? 'Terminaste este curso' : `Has visto ${vistos} de ${curso.videos.length}`}
            </p>
            <Barra valor={(100 * vistos) / curso.videos.length} etiqueta="Avance del curso" />
          </div>
          <EnlaceBoton href={`/videos/${siguiente.id}`}>
            <Play aria-hidden className="size-4 fill-current" />
            {vistos === curso.videos.length ? 'Repasar' : vistos > 0 ? 'Continuar' : 'Empezar'}
          </EnlaceBoton>
        </div>
      )}

      <ol className="divide-y divide-linea rounded-lg border border-linea bg-white">
        {curso.videos.map((v, i) => (
          <li key={v.id} className="relative flex items-center gap-4 p-3 hover:bg-verde-claro/50 sm:p-4">
            <span className="w-5 shrink-0 text-center font-titulo text-lg font-semibold text-verde">{i + 1}</span>
            <Miniatura video={v} className="w-28 shrink-0 sm:w-40" />
            <div className="min-w-0 flex-1">
              <h2 className="text-lg leading-snug">
                <Link href={`/videos/${v.id}`} className="after:absolute after:inset-0">
                  {v.titulo}
                </Link>
              </h2>
              <Autoria persona={v.autor} />
              {v.completado && (
                <p className="flex items-center gap-1 font-medium text-verde">
                  <CircleCheck aria-hidden className="size-4" /> Visto
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>

      {borrar && (
        <Confirmar
          titulo="¿Borrar este curso?"
          accion="Borrar el curso"
          peligro
          alCerrar={() => setBorrar(false)}
          alConfirmar={async () => {
            await pedir('DELETE', `/cursos/${id}`);
            avisar('Curso borrado');
            router.push('/biblioteca?tipo=cursos');
          }}
        >
          <p>Los videos se conservan en la biblioteca.</p>
        </Confirmar>
      )}
    </div>
  );
}
