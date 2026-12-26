'use client';
import { ArrowRight, Video } from 'lucide-react';
import Link from 'next/link';
import { FilaTutoria, TarjetaVideo } from '@/componentes/fichas';
import { Encabezado, EnlaceBoton, enlace, Espera, Nota, Panel, Vacio } from '@/componentes/ui';
import { abreEn, useAhora } from '@/lib/ahora';
import { useDatos } from '@/lib/api';
import { hora } from '@/lib/fechas';
import { esAdmin, esTutor, useUsuario } from '@/lib/sesion';
import type { FichaTutoria, FichaVideo } from '@/lib/tipos';

interface MisMaterias {
  momento: 'cursando' | 'siguiente' | 'sin_semestre' | 'completo';
  semestre: number | null;
  periodo: string;
  materias: { id: number; nombre: string }[];
  videos: FichaVideo[];
}

type Recomendaciones = { contenido: { tipo: 'video' | 'material'; id: string; titulo: string; materia: string; razon: string }[] };

export default function Inicio() {
  const usuario = useUsuario();
  const ahora = useAhora();
  const inscritas = useDatos<{ tutorias: FichaTutoria[] }>('/tutorias?vista=inscritas&limite=5');
  const imparto = useDatos<{ tutorias: FichaTutoria[] }>(esTutor(usuario) ? '/tutorias?vista=imparto&limite=5' : null);
  const continuar = useDatos<{ videos: (FichaVideo & { ultimo_segundo: number })[] }>('/videos/continuar');
  const planes = useDatos<{ periodos: { id: string; nombre: string; materias: number }[] }>('/planificacion');
  const plan = planes.data?.periodos.find((p) => p.materias > 0);
  const sugerido = useDatos<Recomendaciones>(plan ? `/planificacion/${plan.id}/recomendaciones` : null);
  const encuesta = useDatos<{ abierta: boolean; mi_respuesta: object | null }>(esAdmin(usuario) ? null : '/encuesta');

  const agenda = [...(imparto.data?.tutorias ?? []), ...(inscritas.data?.tutorias ?? [])].sort((a, b) => a.inicio.localeCompare(b.inicio));
  const abierta = agenda.find((t) => t.modalidad === 'en_linea' && t.mi_estado !== 'en_espera' && abreEn(t.inicio) < ahora && Date.parse(t.fin) > ahora);
  const enCurso = continuar.data?.videos ?? [];

  return (
    <>
      <Encabezado titulo={`Hola, ${usuario.nombre}`} accion={<EnlaceBoton href="/asistente">Preguntar al asistente</EnlaceBoton>} />

      <div className="space-y-6">
        {abierta && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg bg-verde p-5 text-white">
            <Video aria-hidden className="size-8 text-amarillo" />
            <div className="min-w-0 flex-1 basis-60">
              <p className="font-titulo text-xl font-semibold">{abierta.titulo}</p>
              <p className="text-white/85">La sala está abierta hasta las {hora(abierta.fin)}</p>
            </div>
            <EnlaceBoton href={`/sala/${abierta.id}`} className="bg-amarillo! text-tinta! hover:bg-[#ffcb3d]!">
              Entrar a la sala
            </EnlaceBoton>
          </div>
        )}
        {encuesta.data?.abierta && !encuesta.data.mi_respuesta && (
          <Nota titulo="Cuéntanos cómo te fue con la plataforma">
            Son diez frases y toma dos minutos.{' '}
            <Link href="/encuesta" className={enlace}>
              Responder la encuesta
            </Link>
          </Nota>
        )}

        <Panel titulo="Tu agenda" accion={<Link href="/tutorias" className={enlace}>Ver todas las tutorías</Link>} className="px-0! pb-0! [&>div:first-child]:px-5">
          {inscritas.isLoading || imparto.isLoading ? (
            <div className="px-5 pb-5"><Espera filas={2} alto="h-14" /></div>
          ) : agenda.length > 0 ? (
            <div className="border-t border-linea">{agenda.slice(0, 5).map((t) => <FilaTutoria key={t.id} t={t} yo={usuario.id} conDia />)}</div>
          ) : (
            <p className="px-5 pb-5 text-gris">No tienes tutorías próximas. En la agenda puedes reservar un cupo o pedir una sobre el tema que necesites.</p>
          )}
        </Panel>

        {enCurso.length > 0 && (
          <section>
            <h2 className="mb-3 text-xl">Sigue donde quedaste</h2>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {enCurso.slice(0, 4).map((v) => (
                <TarjetaVideo key={v.id} video={v} progreso={(100 * v.ultimo_segundo) / (v.duracion_s || 1)} />
              ))}
            </div>
          </section>
        )}

        {plan && sugerido.data && sugerido.data.contenido.length > 0 ? (
          <Panel titulo={`Para preparar ${plan.nombre}`} accion={<Link href={`/planificacion?periodo=${plan.id}`} className={enlace}>Ver la lista completa</Link>}>
            <ul className="divide-y divide-linea">
              {sugerido.data.contenido.slice(0, 4).map((r) => (
                <li key={r.id} className="py-2.5">
                  <Link href={r.tipo === 'video' ? `/videos/${r.id}` : `/api/materiales/${r.id}/archivo`} className="font-medium hover:underline">
                    {r.titulo}
                  </Link>
                  <p className="text-gris">{r.razon}</p>
                </li>
              ))}
            </ul>
          </Panel>
        ) : (
          planes.data && !plan && (
            <Panel titulo="Prepara el próximo semestre">
              <p className="text-gris">Marca las materias que vas a cursar y te mostramos qué ver y qué repasar antes de empezar.</p>
              <Link href="/planificacion" className={`${enlace} mt-2 inline-flex items-center gap-1`}>
                Elegir materias <ArrowRight aria-hidden className="size-4" />
              </Link>
            </Panel>
          )
        )}

        {(!esAdmin(usuario) || usuario.semestre) && <VideosDeMisMaterias />}
      </div>
    </>
  );
}

