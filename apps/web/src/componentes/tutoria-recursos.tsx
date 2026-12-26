'use client';
import { Download, Trash2, Upload } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { fecha, hora, reloj } from '@/lib/fechas';
import { peso } from '@/lib/textos';
import type { Grabacion, Tutoria } from '@/lib/tipos';
import { Confirmar, Dialogo } from './dialogo';
import { CamposDeContenido, type DatosDeContenido } from './ficha-contenido';
import { useAvisar } from './proveedores';
import { Boton, Casilla, enlace, Espera, Nota, NotaDeError, Panel } from './ui';

interface Recursos {
  pizarra: { elementos: number; actualizada_en: string } | null;
  grabaciones: Grabacion[];
}

/** Lo que quedó de una tutoría en línea: la pizarra en PDF y las grabaciones. */
export function RecursosDeTutoria({ t }: { t: Tutoria }) {
  const { data, error, mutate } = useDatos<Recursos>(`/tutorias/${t.id}/recursos`, { refreshInterval: (d) => (d?.grabaciones.some((g) => g.estado === 'en_proceso') ? 5000 : 0) });
  const [ventana, setVentana] = useState<{ tipo: 'publicar' | 'borrar'; g: Grabacion } | null>(null);
  const descarga = useEnvio();
  const terminada = t.estado === 'finalizada';
  if (!data) return error ? <Espera error={error} /> : null;
  if (!data.pizarra && data.grabaciones.length === 0) {
    return terminada ? (
      <Panel titulo="Grabación y pizarra">
        <p className="text-gris">Esta tutoría no dejó grabación ni apuntes en la pizarra.</p>
      </Panel>
    ) : null;
  }

  return (
    <Panel titulo="Grabación y pizarra" className="space-y-5">
      {data.pizarra && (
        <div>
          <Boton
            variante="secundario"
            cargando={descarga.enviando}
            onClick={() =>
              descarga.enviar(async () => {
                const { descargarPizarra } = await import('@/lib/pizarra-pdf');
                await descargarPizarra(t.id, t.inicio);
              })
            }
          >
            <Download aria-hidden className="size-4.5" /> Descargar la pizarra en PDF
          </Boton>
          <NotaDeError error={descarga.error} className="mt-2" />
        </div>
      )}
      {data.grabaciones.map((g) => (
        <div key={g.id}>
          {g.estado === 'lista' ? (
            <>
              <video controls playsInline preload="metadata" src={`/api/grabaciones/${g.id}/medio`} className="aspect-video w-full rounded-lg bg-black" aria-label={`Grabación de ${t.titulo}`} />
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-gris">
                <span>
                  {fecha(g.iniciada_en)}, {hora(g.iniciada_en)}
                </span>
                {g.duracion_s && <span>{reloj(g.duracion_s)}</span>}
                {g.tamano && <span>{peso(g.tamano)}</span>}
                <a href={`/api/grabaciones/${g.id}/medio`} download={`${t.titulo}.mp4`} className={enlace}>
                  Descargar
                </a>
                {g.video_id && (
                  <Link href={`/videos/${g.video_id}`} className={enlace}>
                    Ver en la biblioteca
                  </Link>
                )}
              </div>
              {t.dirige && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {!g.video_id && (
                    <Boton variante="secundario" tamano="chico" onClick={() => setVentana({ tipo: 'publicar', g })}>
                      <Upload aria-hidden className="size-4" /> Publicar en la biblioteca
                    </Boton>
                  )}
                  <Boton variante="suave" tamano="chico" onClick={() => setVentana({ tipo: 'borrar', g })}>
                    <Trash2 aria-hidden className="size-4" /> Borrar
                  </Boton>
                </div>
              )}
            </>
          ) : g.estado === 'error' ? (
            <Nota tipo="error">{g.error ?? 'No se pudo preparar la grabación.'}</Nota>
          ) : (
            <Nota titulo="Estamos preparando la grabación">Suele tardar unos minutos. Aparecerá aquí sola.</Nota>
          )}
        </div>
      ))}
      {ventana?.tipo === 'publicar' && <PublicarGrabacion t={t} g={ventana.g} alCerrar={() => setVentana(null)} alPublicar={() => mutate()} />}
      {ventana?.tipo === 'borrar' && (
        <Confirmar
          titulo="¿Borrar la grabación?"
          accion="Borrar la grabación"
          peligro
          alCerrar={() => setVentana(null)}
          alConfirmar={async () => {
            await pedir('DELETE', `/grabaciones/${ventana.g.id}`);
            await mutate();
          }}
        >
          <p>Quienes se inscribieron ya no podrán verla.{ventana.g.video_id && ' El video que publicaste en la biblioteca se conserva.'}</p>
        </Confirmar>
      )}
    </Panel>
  );
}

function PublicarGrabacion({ t, g, alCerrar, alPublicar }: { t: Tutoria; g: Grabacion; alCerrar: () => void; alPublicar: () => Promise<unknown> }) {
  const [datos, setDatos] = useState<DatosDeContenido>({ titulo: t.titulo, descripcion: t.descripcion, materia_id: t.materia_id, tema_id: t.tema_id });
  const [autorizado, setAutorizado] = useState(false);
  const { enviando, error, enviar, campo } = useEnvio();
  const avisar = useAvisar();
  return (
    <Dialogo titulo="Publicar la grabación" alCerrar={alCerrar} ancho="max-w-xl">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          enviar(async () => {
            await pedir('POST', `/grabaciones/${g.id}/publicacion`, { ...datos, con_autorizacion: autorizado });
            await alPublicar();
            avisar('La grabación se está preparando para la biblioteca');
            alCerrar();
          });
        }}
      >
        <p>Se publica como un video más: con transcripción, en la búsqueda y disponible para el asistente.</p>
        <CamposDeContenido datos={datos} alCambiar={setDatos} campo={campo} />
        <Casilla checked={autorizado} onChange={(e) => setAutorizado(e.target.checked)} required>
          Les pregunté a quienes participaron y están de acuerdo. La grabación tiene sus voces.
        </Casilla>
        <NotaDeError error={error} />
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>
            Volver
          </Boton>
          <Boton type="submit" cargando={enviando}>
            Publicar
          </Boton>
        </div>
      </form>
    </Dialogo>
  );
}
