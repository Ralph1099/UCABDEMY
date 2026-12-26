'use client';
import Link from 'next/link';
import { useState } from 'react';
import { mutate as refrescar } from 'swr';
import { Dialogo } from '@/componentes/dialogo';
import { useAvisar } from '@/componentes/proveedores';
import { Requisito } from '@/componentes/requisito';
import { AreaTexto, Avatar, Boton, enlace, Espera, Etiqueta, Nota, NotaDeError, Opciones, Vacio } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';
import { fecha, hace } from '@/lib/fechas';
import { nombreCompleto, numero } from '@/lib/textos';

type Estado = 'pendiente' | 'aprobada' | 'rechazada';
interface Solicitud {
  id: string;
  usuario_id: string;
  nombre: string;
  apellido: string;
  correo: string;
  semestre: number | null;
  tiene_foto: boolean;
  carrera: string | null;
  materia: string;
  nota: number;
  motivacion: string;
  tiene_constancia: boolean;
  profesor_nombre: string;
  profesor_correo: string;
  recomendacion: 'pendiente' | 'confirmada' | 'rechazada';
  recomendacion_comentario: string | null;
  induccion_en: string | null;
  estado: Estado;
  motivo_rechazo: string | null;
  creada_en: string;
  revisada_en: string | null;
}

const RECOMENDACION = { pendiente: 'espera', confirmada: 'bien', rechazada: 'mal' } as const;

