'use client';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Cifra, Cifras } from '@/componentes/graficos';
import { LoQueRespondio } from '@/componentes/respuesta';
import { TextoRico } from '@/componentes/texto-rico';
import { Barra, Encabezado, enlace, Espera, Etiqueta, Nota, NotaDeError, Opciones, Vacio } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { DICTAMENES, type Dictamen, dolares, METAS, PROVEEDORES, type Resultado, type Ronda, segundos } from '@/lib/evaluacion';
import { fecha } from '@/lib/fechas';
import { numero, porcentaje } from '@/lib/textos';

type RondaCompleta = Ronda & { resultados: Resultado[] };

export default function PaginaDeRonda() {
  const { id } = useParams<{ id: string }>();
  const { data: ronda, error, mutate } = useDatos<RondaCompleta>(`/evaluacion/rondas/${id}`, { refreshInterval: (r) => (r && !r.terminada_en ? 4000 : 0) });
  const [ver, setVer] = useState<'pendientes' | 'todas'>('pendientes');
  // Lo que se califica en esta visita sigue a la vista, para poder corregirlo sin que la lista salte.
  const [recientes, setRecientes] = useState<ReadonlySet<number>>(new Set());
  if (!ronda) return <Espera error={error} alReintentar={() => mutate()} />;

  const faltan = ronda.resultados.filter((r) => !r.calificacion).length;
  const lista = ver === 'todas' ? ronda.resultados : ronda.resultados.filter((r) => !r.calificacion || recientes.has(r.id));
  const calificar = async (r: Resultado, calificacion: Dictamen) => {
    await pedir('PUT', `/evaluacion/resultados/${r.id}`, { calificacion });
    setRecientes((s) => new Set([...s, r.id]));
    await mutate();
  };

  return (
    <div className="max-w-5xl">
      <Link href="/revision?ver=evaluacion" className={`${enlace} mb-3 inline-flex items-center gap-1`}>
        <ChevronLeft aria-hidden className="size-4" /> Todas las rondas
      </Link>
      <Encabezado titulo={ronda.modelo}>
        {PROVEEDORES[ronda.proveedor]}. Ronda del {fecha(ronda.iniciada_en)}, con {numero(ronda.total)} preguntas.
      </Encabezado>

      {!ronda.terminada_en && (
        <div role="status" className="mb-6 space-y-2">
          <p>
            El asistente va por la pregunta {ronda.respondidas} de {ronda.total}. Ya puedes calificar las primeras.
          </p>
          <Barra valor={(100 * ronda.respondidas) / Math.max(1, ronda.total)} etiqueta="Avance de la ronda" />
        </div>
      )}
      {ronda.error && (
        <Nota tipo="error" titulo={ronda.terminada_en ? 'La ronda se detuvo antes de terminar' : 'La ronda está en pausa y sigue sola en unos minutos'} className="mb-6">
          {ronda.error}
        </Nota>
      )}

      <Cifras className="mb-6 grid-cols-2 lg:grid-cols-4">
        <Cifra nombre="Correctas" valor={porcentaje(ronda.correctas, ronda.calificadas)} detalle={`la meta es ${METAS.exactitud}\u00a0%`} />
        <Cifra nombre="Calificadas" valor={numero(ronda.calificadas)} detalle={`de ${numero(ronda.respondidas)}`} />
        <Cifra nombre="Tiempo medio" valor={segundos(ronda.milisegundos)} />
        <Cifra nombre="Costo de la ronda" valor={dolares(ronda.costo_usd)} />
      </Cifras>

      <Opciones etiqueta="Qué mostrar" oculta valor={ver} alCambiar={setVer} opciones={[['pendientes', `Por calificar (${faltan})`], ['todas', 'Todas']]} className="mb-5" />
      {lista.length === 0 ? (
        <Vacio titulo="No queda nada por calificar">{ronda.resultados.length === 0 && 'Aquí solo ves las preguntas de tus materias.'}</Vacio>
      ) : (
        <ul className="space-y-6">
          {lista.map((r) => (
            <li key={r.id}>
              <UnResultado r={r} alCalificar={(c) => calificar(r, c)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function UnResultado({ r, alCalificar }: { r: Resultado; alCalificar: (c: Dictamen) => Promise<void> }) {
  const { enviando, error, enviar } = useEnvio();
  return (
    <article className="rounded-lg border border-linea bg-white p-5">
      <p className="flex flex-wrap items-center gap-2 text-gris">
        {r.materia}
        {!r.pregunta_revisada && <Etiqueta tono="amarillo">Ningún tutor aprobó esta pregunta</Etiqueta>}
        {r.tipo === 'sin_resultados' && <Etiqueta>No encontró contenido</Etiqueta>}
      </p>
      <div role="heading" aria-level={2} className="mt-1 font-titulo text-xl leading-snug font-semibold">
        <TextoRico texto={r.pregunta} />
      </div>
      <div className="mt-4 grid gap-5 md:grid-cols-[2fr_3fr]">
        <section>
          <h3 className="mb-1.5 text-lg">Respuesta esperada</h3>
          <TextoRico texto={r.respuesta_esperada} />
        </section>
        <LoQueRespondio respuesta={r.respuesta} fuentes={r.fuentes} />
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-x-5 gap-y-2" aria-busy={enviando}>
        <Opciones etiqueta="Calificación" valor={r.calificacion ?? ''} alCambiar={(c) => c && enviar(() => alCalificar(c))} opciones={DICTAMENES} />
        {r.calificada_por && <p className="pb-3 text-gris">Calificó {r.calificada_por}</p>}
      </div>
      <NotaDeError error={error} className="mt-3" />
    </article>
  );
}
