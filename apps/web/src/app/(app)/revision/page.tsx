'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Evaluacion } from '@/componentes/evaluacion';
import { ConversacionesGuardadas } from '@/componentes/guardadas';
import { useAvisar } from '@/componentes/proveedores';
import { LoQueRespondio } from '@/componentes/respuesta';
import { TextoRico } from '@/componentes/texto-rico';
import { Pestanas } from '@/componentes/pestanas';
import { AreaTexto, Boton, Encabezado, Espera, Etiqueta, Nota, NotaDeError, Opciones, Vacio } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';
import { DICTAMENES, type Dictamen } from '@/lib/evaluacion';
import { fecha, hace } from '@/lib/fechas';
import { esAdmin, esTutor, useUsuario } from '@/lib/sesion';
import type { Fuente } from '@/lib/tipos';

interface Reporte {
  id: number;
  materia: string | null;
  pregunta: string;
  respuesta: string;
  fuentes: Fuente[];
  motivo: string;
  dictamen: Dictamen | null;
  correccion: string;
  creada_en: string;
  revisada_en: string | null;
  revisada_por: string | null;
}

export default function Pagina() {
  const usuario = useUsuario();
  if (!esTutor(usuario) && !esAdmin(usuario)) return <Nota titulo="La revisión es para tutores y administración">Si una respuesta del asistente está mal, repórtala desde la conversación. Un tutor la corrige y te avisamos.</Nota>;
  return (
    <Suspense>
      <Revision />
    </Suspense>
  );
}

const EXPLICACION = {
  reportes: 'Respuestas que un estudiante marcó como incorrectas. Lo que escribas aquí le llega a quien la reportó.',
  conversaciones: 'Preguntas y respuestas de quienes aceptaron guardar sus conversaciones, sin decir de quién son. Sirven para saber si el asistente responde bien en el uso diario.',
  evaluacion: 'Mide cuántas veces acierta el asistente con preguntas que ya tienen respuesta conocida.',
};

function Revision() {
  const pedida = useSearchParams().get('ver');
  const ver = pedida === 'evaluacion' || pedida === 'conversaciones' ? pedida : 'reportes';
  return (
    <>
      <Encabezado titulo="Revisión del asistente">{EXPLICACION[ver]}</Encabezado>
      <Pestanas
        etiqueta="Secciones de la revisión"
        actual={ver}
        opciones={[
          { id: 'reportes', texto: 'Respuestas reportadas', href: '/revision' },
          { id: 'conversaciones', texto: 'Conversaciones', href: '/revision?ver=conversaciones' },
          { id: 'evaluacion', texto: 'Evaluación', href: '/revision?ver=evaluacion' },
        ]}
      />
      {ver === 'reportes' ? <Reportadas /> : ver === 'conversaciones' ? <ConversacionesGuardadas /> : <Evaluacion />}
    </>
  );
}

function Reportadas() {
  const usuario = useUsuario();
  const [estado, setEstado] = useState<'pendientes' | 'revisadas'>('pendientes');
  const { data, error, mutate } = useDatos<{ reportes: Reporte[] }>(`/asistente/reportes?estado=${estado}`);
  return (
    <div className="max-w-4xl">
      <Opciones etiqueta="Qué mostrar" oculta valor={estado} alCambiar={setEstado} opciones={[['pendientes', 'Por revisar'], ['revisadas', 'Revisadas']]} className="mb-5" />
      {!data ? (
        <Espera error={error} alReintentar={() => mutate()} alto="h-56" filas={2} />
      ) : data.reportes.length === 0 ? (
        <Vacio titulo={estado === 'pendientes' ? 'No hay respuestas por revisar' : 'Todavía no se ha revisado ninguna'}>
          {estado === 'pendientes' && (esAdmin(usuario) ? 'Aquí llegan las de todas las materias.' : 'Cuando un estudiante reporte una de tus materias, te avisamos.')}
        </Vacio>
      ) : (
        <ul className="space-y-6">
          {data.reportes.map((r) => (
            <li key={r.id}>
              <Reportada r={r} alRevisar={() => mutate()} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const TONOS = { correcta: 'verde', incompleta: 'amarillo', incorrecta: 'rojo' } as const;

function Reportada({ r, alRevisar }: { r: Reporte; alRevisar: () => Promise<unknown> }) {
  return (
    <article className="rounded-lg border border-linea bg-white p-5">
      <p className="text-gris">
        {r.materia ?? 'Sin materia'}. Reportada {hace(r.creada_en)}
      </p>
      <h2 className="mt-1 text-xl break-words">{r.pregunta}</h2>
      {r.motivo && (
        <div className="mt-3 border-l-4 border-amarillo pl-3">
          <p className="font-medium">Qué está mal, según quien la reportó</p>
          <p className="break-words whitespace-pre-line">{r.motivo}</p>
        </div>
      )}
      <LoQueRespondio respuesta={r.respuesta} fuentes={r.fuentes} className="mt-4" />
      {r.dictamen ? (
        <section className="mt-4">
          <p className="flex flex-wrap items-center gap-2">
            <Etiqueta tono={TONOS[r.dictamen]}>{DICTAMENES.find(([d]) => d === r.dictamen)![1]}</Etiqueta>
            <span className="text-gris">
              Revisada por {r.revisada_por ?? 'una cuenta borrada'} el {fecha(r.revisada_en!)}
            </span>
          </p>
          {r.correccion && <TextoRico texto={r.correccion} className="mt-2" />}
        </section>
      ) : (
        <Dictaminar id={r.id} alRevisar={alRevisar} />
      )}
    </article>
  );
}

function Dictaminar({ id, alRevisar }: { id: number; alRevisar: () => Promise<unknown> }) {
  const [dictamen, setDictamen] = useState<Dictamen | ''>('');
  const { enviando, error, enviar } = useEnvio();
  const avisar = useAvisar();
  return (
    <form
      className="mt-4 space-y-4"
      onSubmit={(e) => {
        const { correccion } = valoresDe(e);
        enviar(async () => {
          await pedir('POST', `/asistente/reportes/${id}/dictamen`, { dictamen, correccion });
          avisar('Revisión enviada');
          await alRevisar();
        });
      }}
    >
      <Opciones etiqueta="La respuesta del asistente es" valor={dictamen} alCambiar={setDictamen} opciones={DICTAMENES} />
      {dictamen && (
        <>
          <AreaTexto
            etiqueta={dictamen === 'correcta' ? 'Explicación' : 'Respuesta corregida'}
            name="correccion"
            rows={5}
            required={dictamen !== 'correcta'}
            minLength={10}
            maxLength={4000}
            ayuda={`${dictamen === 'correcta' ? 'Es opcional. ' : ''}La lee quien hizo el reporte. Las fórmulas van entre signos de dólar: $x^2$.`}
          />
          <NotaDeError error={error} />
          <Boton type="submit" cargando={enviando}>
            Enviar revisión
          </Boton>
        </>
      )}
    </form>
  );
}
