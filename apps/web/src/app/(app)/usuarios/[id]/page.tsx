'use client';
import { ShieldCheck } from 'lucide-react';
import { useParams } from 'next/navigation';
import { Valoracion } from '@/componentes/estrellas';
import { FilaTutoria, TarjetaCurso, TarjetaVideo } from '@/componentes/fichas';
import { Cifra, Cifras } from '@/componentes/graficos';
import { Avatar, EnlaceBoton, Espera, Etiqueta, Panel, Vacio } from '@/componentes/ui';
import { consulta, useDatos } from '@/lib/api';
import { useUsuario } from '@/lib/sesion';
import { nombreCompleto, numero, plural, ROLES } from '@/lib/textos';
import type { FichaCurso, FichaTutoria, FichaVideo, Persona, Rol } from '@/lib/tipos';

interface Perfil extends Persona {
  rol: Rol;
  semestre: number | null;
  biografia: string;
  carrera: string | null;
  materias: { id: number; nombre: string }[];
  cifras: { videos: number; vistas: number; valoracion_videos: number | null; votos_videos: number; sesiones: number; estudiantes: number; valoracion_tutorias: number | null; votos_tutorias: number };
}

export default function PerfilPublico() {
  const { id } = useParams<{ id: string }>();
  const yo = useUsuario();
  const { data: p, error, mutate } = useDatos<Perfil>(`/usuarios/${id}`);
  const videos = useDatos<{ total: number; videos: FichaVideo[] }>(`/videos${consulta({ autor: id })}`).data;
  const cursos = useDatos<{ cursos: FichaCurso[] }>(`/cursos${consulta({ autor: id })}`).data?.cursos ?? [];
  const tutorias = useDatos<{ tutorias: FichaTutoria[] }>(p && p.materias.length > 0 ? `/tutorias${consulta({ tutor: id, limite: 5 })}` : null).data?.tutorias ?? [];
  if (!p) return <Espera error={error} alReintentar={() => mutate()} />;
  const { cifras } = p;
  const propio = p.id === yo.id;
  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start gap-x-6 gap-y-4">
        <Avatar persona={p} tamano="size-24 text-3xl" />
        <div className="min-w-0 flex-1 basis-72">
          <h1 className="text-3xl">{nombreCompleto(p)}</h1>
          <p className="text-gris">{[p.rol === 'administrador' ? ROLES.administrador : null, p.carrera, p.semestre && `Semestre ${p.semestre}`].filter(Boolean).join(', ')}</p>
          {p.materias.length > 0 && (
            <ul aria-label="Materias en las que es tutor verificado" className="mt-2 flex flex-wrap gap-1.5">
              {p.materias.map((m) => (
                <li key={m.id}>
                  <Etiqueta tono="verde">
                    <ShieldCheck aria-hidden className="size-4" /> Tutor de {m.nombre}
                  </Etiqueta>
                </li>
              ))}
            </ul>
          )}
          {p.biografia && <p className="mt-3 max-w-prose whitespace-pre-line">{p.biografia}</p>}
        </div>
        {propio && (
          <EnlaceBoton href="/ajustes" variante="secundario">
            Editar perfil
          </EnlaceBoton>
        )}
      </header>

      <Cifras className="sm:grid-cols-3">
        <Cifra nombre="Videos publicados" valor={numero(cifras.videos)} detalle={cifras.vistas > 0 ? plural(cifras.vistas, 'vista', 'vistas') : undefined} />
        <Cifra nombre="Tutorías impartidas" valor={numero(cifras.sesiones)} detalle={cifras.estudiantes > 0 ? `${plural(cifras.estudiantes, 'estudiante', 'estudiantes')} con asistencia` : undefined} />
        <div className="bg-white px-5 py-4">
          <dt className="text-gris">Valoraciones recibidas</dt>
          <dd className="mt-1 space-y-0.5">
            <span className="flex justify-between gap-3">
              Videos <Valoracion promedio={cifras.valoracion_videos} votos={cifras.votos_videos} />
            </span>
            <span className="flex justify-between gap-3">
              Tutorías <Valoracion promedio={cifras.valoracion_tutorias} votos={cifras.votos_tutorias} />
            </span>
          </dd>
        </div>
      </Cifras>

      {tutorias.length > 0 && (
        <Panel titulo="Próximas tutorías" className="px-0! pb-0! [&>div:first-child]:px-5">
          <div className="border-t border-linea">
            {tutorias.map((t) => (
              <FilaTutoria key={t.id} t={t} yo={yo.id} conDia />
            ))}
          </div>
        </Panel>
      )}

      {cursos.length > 0 && (
        <section>
          <h2 className="mb-3 text-xl">Cursos</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            {cursos.map((c) => (
              <TarjetaCurso key={c.id} curso={c} />
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-xl">Videos</h2>
        {!videos ? (
          <Espera filas={1} alto="h-48" />
        ) : videos.videos.length === 0 ? (
          <Vacio titulo={propio ? 'Todavía no has publicado videos' : 'Todavía no ha publicado videos'} accion={propio && <EnlaceBoton href="/subir">Subir un video</EnlaceBoton>} />
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {videos.videos.map((v) => (
              <TarjetaVideo key={v.id} video={v} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