/** Videos de lo que está cursando. Cuando ya aprobó lo que planificó, los del siguiente. */
function VideosDeMisMaterias() {
  const { data, error, mutate } = useDatos<MisMaterias>('/videos/mis-materias');
  if (!data) return <Espera error={error} alReintentar={() => mutate()} filas={1} alto="h-48" />;
  const { momento, semestre, periodo, materias, videos } = data;
  if (momento === 'sin_semestre' || momento === 'completo') {
    return (
      <Panel titulo="Videos de tus materias">
        <p className="text-gris">{momento === 'completo' ? 'Ya aprobaste las materias de tu semestre y no queda otro en la malla. Si no es así, revisa tus ajustes.' : 'Dinos en qué semestre vas y aquí salen los videos de tus materias.'}</p>
        <Link href="/ajustes" className={`${enlace} mt-2 inline-flex items-center gap-1`}>
          {momento === 'completo' ? 'Revisar mis ajustes' : 'Indicar mi semestre'} <ArrowRight aria-hidden className="size-4" />
        </Link>
      </Panel>
    );
  }
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-80">
          <h2 className="text-xl">{momento === 'cursando' ? 'Videos de las materias que cursas' : 'Videos para tu próximo semestre'}</h2>
          <p className="text-gris">
            {semestre ? `Semestre ${semestre}` : `Tu plan de ${periodo}`}:{' '}
            {materias.map((m, i) => (
              <span key={m.id}>
                {i > 0 && ', '}
                <Link href={`/biblioteca?materia=${m.id}`} className="hover:underline">
                  {m.nombre}
                </Link>
              </span>
            ))}
            .
          </p>
        </div>
        <Link href="/biblioteca" className={enlace}>
          Ir a la biblioteca
        </Link>
      </div>
      {videos.length > 0 ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {videos.map((v) => (
            <TarjetaVideo key={v.id} video={v} />
          ))}
        </div>
      ) : (
        <Vacio titulo="Todavía no hay videos de estas materias" accion={<EnlaceBoton href="/tutorias/pedir" variante="secundario">Pedir una tutoría</EnlaceBoton>}>
          Cuando alguien publique uno, aparece aquí.
        </Vacio>
      )}
      {momento === 'cursando' && (
        <p className="mt-4 text-gris">
          ¿Ya terminaste el semestre?{' '}
          <Link href="/ajustes#materias" className={enlace}>
            Marca las materias que aprobaste
          </Link>{' '}
          y pasas al siguiente.
        </p>
      )}
    </section>
  );
}