export default function Tutores() {
  const [estado, setEstado] = useState<Estado>('pendiente');
  const { data, error, mutate } = useDatos<{ nota_minima: number; solicitudes: Solicitud[] }>(`/admin/solicitudes-tutor?estado=${estado}`);
  return (
    <div className="max-w-4xl">
      <Opciones etiqueta="Qué solicitudes mostrar" oculta valor={estado} alCambiar={setEstado} opciones={[['pendiente', 'Por revisar'], ['aprobada', 'Aprobadas'], ['rechazada', 'No aprobadas']]} className="mb-5" />
      {!data ? (
        <Espera error={error} alReintentar={() => mutate()} alto="h-60" filas={2} />
      ) : data.solicitudes.length === 0 ? (
        <Vacio titulo={{ pendiente: 'No hay solicitudes por revisar', aprobada: 'Todavía no se ha aprobado ninguna', rechazada: 'No se ha rechazado ninguna' }[estado]} />
      ) : (
        <ul className="space-y-5">
          {data.solicitudes.map((s) => (
            <li key={s.id}>
              <Ficha s={s} minima={data.nota_minima} alCambiar={() => Promise.all([mutate(), refrescar('/admin/resumen')])} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Ficha({ s, minima, alCambiar }: { s: Solicitud; minima: number; alCambiar: () => Promise<unknown> }) {
  const [ventana, setVentana] = useState<'rechazar' | 'recomendacion' | null>(null);
  const { enviando, error, enviar } = useEnvio();
  const avisar = useAvisar();
  const completa = s.recomendacion === 'confirmada' && !!s.induccion_en;
  const resolver = async (decision: 'aprobada' | 'rechazada', motivo = '') => {
    await pedir('POST', `/admin/solicitudes-tutor/${s.id}/resolucion`, { decision, motivo });
    avisar(decision === 'aprobada' ? `${s.nombre} ya puede dar ${s.materia}` : 'Solicitud rechazada');
    await alCambiar();
  };
  return (
    <article className="rounded-lg border border-linea bg-white p-5">
      <header className="flex flex-wrap items-start gap-3">
        <Avatar persona={{ ...s, id: s.usuario_id }} tamano="size-12" />
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-xl">
            <Link href={`/usuarios/${s.usuario_id}`} className="hover:underline">
              {nombreCompleto(s)}
            </Link>{' '}
            <span className="font-normal">para</span> {s.materia}
          </h2>
          <p className="text-gris [overflow-wrap:anywhere]">
            {s.correo}
            {s.carrera && `. ${s.carrera}${s.semestre ? `, semestre ${s.semestre}` : ''}`}
          </p>
        </div>
        {s.estado === 'pendiente' ? (
          <span className="text-gris">Enviada {hace(s.creada_en)}</span>
        ) : (
          <Etiqueta tono={s.estado === 'aprobada' ? 'verde' : 'rojo'}>
            {s.estado === 'aprobada' ? 'Aprobada' : 'No aprobada'} el {fecha(s.revisada_en!)}
          </Etiqueta>
        )}
      </header>
      {s.motivacion && <blockquote className="mt-3 border-l-4 border-linea pl-3 whitespace-pre-line">{s.motivacion}</blockquote>}
      <ul className="mt-4 space-y-2.5">
        <Requisito estado={s.nota >= minima ? 'bien' : 'mal'}>
          Dice que aprobó la materia con {numero(s.nota)} puntos. El mínimo es {numero(minima)}.{' '}
          {s.tiene_constancia ? (
            <a href={`/api/admin/solicitudes-tutor/${s.id}/constancia`} target="_blank" rel="noreferrer" className={enlace}>
              Ver la constancia de notas
            </a>
          ) : (
            <span className="text-gris">No adjuntó la constancia de notas.</span>
          )}
        </Requisito>
        <Requisito estado={RECOMENDACION[s.recomendacion]}>
          {s.recomendacion === 'pendiente' ? `${s.profesor_nombre} (${s.profesor_correo}) todavía no responde.` : `${s.profesor_nombre} ${s.recomendacion === 'confirmada' ? 'confirmó' : 'no confirmó'} la recomendación.`}
          {s.recomendacion_comentario && <span className="mt-0.5 block">«{s.recomendacion_comentario}»</span>}
          {s.recomendacion !== 'confirmada' && s.estado === 'pendiente' && (
            <button type="button" className={`${enlace} block text-left`} onClick={() => setVentana('recomendacion')}>
              La recibí por otro medio
            </button>
          )}
        </Requisito>
        <Requisito estado={s.induccion_en ? 'bien' : 'falta'}>{s.induccion_en ? `Completó la inducción el ${fecha(s.induccion_en)}.` : 'No ha hecho la inducción.'}</Requisito>
      </ul>
      {s.motivo_rechazo && (
        <Nota tipo="cuidado" titulo="Motivo que se le dio" className="mt-4">
          {s.motivo_rechazo}
        </Nota>
      )}
      <NotaDeError error={error} className="mt-4" />
      {s.estado === 'pendiente' && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Boton disabled={!completa} cargando={enviando} onClick={() => enviar(() => resolver('aprobada'))}>
            Aprobar
          </Boton>
          <Boton variante="secundario" disabled={enviando} onClick={() => setVentana('rechazar')}>
            Rechazar
          </Boton>
          {!completa && <span className="text-gris">Se puede aprobar cuando tenga la recomendación y la inducción.</span>}
        </div>
      )}
      {ventana === 'rechazar' && <Escribir titulo={`Rechazar la solicitud de ${s.nombre}`} etiqueta="Motivo" ayuda="Se le envía por correo, para que pueda corregirlo y volver a pedirlo." accion="Rechazar" alEnviar={(motivo) => resolver('rechazada', motivo)} alCerrar={() => setVentana(null)} />}
      {ventana === 'recomendacion' && (
        <Escribir
          titulo="Registrar la recomendación"
          etiqueta="Cómo la recibiste"
          ayuda="Por ejemplo: «Carta firmada, entregada en la escuela el 12 de marzo». Queda en la bitácora con tu nombre."
          accion="Registrar"
          alEnviar={async (comentario) => {
            await pedir('POST', `/admin/solicitudes-tutor/${s.id}/recomendacion`, { comentario });
            await alCambiar();
          }}
          alCerrar={() => setVentana(null)}
        />
      )}
    </article>
  );
}

function Escribir({ titulo, etiqueta, ayuda, accion, alEnviar, alCerrar }: { titulo: string; etiqueta: string; ayuda: string; accion: string; alEnviar: (texto: string) => Promise<unknown>; alCerrar: () => void }) {
  const { enviando, error, enviar } = useEnvio();
  return (
    <Dialogo titulo={titulo} alCerrar={alCerrar}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          const { texto } = valoresDe(e);
          enviar(async () => {
            await alEnviar(texto!);
            alCerrar();
          });
        }}
      >
        <AreaTexto etiqueta={etiqueta} name="texto" required minLength={5} maxLength={1000} ayuda={ayuda} />
        <NotaDeError error={error} />
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>
            Volver
          </Boton>
          <Boton type="submit" cargando={enviando}>
            {accion}
          </Boton>
        </div>
      </form>
    </Dialogo>
  );
}
