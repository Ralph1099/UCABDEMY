'use client';
import clsx from 'clsx';
import { GraduationCap, ListChecks, MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { SelectorMateria } from '@/componentes/materias';
import { useAvisar } from '@/componentes/proveedores';
import { Requisito } from '@/componentes/requisito';
import { AreaTexto, Boton, Campo, Encabezado, enlace, Espera, Etiqueta, Nota, NotaDeError, Panel } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { useCatalogo } from '@/lib/catalogo';
import { useEnvio, valoresDe } from '@/lib/envio';
import { fecha } from '@/lib/fechas';
import { useUsuario } from '@/lib/sesion';
import { numero } from '@/lib/textos';

interface Solicitud {
  id: string;
  materia_id: number;
  materia: string;
  nota: number;
  profesor_nombre: string;
  profesor_correo: string;
  recomendacion: 'pendiente' | 'confirmada' | 'rechazada';
  estado: 'pendiente' | 'aprobada' | 'rechazada';
  motivo_rechazo: string | null;
  tiene_constancia: boolean;
  creada_en: string;
}
interface Requisitos {
  nota_minima: number;
  dominios_profesor: string[];
  induccion: { aciertos: number; completada_en: string } | null;
  solicitudes: Solicitud[];
}
interface Induccion {
  lecciones: { titulo: string; texto: string }[];
  aciertos_minimos: number;
  preguntas: { pregunta: string; opciones: string[] }[];
}
interface Resultado {
  aprobada: boolean;
  aciertos: number;
  correccion: { acierto: boolean; correcta: number; explicacion: string }[];
}

export default function SerTutor() {
  const usuario = useUsuario();
  const { materia } = useCatalogo();
  const { data, error, mutate } = useDatos<Requisitos>('/ser-tutor');
  const [enInduccion, setEnInduccion] = useState(false);
  const [pidiendo, setPidiendo] = useState(false);
  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  const pendientes = data.solicitudes.some((s) => s.estado === 'pendiente');
  return (
    <div className="max-w-3xl space-y-6">
      <Encabezado titulo={usuario.materias_tutor.length > 0 ? 'Tus materias como tutor' : 'Ser tutor'}>
        {usuario.materias_tutor.length > 0
          ? `Hoy das ${usuario.materias_tutor.map((id) => materia(id)?.nombre).join(', ')}. Cada materia se verifica por separado.`
          : 'Los tutores verificados dan tutorías en línea y presenciales, y corrigen las respuestas del asistente. Cada materia se verifica por separado.'}
      </Encabezado>

      <Panel titulo="Qué te piden">
        <ul className="space-y-3">
          <Requisito Icono={GraduationCap}>
            Haber aprobado la materia con <strong>{numero(data.nota_minima)} puntos o más</strong>.
          </Requisito>
          <Requisito Icono={MailCheck}>La recomendación de un profesor. Le llega un correo y la confirma con un clic, sin crear una cuenta.</Requisito>
          <Requisito Icono={ListChecks}>
            {data.induccion ? (
              `Hiciste la inducción el ${fecha(data.induccion.completada_en)}.`
            ) : (
              <>
                Una inducción de cinco minutos: seis ideas y cinco preguntas.{' '}
                {!enInduccion && (
                  <button type="button" className={enlace} onClick={() => setEnInduccion(true)}>
                    Hacerla ahora
                  </button>
                )}
              </>
            )}
          </Requisito>
        </ul>
        <p className="mt-4 text-gris">La administración revisa los tres requisitos y te avisa por correo.</p>
      </Panel>

      {enInduccion && !data.induccion && <HacerInduccion alAprobar={() => mutate()} />}

      {data.solicitudes.map((s) => (
        <MiSolicitud key={s.id} s={s} induccion={!!data.induccion} alCambiar={() => mutate()} />
      ))}

      {pidiendo || !pendientes ? (
        <Solicitar requisitos={data} alEnviar={async () => (await mutate(), setPidiendo(false))} />
      ) : (
        <Boton variante="secundario" onClick={() => setPidiendo(true)}>
          Pedir otra materia
        </Boton>
      )}
    </div>
  );
}

function MiSolicitud({ s, induccion, alCambiar }: { s: Solicitud; induccion: boolean; alCambiar: () => Promise<unknown> }) {
  const { enviando, error, enviar } = useEnvio();
  const avisar = useAvisar();
  const [tono, texto] = ({ pendiente: ['amarillo', 'En revisión'], aprobada: ['verde', 'Aprobada'], rechazada: ['rojo', 'No aprobada'] } as const)[s.estado];
  return (
    <Panel titulo={s.materia} accion={<Etiqueta tono={tono}>{texto}</Etiqueta>}>
      <p className="text-gris">
        Enviada el {fecha(s.creada_en)}, con {numero(s.nota)} puntos.
      </p>
      {s.estado === 'aprobada' && (
        <p className="mt-2">
          Ya puedes{' '}
          <Link href={`/tutorias/nueva?materia=${s.materia_id}`} className={enlace}>
            publicar una tutoría
          </Link>{' '}
          de esta materia.
        </p>
      )}
      {s.estado === 'rechazada' && (
        <Nota tipo="cuidado" titulo="Lo que respondió la administración" className="mt-3">
          {s.motivo_rechazo}
        </Nota>
      )}
      {s.estado === 'pendiente' && (
        <ul className="mt-3 space-y-2.5">
          <Requisito estado={s.recomendacion === 'confirmada' ? 'bien' : s.recomendacion === 'rechazada' ? 'mal' : 'espera'}>
            {s.recomendacion === 'confirmada'
              ? `${s.profesor_nombre} confirmó su recomendación.`
              : s.recomendacion === 'rechazada'
                ? `${s.profesor_nombre} no confirmó la recomendación.`
                : `Le escribimos a ${s.profesor_nombre} (${s.profesor_correo}). Avísale, por si el correo cae en no deseados.`}
          </Requisito>
          <Requisito estado={induccion ? 'bien' : 'falta'}>{induccion ? 'Inducción completada.' : 'Falta la inducción.'}</Requisito>
          <Requisito estado={s.tiene_constancia ? 'bien' : 'falta'}>
            {s.tiene_constancia ? 'Adjuntaste tu constancia de notas.' : 'Adjunta tu constancia de notas para que puedan comprobar la calificación.'}{' '}
            <label className={clsx(enlace, 'cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-azul')}>
              {enviando ? 'Enviando…' : s.tiene_constancia ? 'Cambiarla' : 'Adjuntar PDF o foto'}
              <input
                type="file"
                accept="application/pdf,image/png,image/jpeg,image/webp"
                className="sr-only"
                disabled={enviando}
                onChange={(e) => {
                  const archivo = e.target.files?.[0];
                  e.target.value = '';
                  if (archivo)
                    enviar(async () => {
                      await pedir('PUT', `/ser-tutor/solicitudes/${s.id}/constancia`, archivo);
                      await alCambiar();
                      avisar('Constancia adjuntada');
                    });
                }}
              />
            </label>
          </Requisito>
        </ul>
      )}
      <NotaDeError error={error} className="mt-3" />
    </Panel>
  );
}

function Solicitar({ requisitos, alEnviar }: { requisitos: Requisitos; alEnviar: () => Promise<unknown> }) {
  const usuario = useUsuario();
  const { materias } = useCatalogo();
  const avisar = useAvisar();
  const [materia, setMateria] = useState<number | null>(null);
  const { enviando, error, enviar, campo } = useEnvio();
  const ocupadas = new Set([...usuario.materias_tutor, ...requisitos.solicitudes.filter((s) => s.estado === 'pendiente').map((s) => s.materia_id)]);
  const dominios = requisitos.dominios_profesor.map((d) => `@${d}`).join(' o ');
  return (
    <Panel titulo="Enviar una solicitud">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          const archivo = new FormData(e.currentTarget).get('constancia') as File;
          const v = valoresDe(e);
          enviar(async () => {
            const { id } = await pedir<{ id: string }>('POST', '/ser-tutor/solicitudes', {
              materia_id: materia,
              nota: Number(v.nota),
              motivacion: v.motivacion,
              profesor_nombre: v.profesor_nombre,
              profesor_correo: v.profesor_correo,
            });
            // Si el archivo falla, la solicitud ya quedó y se puede adjuntar desde su ficha.
            if (archivo.size > 0) await pedir('PUT', `/ser-tutor/solicitudes/${id}/constancia`, archivo).catch(() => avisar('La constancia no se pudo adjuntar. Intenta otra vez desde tu solicitud.', 'error'));
            avisar('Solicitud enviada');
            await alEnviar();
          });
        }}
      >
        <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
          <SelectorMateria etiqueta="¿Qué materia quieres dar?" valor={materia} alCambiar={setMateria} solo={materias.map((m) => m.id).filter((id) => !ocupadas.has(id))} required error={campo('materia_id')} />
          <Campo etiqueta="Tu nota final" name="nota" type="number" inputMode="numeric" min={0} max={20} step={1} required error={campo('nota')} />
        </div>
        <Campo etiqueta="Constancia de notas" name="constancia" type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="[&_input]:py-2" ayuda="PDF o foto. Puedes adjuntarla después. Solo la ve la administración." />
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Profesor que te recomienda" name="profesor_nombre" required minLength={4} maxLength={120} error={campo('profesor_nombre')} />
          <Campo etiqueta="Su correo institucional" name="profesor_correo" type="email" required ayuda={`Termina en ${dominios}.`} error={campo('profesor_correo')} />
        </div>
        <AreaTexto etiqueta="¿Por qué quieres dar esta materia?" name="motivacion" rows={3} maxLength={1000} ayuda="La leen tu profesor y la administración." error={campo('motivacion')} />
        <NotaDeError error={error} />
        <Boton type="submit" cargando={enviando}>
          Enviar solicitud
        </Boton>
      </form>
    </Panel>
  );
}

