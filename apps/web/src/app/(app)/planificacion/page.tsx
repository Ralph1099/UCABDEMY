'use client';
import clsx from 'clsx';
import { Check, FileText, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { mutate } from 'swr';
import { Valoracion } from '@/componentes/estrellas';
import { FilaTutoria, Miniatura, TarjetaVideo } from '@/componentes/fichas';
import { SelectorMateria } from '@/componentes/materias';
import { useAvisar } from '@/componentes/proveedores';
import { Pestanas } from '@/componentes/pestanas';
import { Boton, Casilla, Encabezado, EnlaceBoton, enlace, Espera, Etiqueta, NotaDeError, Panel, Vacio } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { useCatalogo } from '@/lib/catalogo';
import { useEnvio } from '@/lib/envio';
import { useUsuario } from '@/lib/sesion';
import { plural } from '@/lib/textos';
import type { FichaTutoria, FichaVideo, Materia } from '@/lib/tipos';

interface Periodo {
  id: string;
  nombre: string;
  materias: number;
}
interface Plan {
  materias: number[];
  temas: number[];
  actualizado_en: string | null;
}
interface Recomendacion {
  tipo: 'video' | 'material';
  id: string;
  materia_id: number;
  materia: string;
  tema: string | null;
  titulo: string;
  para_materia_id: number;
  nivel: 1 | 2 | 3 | 4;
  razon: string;
  valoracion: number | null;
  votos: number;
  duracion_s: number | null;
  paginas: number | null;
  tiene_miniatura: boolean;
  autor: string;
  completado: boolean;
}

interface Antes {
  semestre: number | null;
  materias: { id: number; nombre: string; videos: FichaVideo[] }[];
}

const MAXIMO = 12;

export default function Pagina() {
  return (
    <Suspense>
      <Planificacion />
    </Suspense>
  );
}

function Planificacion() {
  const pedido = useSearchParams().get('periodo');
  const { data, error, mutate: reintentar } = useDatos<{ periodos: Periodo[] }>('/planificacion');
  if (!data) return <Espera error={error} alReintentar={() => reintentar()} />;
  const periodo = data.periodos.find((p) => p.id === pedido) ?? data.periodos[0]!;
  return (
    <>
      <Encabezado titulo="Planificación académica">Marca las materias que vas a cursar y te mostramos qué ver y qué repasar antes de que empiecen las clases.</Encabezado>
      <Pestanas
        etiqueta="Período"
        actual={periodo.id}
        opciones={data.periodos.map((p) => ({ id: p.id, href: `/planificacion?periodo=${p.id}`, texto: p.nombre.charAt(0).toUpperCase() + p.nombre.slice(1) }))}
      />
      <PlanDelPeriodo key={periodo.id} periodo={periodo} />
    </>
  );
}

function PlanDelPeriodo({ periodo }: { periodo: Periodo }) {
  const ruta = `/planificacion/${periodo.id}`;
  const plan = useDatos<Plan>(ruta, { revalidateOnFocus: false });
  const catalogo = useCatalogo();
  const [editando, setEditando] = useState(false);
  if (!plan.data || !catalogo.listo) return <Espera error={plan.error} alReintentar={() => plan.mutate()} />;
  if (editando || plan.data.materias.length === 0) {
    return (
      <Editor
        periodo={periodo}
        plan={plan.data}
        alVolver={editando ? () => setEditando(false) : undefined}
        alGuardar={async (nuevo) => {
          await pedir('PUT', ruta, nuevo);
          await Promise.all([plan.mutate(), mutate('/planificacion'), mutate(`${ruta}/recomendaciones`)]);
          setEditando(false);
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }
  const temas = new Set(plan.data.temas);
  return (
    <div className="space-y-8">
      <Panel
        titulo={`Tus materias de ${periodo.nombre}`}
        accion={
          <Boton variante="secundario" tamano="chico" onClick={() => setEditando(true)}>
            <Pencil aria-hidden className="size-4" /> Cambiar
          </Boton>
        }
      >
        <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {plan.data.materias.map((id) => {
            const m = catalogo.materia(id);
            const suyos = catalogo.temasDe(id).filter((t) => temas.has(t.id));
            return (
              m && (
                <li key={id}>
                  <span className="font-medium">{catalogo.nombreDe(m)}</span>
                  {suyos.length > 0 && <span className="block text-base text-gris">{suyos.map((t) => t.nombre).join(', ')}</span>}
                </li>
              )
            );
          })}
        </ul>
      </Panel>
      <Recomendado ruta={ruta} materias={plan.data.materias} />
    </div>
  );
}

const GRUPOS = { 1: 'Los temas que elegiste', 2: 'Tus materias', 3: 'Prelaciones que te faltan', 4: 'Repaso de lo que ya aprobaste' } as const;

/** La lista llega ordenada por la API. Aquí solo se separa por la regla que ubicó cada contenido. */
function Recomendado({ ruta, materias }: { ruta: string; materias: number[] }) {
  const yo = useUsuario();
  const catalogo = useCatalogo();
  const [materia, setMateria] = useState<number | null>(null);
  const { data, error, mutate: reintentar } = useDatos<{ antes: Antes; contenido: Recomendacion[]; tutorias: FichaTutoria[] }>(`${ruta}/recomendaciones`);
  if (!data) return <Espera error={error} alReintentar={() => reintentar()} />;
  const yaMostrados = new Set(data.antes.materias.flatMap((m) => m.videos.map((v) => v.id)));
  const visibles = data.contenido.filter((r) => !yaMostrados.has(r.id) && (!materia || r.para_materia_id === materia));
  const tutorias = data.tutorias.filter((t) => !materia || t.materia_id === materia);
  return (
    <>
      {data.antes.materias.length > 0 && <AntesDeEmpezar {...data.antes} />}
      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-2xl">Qué repasar</h2>
            {materias.length > 1 && <SelectorMateria etiqueta="Ver solo lo de" oculta valor={materia} alCambiar={setMateria} solo={materias} vacio="Todas tus materias" className="w-full sm:w-72" />}
          </div>
          {visibles.length === 0 ? (
            <Vacio titulo="No hay nada que repasar de estas materias" accion={<EnlaceBoton href="/tutorias/pedir" variante="secundario">Pedir una tutoría</EnlaceBoton>}>
              Cuando alguien publique un video o un documento, aparece aquí.
            </Vacio>
          ) : (
            <div className="space-y-7">
              {([1, 2, 3, 4] as const).map((nivel) => {
                const grupo = visibles.filter((r) => r.nivel === nivel);
                return (
                  grupo.length > 0 && (
                    <div key={nivel}>
                      <h3 className="mb-1 text-lg">{GRUPOS[nivel]}</h3>
                      <ol className="divide-y divide-linea border-y border-linea">
                        {grupo.map((r) => (
                          <Fila key={r.id} r={r} />
                        ))}
                      </ol>
                    </div>
                  )
                );
              })}
            </div>
          )}
        </section>

        <div className="space-y-6">
          {tutorias.length > 0 && (
            <section>
              <h2 className="mb-3 text-xl">Tutorías que vienen</h2>
              <div className="rounded-lg border border-linea bg-white">
                {tutorias.map((t) => (
                  <FilaTutoria key={t.id} t={t} yo={yo.id} conDia />
                ))}
              </div>
            </section>
          )}
          <details className="rounded-lg border border-linea bg-white px-4 py-3">
            <summary className="font-medium">Cómo se ordena esta lista</summary>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-gris">
              <li>Primero lo que coincide con las materias y los temas que elegiste.</li>
              <li>Después, las materias que son prelación de esas. Van antes las que no tienes aprobadas.</li>
              <li>Dentro de cada grupo, lo mejor valorado por la comunidad.</li>
              <li>Si empatan, lo más reciente.</li>
            </ol>
            <p className="mt-2 text-gris">
              Depende de las materias aprobadas que tengas en tus{' '}
              <Link href="/ajustes#materias" className={enlace}>
                ajustes
              </Link>
              {catalogo.nombreDeCarrera(yo.carrera_id) ? `, según el plan de ${catalogo.nombreDeCarrera(yo.carrera_id)}.` : '.'}
            </p>
          </details>
        </div>
      </div>
    </>
  );
}

/** Los videos que presentan cada materia del próximo semestre. */
function AntesDeEmpezar({ semestre, materias }: Antes) {
  const videos = materias.flatMap((m) => m.videos);
  const sinVideos = materias.filter((m) => m.videos.length === 0);
  return (
    <section>
      <h2 className="text-2xl">Qué ver antes de empezar</h2>
      <p className="mt-1 text-gris">
        {semestre ? `Ya aprobaste las materias de este plan, así que aquí están los videos introductorios de las de tu semestre ${semestre}.` : 'Videos introductorios de las materias que vas a cursar.'}
      </p>
      {videos.length > 0 && (
        <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {videos.map((v) => (
            <TarjetaVideo key={v.id} video={v} />
          ))}
        </div>
      )}
      {sinVideos.length > 0 && (
        <p className="mt-4 text-gris">
          {videos.length > 0 ? 'Todavía falta el video introductorio de ' : 'Todavía no hay videos introductorios de '}
          {sinVideos.map((m) => m.nombre).join(', ')}. Si ya cursaste alguna, puedes{' '}
          <Link href="/subir" className={enlace}>
            subir el primero
          </Link>
          .
        </p>
      )}
    </section>
  );
}

function Fila({ r }: { r: Recomendacion }) {
  const video = r.tipo === 'video';
  return (
    <li className="relative flex gap-4 py-3.5">
      {video ? (
        <Miniatura video={r} className="w-28 shrink-0 self-start sm:w-36" />
      ) : (
        <span className="flex aspect-video w-28 shrink-0 items-center justify-center self-start rounded-md bg-azul-claro text-azul-osc sm:w-36">
          <FileText aria-hidden className="size-7" />
        </span>
      )}
      <div className="min-w-0">
        <h4 className="text-lg leading-snug">
          <a href={video ? `/videos/${r.id}` : `/api/materiales/${r.id}/archivo`} {...(video ? {} : { target: '_blank', rel: 'noreferrer' })} className="after:absolute after:inset-0 hover:underline">
            {r.titulo}
          </a>
        </h4>
        <p>{r.razon}</p>
        <p className="flex flex-wrap items-center gap-x-3 text-gris">
          <span>{r.autor}</span>
          {video ? <Valoracion promedio={r.valoracion} votos={r.votos} /> : r.paginas && <span>{plural(r.paginas, 'página', 'páginas')}</span>}
          {r.completado && (
            <Etiqueta tono="verde">
              <Check aria-hidden className="size-3.5" /> Ya lo viste
            </Etiqueta>
          )}
        </p>
      </div>
    </li>
  );
}

function Editor({ periodo, plan, alGuardar, alVolver }: { periodo: Periodo; plan: Plan; alGuardar: (p: { materias: number[]; temas: number[] }) => Promise<void>; alVolver?: (() => void) | undefined }) {
  const usuario = useUsuario();
  const c = useCatalogo();
  const avisar = useAvisar();
  const [materias, setMaterias] = useState(plan.materias);
  const [temas, setTemas] = useState(plan.temas);
  const { enviando, error, enviar } = useEnvio();
  const aprobadas = new Set(useDatos<{ materias: number[] }>('/perfil/materias-aprobadas').data?.materias);
  const semestres = c.semestres(usuario.carrera_id);
  const elegidas = new Set(materias);
  const siguiente = (usuario.semestre ?? 0) + 1;
  // Si la administración quita una materia de la malla, quien la tenía elegida la ve aparte.
  const deMiPlan = new Set(semestres.flatMap(([, ms]) => ms.map((m) => m.id)));

  const alternar = (id: number) => setMaterias((ms) => (ms.includes(id) ? ms.filter((x) => x !== id) : [...ms, id]));
  const requisitos = (m: Materia) => {
    const de = (tipo: string) => c.prelaciones.filter((p) => p.carrera_id === usuario.carrera_id && p.materia_id === m.id && p.tipo === tipo && !aprobadas.has(p.requisito_id)).map((p) => c.materia(p.requisito_id)?.nombre);
    const uc = c.plan.find((f) => f.carrera_id === usuario.carrera_id && f.materia_id === m.id)?.uc_requeridas;
    return [de('prelacion').length > 0 && `Pide ${de('prelacion').join(' y ')}`, de('correquisito').length > 0 && `Va junto con ${de('correquisito').join(' y ')}`, uc && `Pide ${uc} UC aprobadas`].filter(Boolean).join('. ');
  };

  return (
    <form
      className="space-y-7"
      onSubmit={(e) => {
        e.preventDefault();
        enviar(async () => {
          await alGuardar({ materias, temas: temas.filter((t) => c.temas.some((x) => x.id === t && elegidas.has(x.materia_id))) });
          avisar('Plan guardado');
        });
      }}
    >
      <section>
        <h2 className="text-2xl">¿Qué vas a cursar en {periodo.nombre}?</h2>
        <p className="mt-1 text-gris">
          {c.nombreDeCarrera(usuario.carrera_id)}. Si marcas en tus{' '}
          <Link href="/ajustes#materias" className={enlace}>
            ajustes
          </Link>{' '}
          las materias que ya aprobaste, la lista distingue lo que te falta de lo que solo hay que repasar.
        </p>
        <div className="mt-4 columns-1 gap-4 md:columns-2">
          {semestres.map(([s, ms]) => {
            const marcadas = ms.filter((m) => elegidas.has(m.id)).length;
            return (
              <details key={s} open={marcadas > 0 || s === siguiente} className="mb-4 break-inside-avoid rounded-lg border border-linea bg-white">
                <summary className="px-4 py-3 font-titulo text-lg font-semibold">
                  Semestre {s}
                  {marcadas > 0 && <span className="ml-2 font-cuerpo text-base font-normal text-verde">{plural(marcadas, 'elegida', 'elegidas')}</span>}
                </summary>
                <div className="space-y-2.5 px-4 pb-4">
                  {ms.map((m) => {
                    const falta = requisitos(m);
                    return (
                      <Casilla key={m.id} checked={elegidas.has(m.id)} disabled={!elegidas.has(m.id) && materias.length >= MAXIMO} onChange={() => alternar(m.id)}>
                        <span className={clsx(elegidas.has(m.id) && 'font-medium')}>{m.nombre}</span>
                        {aprobadas.has(m.id) ? <span className="block text-base text-verde">Ya la aprobaste</span> : falta && <span className="block text-base text-gris">{falta}</span>}
                      </Casilla>
                    );
                  })}
                </div>
              </details>
            );
          })}
        </div>
        {materias.some((id) => !deMiPlan.has(id)) && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {materias
              .filter((id) => !deMiPlan.has(id))
              .map((id) => (
                <li key={id}>
                  <Casilla checked onChange={() => alternar(id)} className="rounded-md border border-linea bg-white px-3 py-1.5">
                    {c.materia(id)?.nombre}
                  </Casilla>
                </li>
              ))}
          </ul>
        )}
      </section>

      {materias.some((id) => c.temasDe(id).length > 0) && (
        <section>
          <h2 className="text-2xl">¿Qué temas te preocupan más?</h2>
          <p className="mt-1 text-gris">Es opcional. Lo que elijas sale primero en la lista.</p>
          <div className="mt-4 space-y-5">
            {materias.map(
              (id) =>
                c.temasDe(id).length > 0 && (
                  <fieldset key={id}>
                    <legend className="mb-2 font-medium">{c.materia(id)?.nombre}</legend>
                    <div className="flex flex-wrap gap-2">
                      {c.temasDe(id).map((t) => (
                        <label key={t.id} className="flex min-h-9 items-center rounded-full border border-gris/40 bg-white px-3.5 py-1 has-checked:border-verde has-checked:bg-verde has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-azul not-has-checked:hover:border-verde">
                          <input type="checkbox" className="sr-only" checked={temas.includes(t.id)} onChange={() => setTemas((ts) => (ts.includes(t.id) ? ts.filter((x) => x !== t.id) : [...ts, t.id]))} />
                          {t.nombre}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ),
            )}
          </div>
        </section>
      )}

      <NotaDeError error={error} />
      <div className="sticky bottom-[calc(4.4rem+env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center gap-3 rounded-lg border border-gris/40 bg-white p-3 shadow-md lg:bottom-5">
        <Boton type="submit" cargando={enviando} disabled={materias.length === 0 && plan.materias.length === 0}>
          Guardar y ver qué repasar
        </Boton>
        {alVolver && (
          <Boton variante="secundario" onClick={alVolver}>
            Volver
          </Boton>
        )}
        <span className="text-gris">{materias.length === 0 ? 'Marca al menos una materia' : materias.length >= MAXIMO ? `Llegaste al máximo de ${MAXIMO} materias` : plural(materias.length, 'materia elegida', 'materias elegidas')}</span>
      </div>
    </form>
  );
}
