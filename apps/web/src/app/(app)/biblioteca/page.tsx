'use client';
import { Search, Upload } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import useSWRInfinite from 'swr/infinite';
import { FilaMaterial, ResultadoVideo, TarjetaCurso, TarjetaVideo } from '@/componentes/fichas';
import { Denunciar } from '@/componentes/denunciar';
import { SelectorMateria, SelectorTema } from '@/componentes/materias';
import { Pestanas } from '@/componentes/pestanas';
import { Boton, Encabezado, EnlaceBoton, Espera, Selector, Vacio } from '@/componentes/ui';
import { consulta, type ErrorApi, pedir, useDatos } from '@/lib/api';
import { valoresDe } from '@/lib/envio';
import { plural } from '@/lib/textos';
import type { FichaCurso, FichaMaterial, FichaVideo } from '@/lib/tipos';

type Filtros = { tipo: string; buscar: string; materia: number | null; tema: number | null; orden: string };

export default function Pagina() {
  return (
    <Suspense>
      <Biblioteca />
    </Suspense>
  );
}

function Biblioteca() {
  const router = useRouter();
  const q = useSearchParams();
  const f: Filtros = { tipo: q.get('tipo') ?? 'videos', buscar: q.get('buscar') ?? '', materia: Number(q.get('materia')) || null, tema: Number(q.get('tema')) || null, orden: q.get('orden') ?? 'recientes' };
  const direccion = (d: Partial<Filtros>) => {
    const n = { ...f, ...d };
    return `/biblioteca${consulta({ ...n, tipo: n.tipo === 'videos' ? null : n.tipo, orden: n.orden === 'recientes' ? null : n.orden })}`;
  };
  const ir = (d: Partial<Filtros>) => router.push(direccion(d), { scroll: false });
  const titulos: Record<string, string> = { videos: 'Videos', cursos: 'Cursos', documentos: 'Documentos' };

  return (
    <>
      <Encabezado
        titulo="Biblioteca"
        accion={
          <EnlaceBoton href={f.tipo === 'cursos' ? '/cursos/nuevo' : f.tipo === 'documentos' ? '/subir?tipo=documento' : '/subir'}>
            <Upload aria-hidden className="size-4.5" />
            {f.tipo === 'cursos' ? 'Crear un curso' : f.tipo === 'documentos' ? 'Subir un documento' : 'Subir un video'}
          </EnlaceBoton>
        }
      />
      <form
        key={f.buscar}
        role="search"
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          const v = valoresDe(e);
          ir({ buscar: v.buscar ?? '' });
        }}
      >
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Buscar en la biblioteca</span>
          <Search aria-hidden className="absolute top-3.5 left-3.5 size-5 text-gris" />
          <input name="buscar" type="search" defaultValue={f.buscar} placeholder="Un tema, una materia o algo que se diga en un video" className="h-12 w-full rounded-md border border-gris/50 bg-white pr-3 pl-11 placeholder:text-gris" />
        </label>
        <Boton type="submit" className="h-12">
          Buscar
        </Boton>
      </form>
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <SelectorMateria oculta vacio="Todas las materias" valor={f.materia} alCambiar={(materia) => ir({ materia, tema: null })} />
        <SelectorTema oculta vacio="Todos los temas" materiaId={f.materia} valor={f.tema} alCambiar={(tema) => ir({ tema })} />
        {f.tipo === 'videos' && !f.buscar && (
          <Selector etiqueta="Orden" oculta value={f.orden} onChange={(e) => ir({ orden: e.target.value })}>
            <option value="recientes">Más recientes primero</option>
            <option value="valorados">Mejor valorados primero</option>
            <option value="vistos">Más vistos primero</option>
          </Selector>
        )}
      </div>
      <Pestanas etiqueta="Tipo de contenido" actual={f.tipo} opciones={Object.entries(titulos).map(([id, texto]) => ({ id, texto, href: direccion({ tipo: id }) }))} />
      {f.tipo === 'cursos' ? <Cursos f={f} /> : f.tipo === 'documentos' ? <Documentos f={f} /> : <Videos f={f} />}
    </>
  );
}

const SinResultados = ({ f, que }: { f: Filtros; que: string }) =>
  f.buscar ? (
    <Vacio titulo={`No encontramos ${que} sobre «${f.buscar}»`} accion={<EnlaceBoton href={`/tutorias/pedir${consulta({ materia: f.materia, tema: f.tema })}`} variante="secundario">Pedir una tutoría de este tema</EnlaceBoton>}>
      Prueba con otras palabras o quita los filtros. Lo que se busca y no aparece le sirve a la administración para saber qué contenido falta.
    </Vacio>
  ) : (
    <Vacio titulo={`Todavía no hay ${que} aquí`}>Si dominas el tema, puedes ser quien publique el primero.</Vacio>
  );

function Videos({ f }: { f: Filtros }) {
  type Pagina = { total: number; por_pagina: number; videos: FichaVideo[] };
  const { data, error, size, setSize, isValidating, mutate } = useSWRInfinite<Pagina, ErrorApi>(
    (i, anterior: Pagina | null) => (anterior && (i * anterior.por_pagina >= anterior.total || !anterior.por_pagina) ? null : `/videos${consulta({ buscar: f.buscar, materia: f.materia, tema: f.tema, orden: f.orden, pagina: i + 1 })}`),
    (r: string) => pedir<Pagina>('GET', r),
    { revalidateFirstPage: false },
  );
  if (!data) return <Espera error={error} alReintentar={() => mutate()} filas={2} alto="h-52" />;
  const videos = data.flatMap((p) => p.videos);
  const total = data[0]!.total;
  if (videos.length === 0) return <SinResultados f={f} que="videos" />;
  return (
    <>
      <p role="status" className="mb-4 text-gris">
        {plural(total, 'video', 'videos')}
      </p>
      {f.buscar ? (
        videos.map((v) => <ResultadoVideo key={v.id} video={v} />)
      ) : (
        <div className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {videos.map((v) => (
            <TarjetaVideo key={v.id} video={v} />
          ))}
        </div>
      )}
      {videos.length < total && (
        <div className="mt-8 text-center">
          <Boton variante="secundario" cargando={isValidating} onClick={() => setSize(size + 1)}>
            Ver más videos
          </Boton>
        </div>
      )}
    </>
  );
}

function Documentos({ f }: { f: Filtros }) {
  const { data, error, mutate } = useDatos<{ materiales: FichaMaterial[] }>(`/materiales${consulta({ buscar: f.buscar, materia: f.materia, tema: f.tema })}`);
  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  if (data.materiales.length === 0) return <SinResultados f={f} que="documentos" />;
  return (
    <>
      {data.materiales.map((m) => (
        <FilaMaterial key={m.id} material={m} acciones={<Denunciar tipo="material" id={m.id} />} />
      ))}
    </>
  );
}

function Cursos({ f }: { f: Filtros }) {
  const { data, error, mutate } = useDatos<{ cursos: FichaCurso[] }>(`/cursos${consulta({ buscar: f.buscar, materia: f.materia })}`);
  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  if (data.cursos.length === 0) return <SinResultados f={f} que="cursos" />;
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {data.cursos.map((c) => (
        <TarjetaCurso key={c.id} curso={c} />
      ))}
    </div>
  );
}