function HacerInduccion({ alAprobar }: { alAprobar: () => Promise<unknown> }) {
  const { data, error: fallo, mutate } = useDatos<Induccion>('/ser-tutor/induccion', { revalidateOnFocus: false });
  const [respuestas, setRespuestas] = useState<Record<number, number>>({});
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const { enviando, error, enviar } = useEnvio();
  if (!data) return <Espera error={fallo} alReintentar={() => mutate()} />;
  return (
    <Panel titulo="Inducción">
      <ol className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {data.lecciones.map((l) => (
          <li key={l.titulo}>
            <h3 className="text-lg">{l.titulo}</h3>
            <p>{l.texto}</p>
          </li>
        ))}
      </ol>
      <form
        className="mt-8 space-y-6 border-t border-linea pt-6"
        onSubmit={(e) => {
          e.preventDefault();
          enviar(async () => setResultado(await pedir<Resultado>('POST', '/ser-tutor/induccion', { respuestas: data.preguntas.map((_, i) => respuestas[i]) })));
        }}
      >
        <h3 className="text-lg">Ahora cinco preguntas. Se aprueba con {data.aciertos_minimos} correctas.</h3>
        {data.preguntas.map((p, i) => {
          const c = resultado?.correccion[i];
          return (
            <fieldset key={p.pregunta} disabled={!!resultado}>
              <legend className="mb-1.5 font-medium">
                {i + 1}. {p.pregunta}
              </legend>
              <div className="space-y-1.5">
                {p.opciones.map((o, j) => (
                  <label key={o} className={clsx('flex items-start gap-2.5 rounded-md px-2 py-1', c && j === c.correcta && 'bg-verde-claro', c && !c.acierto && j === respuestas[i] && 'bg-rojo-claro')}>
                    <input type="radio" name={`p${i}`} required checked={respuestas[i] === j} onChange={() => setRespuestas((r) => ({ ...r, [i]: j }))} className="mt-1 size-4.5 shrink-0 accent-verde" />
                    {o}
                  </label>
                ))}
              </div>
              {c && (
                <p className="mt-1.5 text-gris">
                  <strong className={c.acierto ? 'text-verde' : 'text-rojo'}>{c.acierto ? 'Correcto.' : 'No es esa.'}</strong> {c.explicacion}
                </p>
              )}
            </fieldset>
          );
        })}
        <NotaDeError error={error} />
        {!resultado ? (
          <Boton type="submit" cargando={enviando}>
            Revisar mis respuestas
          </Boton>
        ) : resultado.aprobada ? (
          <Nota tipo="bien" titulo={`Listo: ${resultado.aciertos} de ${data.preguntas.length}`}>
            <button type="button" className={enlace} onClick={() => alAprobar()}>
              Cerrar la inducción
            </button>
          </Nota>
        ) : (
          <Nota tipo="cuidado" titulo={`Acertaste ${resultado.aciertos} de ${data.preguntas.length}`}>
            Lee las explicaciones y{' '}
            <button type="button" className={enlace} onClick={() => (setResultado(null), setRespuestas({}))}>
              vuelve a intentarlo
            </button>
            .
          </Nota>
        )}
      </form>
    </Panel>
  );
}
