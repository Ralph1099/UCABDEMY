import clsx from 'clsx';
import { FileText, MapPin, Play, ShieldCheck, Video as IconoVideo } from 'lucide-react';
import Link from 'next/link';
import { Fragment } from 'react';
import { diaCercano, rangoDeHoras, reloj } from '@/lib/fechas';
import { peso, nombreCompleto, plural } from '@/lib/textos';
import type { FichaCurso, FichaMaterial, FichaTutoria, FichaVideo, Persona, Ubicacion } from '@/lib/tipos';
import { Valoracion } from './estrellas';
import { Barra, Etiqueta } from './ui';

/** Extracto de una búsqueda: la API marca las palabras encontradas con ⟦ ⟧. */
export const Extracto = ({ texto }: { texto: string }) => (
  <>
    {texto.split(/⟦(.*?)⟧/).map((t, i) => (i % 2 ? <mark key={i}>{t}</mark> : <Fragment key={i}>{t}</Fragment>))}
  </>
);

export const Lugar = ({ de }: { de: Ubicacion }) => (
  <>
    {de.materia}
    {de.tema && <span className="text-gris"> · {de.tema}</span>}
  </>
);

export const Autoria = ({ persona }: { persona: Persona }) => (
  <Link href={`/usuarios/${persona.id}`} className="relative z-10 inline-flex items-center gap-1 text-gris hover:text-tinta hover:underline">
    {nombreCompleto(persona)}
    {persona.verificado && <ShieldCheck aria-label="Tutor verificado en esta materia" className="size-4 text-verde" />}
  </Link>
);

export function Miniatura({ video, className }: { video: Pick<FichaVideo, 'id' | 'tiene_miniatura' | 'duracion_s'>; className?: string }) {
  return (
    <div className={clsx('relative aspect-video overflow-hidden rounded-md bg-verde', className)}>
      {video.tiene_miniatura ? (
        <img src={`/api/videos/${video.id}/miniatura`} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <span className="flex size-full items-center justify-center text-white/70">
          <IconoVideo aria-hidden className="size-8" />
        </span>
      )}
      {video.duracion_s && <span className="absolute right-1.5 bottom-1.5 rounded bg-tinta/85 px-1.5 text-sm text-white tabular-nums">{reloj(video.duracion_s)}</span>}
    </div>
  );
}

const ESTADOS = { en_proceso: ['azul', 'Convirtiendo'], publicado: ['verde', 'Publicado'], oculto: ['amarillo', 'Oculto por la administración'], error: ['rojo', 'No se pudo publicar'] } as const;

export function TarjetaVideo({ video, progreso }: { video: FichaVideo; progreso?: number }) {
  const [tono, estado] = ESTADOS[video.estado];
  return (
    <article className="relative">
      <Miniatura video={video} />
      {progreso !== undefined && (
        <div className="mt-1.5">
          <Barra valor={progreso} etiqueta="Parte vista" />
        </div>
      )}
      <h3 className="mt-2 text-lg leading-snug">
        <Link href={`/videos/${video.id}`} className="after:absolute after:inset-0 hover:underline">
          {video.titulo}
        </Link>
      </h3>
      <p>
        <Lugar de={video} />
      </p>
      <p className="flex flex-wrap items-center gap-x-3">
        <Autoria persona={video.autor} />
        {video.estado === 'publicado' ? <Valoracion promedio={video.valoracion} votos={video.votos} /> : <Etiqueta tono={tono}>{video.estado === 'en_proceso' && video.progreso > 0 ? `${estado}: ${video.progreso} %` : estado}</Etiqueta>}
      </p>
    </article>
  );
}

/** Resultado de búsqueda: además de la ficha, el lugar exacto donde se dice lo que se buscó. */
export function ResultadoVideo({ video }: { video: FichaVideo }) {
  const c = video.coincidencia;
  return (
    <article className="flex flex-col gap-x-5 gap-y-2 border-b border-linea py-5 first:pt-0 last:border-0 sm:flex-row">
      <Link href={`/videos/${video.id}`} tabIndex={-1} aria-hidden className="shrink-0">
        <Miniatura video={video} className="sm:w-56" />
      </Link>
      <div className="min-w-0">
        <h3 className="text-lg">
          <Link href={`/videos/${video.id}`} className="hover:underline">
            {video.titulo}
          </Link>
        </h3>
        <p className="flex flex-wrap gap-x-3">
          <span>
            <Lugar de={video} />
          </span>
          <Autoria persona={video.autor} />
          <Valoracion promedio={video.valoracion} votos={video.votos} />
        </p>
        {c?.inicio_s != null && (
          <Link href={`/videos/${video.id}?t=${Math.floor(c.inicio_s)}`} className="mt-2 flex items-start gap-2.5 rounded-md bg-white p-3 ring-1 ring-linea hover:ring-verde">
            <span className="inline-flex shrink-0 items-center gap-1 rounded bg-verde px-1.5 py-0.5 font-medium text-white tabular-nums">
              <Play aria-hidden className="size-3 fill-current" />
              {reloj(c.inicio_s)}
            </span>
            <span>
              «<Extracto texto={c.extracto} />»
            </span>
          </Link>
        )}
      </div>
    </article>
  );
}

