'use client';
import { useState } from 'react';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { DICTAMENES, type Dictamen, type Guardadas, type RespuestaGuardada } from '@/lib/evaluacion';
import { hace } from '@/lib/fechas';
import { plural, porcentaje } from '@/lib/textos';
import { LoQueRespondio } from './respuesta';
import { Espera, NotaDeError, Opciones, Vacio } from './ui';

/** Respuestas de las conversaciones que los estudiantes aceptaron guardar. Nunca dicen de quién son. */
export function ConversacionesGuardadas() {
  const [estado, setEstado] = useState<'pendientes' | 'revisadas'>('pendientes');
  const { data, error, mutate } = useDatos<Guardadas>(`/asistente/guardadas?estado=${estado}`, { revalidateOnFocus: false });

  const calificar = async (r: RespuestaGuardada, calificacion: Dictamen) => {
    await pedir('PUT', `/asistente/guardadas/${r.id}`, { calificacion });
    // La respuesta sigue en la lista hasta salir de la página, para poder corregir la calificación.
    await mutate(
      (d) =>
        d && {
          respuestas: d.respuestas.map((x) => (x.id === r.id ? { ...x, calificacion } : x)),
          totales: {
            ...d.totales,
            calificadas: d.totales.calificadas + (r.calificacion ? 0 : 1),
            correctas: d.totales.correctas + Number(calificacion === 'correcta') - Number(r.calificacion === 'correcta'),
          },
        },
      { revalidate: false },
    );
  };

  return (
    <div className="max-w-4xl">
      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Opciones etiqueta="Qué mostrar" oculta valor={estado} alCambiar={setEstado} opciones={[['pendientes', 'Por revisar'], ['revisadas', 'Revisadas']]} />
        {data && data.totales.calificadas > 0 && (
          <p role="status">
            {porcentaje(data.totales.correctas, data.totales.calificadas)} correctas en {plural(data.totales.calificadas, 'respuesta revisada', 'respuestas revisadas')}
          </p>
        )}
      </div>
      {!data ? (
        <Espera error={error} alReintentar={() => mutate()} alto="h-56" filas={2} />
      ) : data.respuestas.length === 0 ? (
        <Vacio titulo={estado === 'pendientes' ? 'No hay conversaciones por revisar' : 'Todavía no se ha revisado ninguna'}>
          {estado === 'pendientes' && 'Aquí llegan las preguntas de quienes aceptan guardar sus conversaciones, cuando el asistente las responde.'}
        </Vacio>
      ) : (
        <ul className="space-y-6">
          {data.respuestas.map((r) => (
            <li key={r.id}>
              <Guardada r={r} alCalificar={(c) => calificar(r, c)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Guardada({ r, alCalificar }: { r: RespuestaGuardada; alCalificar: (c: Dictamen) => Promise<void> }) {
  const { enviando, error, enviar } = useEnvio();
  return (
    <article className="rounded-lg border border-linea bg-white p-5">
      <p className="text-gris">
        {r.materia ?? 'Sin materia'}. Preguntada {hace(r.creado_en)}
      </p>
      <h2 className="mt-1 text-xl break-words">{r.pregunta}</h2>
      <LoQueRespondio respuesta={r.respuesta} fuentes={r.fuentes} className="mt-4" />
      <div className="mt-4 flex flex-wrap items-end gap-x-5 gap-y-2" aria-busy={enviando}>
        <Opciones etiqueta="La respuesta del asistente es" valor={r.calificacion ?? ''} alCambiar={(c) => c && enviar(() => alCalificar(c))} opciones={DICTAMENES} />
        {r.calificada_por && <p className="pb-3 text-gris">Revisada por {r.calificada_por}</p>}
      </div>
      <NotaDeError error={error} className="mt-3" />
    </article>
  );
}
