'use client';
import { Play } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { useAvisar } from '@/componentes/proveedores';
import { type ControlDeVideo, Reproductor } from '@/componentes/reproductor';
import { Boton, Encabezado, EnlaceBoton, Espera, Nota, NotaDeError } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { reloj } from '@/lib/fechas';
import type { Segmento, Video } from '@/lib/tipos';

export default function CorregirTranscripcion() {
  const { id } = useParams<{ id: string }>();
  const { data: video, error } = useDatos<Video>(`/videos/${id}`, { revalidateOnFocus: false });
  const texto = useDatos<{ segmentos: Segmento[] }>(`/videos/${id}/transcripcion`, { revalidateOnFocus: false });
  if (!video || !texto.data) return <Espera error={error ?? texto.error} />;
  if (!video.puede_corregir) return <Nota tipo="error">Solo quien publicó el video y los tutores de la materia pueden corregir la transcripción.</Nota>;
  return <Editor video={video} segmentos={texto.data.segmentos} />;
}

function Editor({ video, segmentos }: { video: Video; segmentos: Segmento[] }) {
  const router = useRouter();
  const avisar = useAvisar();
  const reproductor = useRef<ControlDeVideo>(null);
  const [textos, setTextos] = useState(() => segmentos.map((s) => s.texto));
  const { enviando, error, enviar } = useEnvio();
  const cambios = textos.filter((t, i) => t !== segmentos[i]!.texto).length;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        enviar(async () => {
          await pedir('PUT', `/videos/${video.id}/transcripcion`, { textos });
          avisar('Transcripción corregida. La búsqueda y el asistente ya usan el texto nuevo.');
          router.push(`/videos/${video.id}`);
        });
      }}
    >
      <Encabezado
        titulo="Corregir la transcripción"
        accion={
          <>
            <EnlaceBoton href={`/videos/${video.id}`} variante="secundario">
              Volver al video
            </EnlaceBoton>
            <Boton type="submit" cargando={enviando} disabled={cambios === 0}>
              Guardar{cambios > 0 && ` (${cambios})`}
            </Boton>
          </>
        }
      >
        Este texto alimenta los subtítulos, la búsqueda y el asistente. Revisa sobre todo las fórmulas. Si dejas una frase vacía, se quita.
      </Encabezado>
      <NotaDeError error={error} className="mb-4" />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <div className="lg:sticky lg:top-6 lg:self-start">
          <Reproductor ref={reproductor} video={video} inicio={0} alTiempo={() => {}} />
        </div>
        <ol className="space-y-2">
          {segmentos.map((s, i) => (
            <li key={s.inicio} className="flex items-start gap-2">
              <button type="button" onClick={() => reproductor.current?.irA(s.inicio)} aria-label={`Escuchar desde ${reloj(s.inicio)}`} className="mt-1.5 inline-flex w-17 shrink-0 items-center gap-1 rounded bg-verde-claro px-1.5 py-1 font-medium text-verde tabular-nums hover:bg-verde hover:text-white">
                <Play aria-hidden className="size-3 fill-current" />
                {reloj(s.inicio)}
              </button>
              <textarea
                aria-label={`Texto en ${reloj(s.inicio)}`}
                rows={2}
                maxLength={2000}
                value={textos[i]}
                onChange={(e) => setTextos(textos.map((t, j) => (j === i ? e.target.value : t)))}
                className={`block w-full rounded-md border bg-white px-3 py-2 ${textos[i] !== s.texto ? 'border-amarillo bg-amarillo-claro/40' : 'border-gris/50'}`}
              />
            </li>
          ))}
        </ol>
      </div>
    </form>
  );
}
