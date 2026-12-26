'use client';
import { CircleCheck, FileText, Video } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { CamposDeContenido, type DatosDeContenido } from '@/componentes/ficha-contenido';
import { useAvisar } from '@/componentes/proveedores';
import { Barra, Boton, Encabezado, Nota, NotaDeError, Opciones, Panel } from '@/componentes/ui';
import { ErrorApi, pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { olvidarSubida, subirArchivo } from '@/lib/subida';
import { peso } from '@/lib/textos';

export default function Pagina() {
  return (
    <Suspense>
      <Subir />
    </Suspense>
  );
}

function Subir() {
  const router = useRouter();
  const avisar = useAvisar();
  const q = useSearchParams();
  const tipo = q.get('tipo') === 'documento' ? 'material' : 'video';
  const esVideo = tipo === 'video';
  const [archivo, setArchivo] = useState<File | null>(null);
  const [avance, setAvance] = useState(0);
  const [fallo, setFallo] = useState<ErrorApi | null>(null);
  const [datos, setDatos] = useState<DatosDeContenido>({ titulo: '', descripcion: '', materia_id: Number(q.get('materia')) || null, tema_id: null });
  const carga = useRef<{ promesa: Promise<string>; cancelar: AbortController } | null>(null);
  const { enviando, error, enviar, campo } = useEnvio();
  const { data: espacio } = useDatos<{ usado: number; limite: number }>('/espacio');
  const subiendo = !!archivo && avance < 1 && !fallo;

  useEffect(() => () => carga.current?.cancelar.abort(), []);
  useEffect(() => {
    if (!subiendo && !enviando) return;
    const avisarSalida = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisarSalida);
    return () => window.removeEventListener('beforeunload', avisarSalida);
  }, [subiendo, enviando]);

  const elegir = (nuevo: File | undefined) => {
    if (!nuevo) return;
    carga.current?.cancelar.abort();
    const cancelar = new AbortController();
    setArchivo(nuevo);
    setAvance(0);
    setFallo(null);
    if (!datos.titulo) setDatos({ ...datos, titulo: nuevo.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 160) });
    // La carga empieza de una vez, mientras la persona llena la ficha.
    const promesa = subirArchivo(nuevo, tipo, setAvance, cancelar.signal);
    promesa.then(() => setAvance(1)).catch((e) => !cancelar.signal.aborted && setFallo(e instanceof ErrorApi ? e : new ErrorApi(0, 'error', 'No se pudo leer el archivo.')));
    carga.current = { promesa, cancelar };
  };

  const cambiarTipo = (nuevo: 'video' | 'material') => {
    carga.current?.cancelar.abort();
    setArchivo(null);
    setFallo(null);
    router.replace(nuevo === 'video' ? '/subir' : '/subir?tipo=documento');
  };

  return (
    <div className="mx-auto max-w-2xl">
      <Encabezado titulo={esVideo ? 'Subir un video' : 'Subir un documento'} />
      <Opciones etiqueta="Qué vas a subir" oculta valor={tipo} alCambiar={cambiarTipo} opciones={[['video', <><Video key="i" aria-hidden className="size-4.5" /> Video</>], ['material', <><FileText key="i" aria-hidden className="size-4.5" /> Documento PDF</>]]} className="mb-5" />
      <Panel>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            enviar(async () => {
              const subida_id = await carga.current!.promesa;
              const { id } = await pedir<{ id: string }>('POST', esVideo ? '/videos' : '/materiales', { ...datos, subida_id });
              olvidarSubida(archivo!, tipo);
              if (esVideo) return router.push(`/videos/${id}`);
              avisar('Documento recibido. Aparece en la biblioteca cuando termine de leerse.');
              router.push('/biblioteca?tipo=documentos');
            });
          }}
        >
          <div>
            <label className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed border-gris/45 px-4 py-7 text-center hover:border-verde hover:bg-verde-claro/50 has-focus-visible:outline-3 has-focus-visible:outline-azul" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); elegir(e.dataTransfer.files[0]); }}>
              <input type="file" accept={esVideo ? 'video/*,.mkv' : 'application/pdf'} className="sr-only" onChange={(e) => elegir(e.target.files?.[0])} />
              {archivo ? (
                <>
                  <span className="font-medium break-all">{archivo.name}</span>
                  <span className="text-gris">{peso(archivo.size)}. Toca para cambiarlo.</span>
                </>
              ) : (
                <>
                  <span className="font-medium text-verde">Elige un archivo</span>
                  <span className="text-gris">{esVideo ? 'o arrástralo aquí. También puedes grabarlo con el teléfono.' : 'o arrástralo aquí. Solo PDF, hasta 30 MB.'}</span>
                </>
              )}
            </label>
            {archivo && !fallo && (
              <div className="mt-3" role="status">
                {avance < 1 ? (
                  <>
                    <Barra valor={avance * 100} etiqueta="Avance de la carga" />
                    <p className="mt-1 text-gris">Subiendo: {Math.floor(avance * 100)} %. Si se corta la conexión, continúa sola.</p>
                  </>
                ) : (
                  <p className="flex items-center gap-1.5 text-verde">
                    <CircleCheck aria-hidden className="size-5" /> Archivo recibido
                  </p>
                )}
              </div>
            )}
            {fallo && <NotaDeError error={fallo} className="mt-3" />}
            {espacio && !archivo && (
              <p className="mt-2 text-gris">
                {espacio.usado < espacio.limite
                  ? `Te quedan ${peso(espacio.limite - espacio.usado)} de ${peso(espacio.limite)} para tus videos y documentos.`
                  : `Ya ocupaste los ${peso(espacio.limite)} que tienes para videos y documentos. Borra alguno para subir otro.`}
              </p>
            )}
          </div>

          <CamposDeContenido datos={datos} alCambiar={setDatos} campo={campo} esVideo={esVideo} ejemplo={esVideo ? 'Integración por partes con dos ejemplos' : 'Guía de ejercicios de matrices'} />

          <Nota tipo="cuidado">
            Publica solo material tuyo o que tengas permiso de compartir. No subas exámenes ni tareas que todavía se estén aplicando.
          </Nota>
          <NotaDeError error={error} />
          <Boton type="submit" disabled={!archivo || !!fallo} cargando={enviando} className="w-full">
            {enviando && avance < 1 ? 'Se publica al terminar la carga' : 'Publicar'}
          </Boton>
          {esVideo && <p className="text-gris">Después de publicarlo, el sistema crea una versión ligera para conexiones lentas y escribe los subtítulos.</p>}
        </form>
      </Panel>
    </div>
  );
}