export function TarjetaCurso({ curso: c }: { curso: FichaCurso }) {
  return (
    <article className="relative flex gap-4 rounded-lg border border-linea bg-white p-4 hover:border-verde/60">
      <div className="hidden w-32 shrink-0 sm:block">
        <div className="aspect-video overflow-hidden rounded bg-verde">{c.portada && <img src={`/api/videos/${c.portada}/miniatura`} alt="" className="size-full object-cover" />}</div>
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="text-lg">
          <Link href={`/cursos/${c.id}`} className="after:absolute after:inset-0">
            {c.titulo}
          </Link>
        </h3>
        <p>{c.materia}</p>
        <p className="text-gris">
          {plural(c.videos, 'video', 'videos')}, {Math.max(1, Math.round(c.duracion_s / 60))} min
        </p>
        <Autoria persona={c.autor} />
        {c.vistos > 0 && (
          <div className="mt-2">
            <Barra valor={(100 * c.vistos) / c.videos} etiqueta={`Viste ${c.vistos} de ${c.videos}`} />
          </div>
        )}
      </div>
    </article>
  );
}

export function FilaMaterial({ material, acciones }: { material: FichaMaterial; acciones?: React.ReactNode }) {
  const c = material.coincidencia;
  const pagina = c?.pagina ? `#page=${c.pagina}` : '';
  return (
    <article className="flex gap-4 border-b border-linea py-4 first:pt-0 last:border-0">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-azul-claro text-azul-osc">
        <FileText aria-hidden className="size-6" />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-lg">
          <a href={`/api/materiales/${material.id}/archivo${pagina}`} target="_blank" rel="noreferrer" className="hover:underline">
            {material.titulo}
            <span className="sr-only"> (PDF, se abre en otra pestaña)</span>
          </a>
        </h3>
        <p className="flex flex-wrap items-center gap-x-3">
          <span>
            <Lugar de={material} />
          </span>
          <Autoria persona={material.autor} />
          <span className="text-gris">
            {material.paginas ? `${plural(material.paginas, 'página', 'páginas')}, ` : ''}
            {peso(material.tamano)}
          </span>
          {material.estado !== 'publicado' && <Etiqueta tono={ESTADOS[material.estado][0]}>{material.estado === 'en_proceso' ? 'Leyendo el documento' : ESTADOS[material.estado][1]}</Etiqueta>}
        </p>
        {material.descripcion && !c && <p className="mt-1 text-gris">{material.descripcion}</p>}
        {material.error && <p className="mt-1 text-amarillo-osc">{material.error}</p>}
        {c && (
          <p className="mt-1.5">
            <span className="mr-1.5 font-medium">Página {c.pagina}:</span>«<Extracto texto={c.extracto} />»
          </p>
        )}
      </div>
      {acciones}
    </article>
  );
}

/** Situación de la persona en una tutoría, en pocas palabras. */
export function EstadoTutoria({ t, tutor }: { t: FichaTutoria; tutor?: boolean }) {
  if (t.estado === 'cancelada') return <Etiqueta tono="rojo">Cancelada</Etiqueta>;
  if (t.estado === 'finalizada') return t.mi_estado === 'inscrito' ? t.mi_asistencia ? <Etiqueta tono="verde">Asististe</Etiqueta> : <Etiqueta tono="amarillo">No asististe</Etiqueta> : <Etiqueta>Terminó</Etiqueta>;
  if (tutor) return <Etiqueta tono="azul">La impartes</Etiqueta>;
  if (t.mi_estado === 'inscrito') return <Etiqueta tono="verde">Tienes cupo</Etiqueta>;
  if (t.mi_estado === 'en_espera') return <Etiqueta tono="amarillo">En lista de espera</Etiqueta>;
  const libres = t.cupo - t.inscritos;
  return libres > 0 ? <Etiqueta tono={libres <= 2 ? 'amarillo' : 'neutro'}>{plural(libres, 'cupo libre', 'cupos libres')}</Etiqueta> : <Etiqueta tono="amarillo">Sin cupos</Etiqueta>;
}

export function FilaTutoria({ t, yo, conDia }: { t: FichaTutoria; yo: string; conDia?: boolean }) {
  return (
    <article className="relative flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-linea px-4 py-3.5 last:border-0 hover:bg-verde-claro/50">
      <div className="w-full shrink-0 sm:w-44">
        {conDia && <p className="font-medium">{diaCercano(t.inicio)}</p>}
        <p className={clsx('tabular-nums', !conDia && 'font-medium')}>{rangoDeHoras(t.inicio, t.fin)}</p>
      </div>
      <div className="min-w-0 flex-1 basis-64">
        <h3 className="text-lg leading-snug">
          <Link href={`/tutorias/${t.id}`} className="after:absolute after:inset-0">
            {t.titulo}
          </Link>
        </h3>
        <p className="flex flex-wrap gap-x-3">
          <span>{t.materia}</span>
          <span className="text-gris">{nombreCompleto(t.tutor)}</span>
          <span className="inline-flex items-center gap-1 text-gris">
            {t.modalidad === 'en_linea' ? <IconoVideo aria-hidden className="size-4" /> : <MapPin aria-hidden className="size-4" />}
            {t.modalidad === 'en_linea' ? 'En línea' : t.lugar}
          </span>
        </p>
      </div>
      <EstadoTutoria t={t} tutor={t.tutor.id === yo} />
    </article>
  );
}

