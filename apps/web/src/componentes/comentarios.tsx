'use client';
import { ShieldCheck, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { hace, reloj } from '@/lib/fechas';
import { esAdmin, useUsuario } from '@/lib/sesion';
import { nombreCompleto, plural } from '@/lib/textos';
import type { Persona, Video } from '@/lib/tipos';
import { Denunciar } from './denunciar';
import { Confirmar } from './dialogo';
import { AreaTexto, Avatar, Boton, Casilla, Espera, Etiqueta, NotaDeError } from './ui';

interface Comentario {
  id: number;
  respuesta_a: number | null;
  texto: string;
  segundo: number | null;
  creado_en: string;
  oculto: boolean;
  autor: Persona;
}

export function Comentarios({ video, segundo, irA }: { video: Video; segundo: number; irA: (s: number) => void }) {
  const { data, error, mutate } = useDatos<{ comentarios: Comentario[] }>(`/videos/${video.id}/comentarios`);
  const [respondiendo, setRespondiendo] = useState<number | null>(null);
  const comentarios = data?.comentarios ?? [];
  const uno = (c: Comentario) => <UnComentario c={c} autorDelVideo={video.autor.id} irA={irA} alBorrar={() => mutate()} alResponder={() => setRespondiendo(respondiendo === (c.respuesta_a ?? c.id) ? null : (c.respuesta_a ?? c.id))} />;
  return (
    <section id="comentarios" className="rounded-lg border border-linea bg-white p-5">
      <h2 className="mb-4 text-xl">{comentarios.length > 0 ? plural(comentarios.length, 'comentario', 'comentarios') : 'Comentarios'}</h2>
      <Escribir videoId={video.id} segundo={segundo} alEnviar={() => mutate()} />
      {!data && <div className="mt-5"><Espera error={error} filas={2} alto="h-16" /></div>}
      <ul className="mt-6 space-y-6 empty:hidden">
        {comentarios
          .filter((c) => !c.respuesta_a)
          .map((c) => (
            <li key={c.id}>
              {uno(c)}
              <ul className="mt-4 ml-5 space-y-4 border-l-2 border-linea pl-5 empty:hidden">
                {comentarios.filter((r) => r.respuesta_a === c.id).map((r) => <li key={r.id}>{uno(r)}</li>)}
                {respondiendo === c.id && (
                  <li>
                    <Escribir videoId={video.id} respuestaA={c.id} alEnviar={() => (setRespondiendo(null), mutate())} />
                  </li>
                )}
              </ul>
            </li>
          ))}
      </ul>
    </section>
  );
}

function Escribir({ videoId, segundo = 0, respuestaA, alEnviar }: { videoId: string; segundo?: number; respuestaA?: number; alEnviar: () => void }) {
  const [texto, setTexto] = useState('');
  const [marcar, setMarcar] = useState(false);
  const { enviando, error, enviar } = useEnvio();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        enviar(async () => {
          await pedir('POST', `/videos/${videoId}/comentarios`, { texto, respuesta_a: respuestaA ?? null, segundo: marcar ? segundo : null });
          setTexto('');
          setMarcar(false);
          alEnviar();
        });
      }}
    >
      <AreaTexto etiqueta={respuestaA ? 'Tu respuesta' : 'Escribe una duda o un comentario'} rows={respuestaA ? 2 : 3} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={2000} required autoFocus={!!respuestaA} />
      <NotaDeError error={error} className="mt-2" />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {segundo >= 1 && !respuestaA ? (
          <Casilla checked={marcar} onChange={(e) => setMarcar(e.target.checked)}>
            Es sobre el minuto {reloj(segundo)}
          </Casilla>
        ) : (
          <span />
        )}
        <Boton type="submit" tamano="chico" cargando={enviando}>
          {respuestaA ? 'Responder' : 'Comentar'}
        </Boton>
      </div>
    </form>
  );
}

function UnComentario({ c, autorDelVideo, irA, alBorrar, alResponder }: { c: Comentario; autorDelVideo: string; irA: (s: number) => void; alBorrar: () => void; alResponder: () => void }) {
  const usuario = useUsuario();
  const [borrar, setBorrar] = useState(false);
  const accion = 'inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-gris hover:bg-fondo hover:text-tinta';
  return (
    <article className="flex gap-3">
      <Avatar persona={c.autor} tamano="size-9" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2">
          <Link href={`/usuarios/${c.autor.id}`} className="font-medium hover:underline">
            {nombreCompleto(c.autor)}
          </Link>
          {c.autor.verificado && <ShieldCheck aria-label="Tutor verificado en esta materia" className="size-4 text-verde" />}
          {c.autor.id === autorDelVideo && <Etiqueta tono="verde">Autoría del video</Etiqueta>}
          {c.oculto && <Etiqueta tono="amarillo">Oculto</Etiqueta>}
          <span className="text-gris">{hace(c.creado_en)}</span>
        </p>
        <p className="mt-0.5 break-words whitespace-pre-wrap">
          {c.segundo !== null && (
            <button type="button" onClick={() => irA(c.segundo!)} className="mr-1.5 rounded bg-verde-claro px-1.5 font-medium text-verde tabular-nums hover:bg-verde hover:text-white">
              {reloj(c.segundo)}
            </button>
          )}
          {c.texto}
        </p>
        <div className="mt-0.5 -ml-1.5 flex flex-wrap">
          <button type="button" onClick={alResponder} className={accion}>
            Responder
          </button>
          {c.autor.id === usuario.id || esAdmin(usuario) ? (
            <button type="button" onClick={() => setBorrar(true)} className={accion}>
              <Trash2 aria-hidden className="size-4" /> Borrar
            </button>
          ) : (
            <Denunciar tipo="comentario" id={c.id} corto />
          )}
        </div>
      </div>
      {borrar && (
        <Confirmar titulo="¿Borrar este comentario?" accion="Borrar" peligro alCerrar={() => setBorrar(false)} alConfirmar={async () => { await pedir('DELETE', `/comentarios/${c.id}`); alBorrar(); }}>
          <p>También se borran sus respuestas.</p>
        </Confirmar>
      )}
    </article>
  );
}
