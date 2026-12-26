'use client';
import clsx from 'clsx';
import { CalendarPlus, FileText, Flag, Lightbulb, Play } from 'lucide-react';
import { useState } from 'react';
import { enlaceDeFuente, type Modo, type TipoDeRespuesta } from '@/lib/asistente';
import { consulta, pedir } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';
import { reloj } from '@/lib/fechas';
import type { Fuente } from '@/lib/tipos';
import { Dialogo } from './dialogo';
import { useAvisar } from './proveedores';
import { TextoRico } from './texto-rico';
import { AreaTexto, Boton, EnlaceBoton, NotaDeError } from './ui';

export interface Mensaje {
  id: string | number;
  rol: 'estudiante' | 'asistente';
  contenido: string;
  fuentes: Fuente[];
  tipo: TipoDeRespuesta | null;
}

const lugarDe = (f: Fuente) => (f.tipo === 'video' ? `minuto ${reloj(f.inicio_s ?? 0)}` : `página ${f.pagina}`);

/** De dónde salió la respuesta. Cada fuente abre el video en su minuto o el documento en su página. */
export function Fuentes({ fuentes, conTexto }: { fuentes: Fuente[]; conTexto?: boolean }) {
  return (
    <ul className="space-y-2">
      {fuentes.map((f) => (
        <li key={f.n}>
          <a href={enlaceDeFuente(f)} target="_blank" rel="noreferrer" className="group flex gap-3 rounded-md border border-linea bg-white px-3 py-2.5 hover:border-verde">
            <span className="mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded bg-verde-claro px-1 text-sm font-semibold text-verde">{f.n}</span>
            <span className="min-w-0 flex-1">
              <span className="font-medium group-hover:underline">{f.titulo}</span>
              <span className="text-gris"> · {f.materia}</span>
              <span className={conTexto ? 'mt-0.5 block' : 'line-clamp-2 text-base text-gris'}>«{f.extracto}»</span>
            </span>
            <span className="inline-flex h-7 shrink-0 items-center gap-1 self-start rounded bg-verde px-2 text-sm font-medium text-white tabular-nums">
              {f.tipo === 'video' ? <Play aria-hidden className="size-3 fill-current" /> : <FileText aria-hidden className="size-3.5" />}
              <span className="sr-only">Abrir en el </span>
              {f.tipo === 'video' ? reloj(f.inicio_s ?? 0) : `pág. ${f.pagina}`}
              <span className="sr-only"> ({lugarDe(f)}, se abre en otra pestaña)</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** La respuesta como la vio el estudiante, para quien la revisa. */
export function LoQueRespondio({ respuesta, fuentes, className }: { respuesta: string; fuentes: Fuente[]; className?: string }) {
  return (
    <section className={clsx('space-y-3 rounded-md bg-fondo p-4', className)}>
      <h3 className="text-lg">Lo que respondió el asistente</h3>
      <TextoRico texto={respuesta} fuentes={fuentes} />
      {fuentes.length > 0 && <Fuentes fuentes={fuentes} />}
    </section>
  );
}

function Reportar({ pregunta, respuesta, materiaId }: { pregunta: string; respuesta: Mensaje; materiaId: number | null }) {
  const [abierto, setAbierto] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const { enviando, error, enviar } = useEnvio();
  const avisar = useAvisar();
  if (enviado) return <span className="px-1.5 py-1 text-gris">Reportada. Te avisamos cuando un tutor la revise.</span>;
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-gris hover:bg-white hover:text-tinta">
        <Flag aria-hidden className="size-4" /> Reportar respuesta incorrecta
      </button>
      {abierto && (
        <Dialogo titulo="Reportar respuesta incorrecta" alCerrar={() => setAbierto(false)}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              const { motivo } = valoresDe(e);
              enviar(async () => {
                await pedir('POST', '/asistente/reportes', { pregunta: pregunta.slice(0, 1500), respuesta: respuesta.contenido.slice(0, 12_000), fuentes: respuesta.fuentes, motivo, materia_id: materiaId });
                setAbierto(false);
                setEnviado(true);
                avisar('Reporte enviado');
              });
            }}
          >
            <p>Un tutor de la materia va a leer esta pregunta y esta respuesta, sin tu nombre. Cuando la revise te llega la corrección.</p>
            <AreaTexto etiqueta="¿Qué está mal?" name="motivo" maxLength={1000} ayuda="Es opcional, pero ayuda a quien la revise." />
            <NotaDeError error={error} />
            <div className="flex justify-end gap-2">
              <Boton variante="secundario" onClick={() => setAbierto(false)}>
                Volver
              </Boton>
              <Boton type="submit" cargando={enviando}>
                Enviar reporte
              </Boton>
            </div>
          </form>
        </Dialogo>
      )}
    </>
  );
}

/** Una respuesta del asistente con sus fuentes y lo que se puede hacer con ella. */
export function Respuesta({ mensaje: m, pregunta, modo, materiaId, alAmpliar }: { mensaje: Mensaje; pregunta: string; modo: Modo; materiaId: number | null; alAmpliar?: (() => void) | undefined }) {
  return (
    <div className="space-y-3">
      {m.tipo === 'respuesta' ? <TextoRico texto={m.contenido} fuentes={m.fuentes} /> : <p>{m.contenido}</p>}
      {m.fuentes.length > 0 && (
        <section aria-label="Fuentes">
          {m.tipo === 'respuesta' && <p className="mb-1.5 font-medium">De dónde salió</p>}
          <Fuentes fuentes={m.fuentes} conTexto={m.tipo === 'fragmentos'} />
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {m.tipo === 'respuesta' && modo === 'pista' && alAmpliar && (
          <Boton variante="secundario" tamano="chico" onClick={alAmpliar}>
            <Lightbulb aria-hidden className="size-4" /> Explícame más
          </Boton>
        )}
        {m.tipo !== 'respuesta' && (
          <EnlaceBoton href={`/tutorias/pedir${consulta({ materia: materiaId })}`} variante="secundario" tamano="chico">
            <CalendarPlus aria-hidden className="size-4" /> Pedir una tutoría
          </EnlaceBoton>
        )}
        {m.tipo === 'respuesta' && <Reportar pregunta={pregunta} respuesta={m} materiaId={materiaId} />}
      </div>
    </div>
  );
}
