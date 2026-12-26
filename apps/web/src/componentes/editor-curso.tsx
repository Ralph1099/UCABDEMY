'use client';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { consulta, pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { nombreCompleto } from '@/lib/textos';
import type { FichaVideo } from '@/lib/tipos';
import { Miniatura } from './fichas';
import { SelectorMateria } from './materias';
import { useAvisar } from './proveedores';
import { AreaTexto, Boton, Campo, EnlaceBoton, Espera, NotaDeError, Panel } from './ui';

export interface DatosDeCurso {
  id?: string;
  titulo: string;
  descripcion: string;
  materia_id: number | null;
  videos: FichaVideo[];
}

/** Arma o cambia un curso: una secuencia ordenada de videos que ya están publicados. */
export function EditorCurso({ curso }: { curso: DatosDeCurso }) {
  const router = useRouter();
  const avisar = useAvisar();
  const [d, setD] = useState(curso);
  const [buscar, setBuscar] = useState('');
  const { enviando, error, enviar, campo } = useEnvio();
  const { data, error: errorVideos } = useDatos<{ videos: FichaVideo[] }>(d.materia_id || buscar.trim().length > 2 ? `/videos${consulta({ materia: d.materia_id, buscar: buscar.trim() })}` : null, { keepPreviousData: true });
  const elegidos = new Set(d.videos.map((v) => v.id));
  const disponibles = (data?.videos ?? []).filter((v) => !elegidos.has(v.id));
  const mover = (i: number, a: number) => {
    const videos = [...d.videos];
    const [v] = videos.splice(i, 1);
    videos.splice(a, 0, v!);
    setD({ ...d, videos });
  };
  const flecha = 'rounded p-2 text-gris hover:bg-verde-claro hover:text-tinta disabled:opacity-30';

  return (
    <form
      className="grid gap-6 lg:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        enviar(async () => {
          const cuerpo = { titulo: d.titulo, descripcion: d.descripcion, materia_id: d.materia_id, videos: d.videos.map((v) => v.id) };
          const id = d.id ?? (await pedir<{ id: string }>('POST', '/cursos', cuerpo)).id;
          if (d.id) await pedir('PUT', `/cursos/${id}`, cuerpo);
          avisar(d.id ? 'Curso guardado' : 'Curso creado');
          router.push(`/cursos/${id}`);
        });
      }}
    >
      <div className="space-y-6">
        <Panel className="space-y-4">
          <Campo etiqueta="Nombre del curso" value={d.titulo} onChange={(e) => setD({ ...d, titulo: e.target.value })} required minLength={3} maxLength={160} placeholder="Derivadas desde cero" error={campo('titulo')} />
          <SelectorMateria valor={d.materia_id} alCambiar={(materia_id) => setD({ ...d, materia_id })} required error={campo('materia_id')} />
          <AreaTexto etiqueta="Descripción" value={d.descripcion} onChange={(e) => setD({ ...d, descripcion: e.target.value })} maxLength={4000} ayuda="A quién le sirve y qué se aprende al terminarlo." />
        </Panel>
        <Panel titulo="Videos del curso, en orden">
          {d.videos.length === 0 ? (
            <p className="text-gris">Agrega al menos un video de la lista.</p>
          ) : (
            <ol className="divide-y divide-linea">
              {d.videos.map((v, i) => (
                <li key={v.id} className="flex items-center gap-3 py-2.5">
                  <span className="w-5 shrink-0 text-right font-titulo font-semibold text-verde">{i + 1}</span>
                  <span className="min-w-0 flex-1 leading-snug">{v.titulo}</span>
                  <span className="flex shrink-0">
                    <button type="button" className={flecha} disabled={i === 0} onClick={() => mover(i, i - 1)} aria-label={`Subir «${v.titulo}»`}>
                      <ArrowUp aria-hidden className="size-4.5" />
                    </button>
                    <button type="button" className={flecha} disabled={i === d.videos.length - 1} onClick={() => mover(i, i + 1)} aria-label={`Bajar «${v.titulo}»`}>
                      <ArrowDown aria-hidden className="size-4.5" />
                    </button>
                    <button type="button" className={flecha} onClick={() => setD({ ...d, videos: d.videos.filter((x) => x.id !== v.id) })} aria-label={`Quitar «${v.titulo}»`}>
                      <X aria-hidden className="size-4.5" />
                    </button>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
        <NotaDeError error={error} />
        <div className="flex flex-wrap gap-2">
          <Boton type="submit" cargando={enviando} disabled={d.videos.length === 0}>
            {d.id ? 'Guardar cambios' : 'Crear el curso'}
          </Boton>
          <EnlaceBoton href={d.id ? `/cursos/${d.id}` : '/biblioteca?tipo=cursos'} variante="secundario">
            Volver
          </EnlaceBoton>
        </div>
      </div>

      <Panel titulo="Agregar videos" className="lg:self-start">
        <Campo etiqueta="Buscar videos publicados" type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} ayuda={d.materia_id ? undefined : 'Elige la materia para ver sus videos, o escribe qué buscas.'} />
        <ul className="mt-3 divide-y divide-linea">
          {errorVideos && <Espera error={errorVideos} />}
          {disponibles.map((v) => (
            <li key={v.id} className="flex items-center gap-3 py-2.5">
              <Miniatura video={v} className="w-28 shrink-0" />
              <span className="min-w-0 flex-1 leading-snug">
                {v.titulo}
                <span className="block text-gris">{nombreCompleto(v.autor)}</span>
              </span>
              <button type="button" onClick={() => setD({ ...d, videos: [...d.videos, v] })} aria-label={`Agregar «${v.titulo}»`} className="shrink-0 rounded-md border border-verde/50 p-2 text-verde hover:bg-verde-claro">
                <Plus aria-hidden className="size-4.5" />
              </button>
            </li>
          ))}
        </ul>
        {data && disponibles.length === 0 && <p className="mt-2 text-gris">{data.videos.length > 0 ? 'Ya agregaste todos los que coinciden.' : 'No hay videos publicados que coincidan.'}</p>}
      </Panel>
    </form>
  );
}
