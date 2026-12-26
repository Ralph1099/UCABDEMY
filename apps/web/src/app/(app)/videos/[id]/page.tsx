'use client';
import { EyeOff, MessageCircleQuestionMark, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useRef, useState } from 'react';
import { Comentarios } from '@/componentes/comentarios';
import { Denunciar } from '@/componentes/denunciar';
import { Confirmar, Dialogo } from '@/componentes/dialogo';
import { PonerEstrellas, Valoracion } from '@/componentes/estrellas';
import { Autoria, Lugar, TarjetaVideo } from '@/componentes/fichas';
import { CamposDeContenido, type DatosDeContenido } from '@/componentes/ficha-contenido';
import { moderar, Ocultar } from '@/componentes/moderar';
import { useAvisar } from '@/componentes/proveedores';
import { type ControlDeVideo, Reproductor } from '@/componentes/reproductor';
import { Transcripcion } from '@/componentes/transcripcion';
import { Barra, Boton, enlace, Espera, Nota, NotaDeError } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { fecha } from '@/lib/fechas';
import { esAdmin, useUsuario } from '@/lib/sesion';
import { plural } from '@/lib/textos';
import type { Video } from '@/lib/tipos';

const enMarcha = (v?: Video) => !!v && (v.estado === 'en_proceso' || (v.estado === 'publicado' && ['pendiente', 'en_proceso'].includes(v.transcripcion)));

export default function Pagina() {
  return (
    <Suspense>
      <PaginaDeVideo />
    </Suspense>
  );
}

function PaginaDeVideo() {
  const { id } = useParams<{ id: string }>();
  const t = useSearchParams().get('t');
  const { data: video, error, mutate } = useDatos<Video>(`/videos/${id}`, { refreshInterval: (v) => (enMarcha(v) ? 4000 : 0), revalidateOnFocus: false });
  if (!video) return <Espera error={error} alReintentar={() => mutate()} filas={2} alto="h-64" />;
  return <DetalleDeVideo key={`${id}-${t}`} video={video} inicio={t !== null ? Number(t) || 0 : video.ultimo_segundo > 5 ? video.ultimo_segundo : 0} alCambiar={() => mutate()} />;
}

function DetalleDeVideo({ video, inicio, alCambiar }: { video: Video; inicio: number; alCambiar: () => Promise<unknown> }) {
  const usuario = useUsuario();
  const router = useRouter();
  const avisar = useAvisar();
  const reproductor = useRef<ControlDeVideo>(null);
  const [comienzo] = useState(inicio);
  const [segundo, setSegundo] = useState(0);
  const [ventana, setVentana] = useState<'editar' | 'borrar' | 'ocultar' | null>(null);
  const [masTexto, setMasTexto] = useState(false);
  const { enviando, error, enviar } = useEnvio();
  const alTiempo = useCallback((s: number) => setSegundo(Math.floor(s)), []);
  const irA = useCallback((s: number) => reproductor.current?.irA(s), []);
  const listo = video.estado === 'publicado' || (video.estado === 'oculto' && video.calidades.length > 0);
  const propio = video.autor.id === usuario.id;
  const admin = esAdmin(usuario);

  const reprocesar = () =>
    enviar(async () => {
      await pedir('POST', `/videos/${video.id}/reproceso`);
      await alCambiar();
    });

  return (
    <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 space-y-5">
        {video.estado === 'oculto' && (
          <Nota tipo="cuidado" titulo="La administración ocultó este video">
            <p>Solo lo ven quien lo publicó y la administración.</p>
            {admin && (
              <Boton
                tamano="chico"
                variante="secundario"
                className="mt-2"
                cargando={enviando}
                onClick={() =>
                  enviar(async () => {
                    await moderar('video', video.id, 'mostrar');
                    await alCambiar();
                    avisar('Se muestra otra vez');
                  })
                }
              >
                Volver a mostrar
              </Boton>
            )}
          </Nota>
        )}
        {listo ? (
          <Reproductor ref={reproductor} video={video} inicio={comienzo} alTiempo={alTiempo} />
        ) : video.estado === 'error' ? (
          <Nota tipo="error" titulo="No se pudo publicar este video">
            <p>{video.error}</p>
            <Boton tamano="chico" variante="secundario" className="mt-2" cargando={enviando} onClick={reprocesar}>
              <RotateCcw aria-hidden className="size-4" /> Intentar otra vez
            </Boton>
          </Nota>
        ) : (
          <div className="flex aspect-video flex-col items-center justify-center gap-4 rounded-lg bg-verde px-6 text-center text-white" role="status">
            <p className="font-titulo text-xl font-semibold">Estamos preparando tu video</p>
            <div className="w-full max-w-xs">
              <Barra valor={video.progreso} etiqueta="Conversión del video" />
            </div>
            <p className="max-w-prose text-white/85">Puedes salir de esta página. Te avisamos cuando esté publicado.</p>
          </div>
        )}

        <div>
          <h1 className="text-2xl sm:text-3xl">{video.titulo}</h1>
          <p className="mt-1">
            <Link href={`/biblioteca?materia=${video.materia_id}${video.tema_id ? `&tema=${video.tema_id}` : ''}`} className="hover:underline">
              <Lugar de={video} />
            </Link>
          </p>
          <p className="flex flex-wrap items-center gap-x-4 text-gris">
            <Autoria persona={video.autor} />
            {video.publicado_en && <span>{fecha(video.publicado_en)}</span>}
            <span>{plural(video.vistas, 'vista', 'vistas')}</span>
            <Valoracion promedio={video.valoracion} votos={video.votos} />
          </p>
        </div>

        {video.descripcion && (
          <div>
            <p className={`max-w-prose whitespace-pre-wrap ${masTexto ? '' : 'line-clamp-4'}`}>{video.descripcion}</p>
            {video.descripcion.length > 320 && (
              <button type="button" className={enlace} onClick={() => setMasTexto(!masTexto)}>
                {masTexto ? 'Mostrar menos' : 'Leer todo'}
              </button>
            )}
          </div>
        )}

        <NotaDeError error={error} />
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-y border-linea py-3">
          {listo && !propio ? (
            <div>
              <p className="font-medium">¿Te ayudó?</p>
              <PonerEstrellas
                etiqueta="Tu valoración"
                valor={video.mi_valoracion}
                alCambiar={(puntaje) =>
                  enviar(async () => {
                    await pedir('PUT', `/videos/${video.id}/valoracion`, { puntaje });
                    await alCambiar();
                  })
                }
              />
            </div>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap items-center gap-1">
            {listo && (
              <Link href={`/asistente?materia=${video.materia_id}`} className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-verde hover:bg-verde-claro">
                <MessageCircleQuestionMark aria-hidden className="size-4.5" /> Preguntar al asistente
              </Link>
            )}
            {video.puede_editar && (
              <>
                {['error', 'sin_voz'].includes(video.transcripcion) && listo && (
                  <Boton variante="suave" tamano="chico" cargando={enviando} onClick={reprocesar}>
                    <RotateCcw aria-hidden className="size-4" /> Repetir la transcripción
                  </Boton>
                )}
                <Boton variante="suave" tamano="chico" onClick={() => setVentana('editar')}>
                  <Pencil aria-hidden className="size-4" /> Editar
                </Boton>
                <Boton variante="suave" tamano="chico" onClick={() => setVentana('borrar')}>
                  <Trash2 aria-hidden className="size-4" /> Borrar
                </Boton>
              </>
            )}
            {admin && !propio && video.estado === 'publicado' && (
              <Boton variante="suave" tamano="chico" onClick={() => setVentana('ocultar')}>
                <EyeOff aria-hidden className="size-4" /> Ocultar
              </Boton>
            )}
            {!propio && !admin && <Denunciar tipo="video" id={video.id} />}
          </div>
        </div>

        {listo && <Comentarios video={video} segundo={segundo} irA={irA} />}
      </div>

      <aside className="min-w-0 space-y-6">
        {listo && <Transcripcion video={video} segundo={segundo} irA={irA} />}
        {video.cursos.length > 0 && (
          <section>
            <h2 className="mb-2 text-lg">Forma parte de</h2>
            {video.cursos.map((c) => (
              <Link key={c.id} href={`/cursos/${c.id}`} className={`${enlace} block`}>
                {c.titulo}
              </Link>
            ))}
          </section>
        )}
        {video.relacionados.length > 0 && (
          <section>
            <h2 className="mb-3 text-lg">De la misma materia</h2>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-1">
              {video.relacionados.slice(0, 4).map((v) => (
                <TarjetaVideo key={v.id} video={v} />
              ))}
            </div>
          </section>
        )}
      </aside>

      {ventana === 'editar' && <Editar video={video} alCerrar={() => setVentana(null)} alGuardar={alCambiar} />}
      {ventana === 'ocultar' && <Ocultar tipo="video" id={video.id} autor={video.autor.nombre} alCerrar={() => setVentana(null)} alOcultar={alCambiar} />}
      {ventana === 'borrar' && (
        <Confirmar
          titulo="¿Borrar este video?"
          accion="Borrar el video"
          peligro
          alCerrar={() => setVentana(null)}
          alConfirmar={async () => {
            await pedir('DELETE', `/videos/${video.id}`);
            avisar('Video borrado');
            router.push('/biblioteca');
          }}
        >
          <p>Se borran también sus comentarios, valoraciones y transcripción. No se puede deshacer.</p>
        </Confirmar>
      )}
    </div>
  );
}

function Editar({ video, alCerrar, alGuardar }: { video: Video; alCerrar: () => void; alGuardar: () => Promise<unknown> }) {
  const [datos, setDatos] = useState<DatosDeContenido>({ titulo: video.titulo, descripcion: video.descripcion, materia_id: video.materia_id, tema_id: video.tema_id, introductorio: video.introductorio });
  const { enviando, error, enviar, campo } = useEnvio();
  return (
    <Dialogo titulo="Editar el video" alCerrar={alCerrar} ancho="max-w-xl">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          enviar(async () => {
            await pedir('PATCH', `/videos/${video.id}`, datos);
            await alGuardar();
            alCerrar();
          });
        }}
      >
        <CamposDeContenido datos={datos} alCambiar={setDatos} campo={campo} esVideo />
        <NotaDeError error={error} />
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>
            Volver
          </Boton>
          <Boton type="submit" cargando={enviando}>
            Guardar
          </Boton>
        </div>
      </form>
    </Dialogo>
  );
}
