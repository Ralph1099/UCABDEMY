'use client';
import clsx from 'clsx';
import { Check, Download } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Cifra, Cifras, Medidor } from '@/componentes/graficos';
import { Tabla } from '@/componentes/tabla';
import { Campo, clasesBoton, enlace, Espera, Etiqueta, Panel, Vacio } from '@/componentes/ui';
import { consulta, useDatos } from '@/lib/api';
import { dolares, type Guardadas, METAS, PROVEEDORES, type Ronda, type Rondas, segundos } from '@/lib/evaluacion';
import { claveDeDia, fecha, hace, sumarDias } from '@/lib/fechas';
import { useResumen } from '@/lib/resumen';
import { nombreCompleto, numero, plural, porcentaje } from '@/lib/textos';

interface Encuesta {
  respuestas: number;
  promedio: number | null;
  desviacion: number | null;
  promedio_estudiantes: number | null;
  promedio_tutores: number | null;
  afirmaciones: { texto: string; promedio: number | null }[];
  puntajes: number[];
  comentarios: { comentario: string; creada_en: string }[];
}

const TAREAS = [
  ['buscar_video', 'Buscar un video', 'Buscar'],
  ['tutoria_en_linea', 'Asistir a una tutoría en línea', 'En línea'],
  ['tutoria_presencial', 'Inscribirse en una tutoría presencial', 'Presencial'],
  ['asistente', 'Consultar al asistente', 'Asistente'],
] as const;
type Avance = { id: string; nombre: string; apellido: string } & Record<(typeof TAREAS)[number][0], boolean>;

export default function Validacion() {
  const resumen = useResumen();
  const rondas = useDatos<Rondas>('/evaluacion/rondas');
  const encuesta = useDatos<Encuesta>('/admin/encuesta');
  const tareas = useDatos<{ estudiantes: Avance[] }>('/admin/tareas');
  if (!resumen.data || !rondas.data || !encuesta.data || !tareas.data) {
    return <Espera error={resumen.error ?? rondas.error ?? encuesta.error ?? tareas.error} alReintentar={() => [resumen, rondas, encuesta, tareas].forEach((x) => x.mutate())} />;
  }
  const { cifras } = resumen.data;
  const calificadas = rondas.data.rondas.filter((r) => r.terminada_en && !r.error && r.calificadas > 0 && r.calificadas === r.respondidas);
  return (
    <div className="space-y-6">
      <Metas cifras={cifras} sus={encuesta.data} ronda={calificadas[0]} />
      <Tareas estudiantes={tareas.data.estudiantes} />
      <Usabilidad e={encuesta.data} />
      <Modelos rondas={calificadas} />
      <Uso />
    </div>
  );
}

function Metas({ cifras, sus, ronda }: { cifras: { estudiantes: number; tutores: number; videos: number }; sus: Encuesta; ronda: Ronda | undefined }) {
  const cuenta = (nombre: string, valor: number, meta: number) => {
    const tope = 1.15 * Math.max(valor, meta);
    return { nombre, meta: `${meta} o más`, valor: numero(valor), detalle: '', barra: (100 * valor) / tope, marca: (100 * meta) / tope, cumple: valor >= meta };
  };
  const exactitud = ronda ? (100 * ronda.correctas) / ronda.calificadas : null;
  const filas = [
    { nombre: 'Usabilidad, escala SUS', meta: `promedio de ${METAS.sus} o más`, valor: sus.promedio === null ? '–' : numero(sus.promedio, 1), detalle: plural(sus.respuestas, 'respuesta', 'respuestas'), barra: sus.promedio, marca: METAS.sus, cumple: (sus.promedio ?? 0) >= METAS.sus },
    {
      nombre: 'Respuestas correctas del asistente',
      meta: `${METAS.exactitud}\u00a0% o más de ${METAS.preguntas} preguntas`,
      valor: ronda ? porcentaje(ronda.correctas, ronda.calificadas) : '–',
      detalle: ronda ? `${plural(ronda.calificadas, 'pregunta', 'preguntas')}, ${ronda.modelo}` : 'Sin rondas calificadas',
      barra: exactitud,
      marca: METAS.exactitud,
      cumple: !!ronda && exactitud! >= METAS.exactitud && ronda.calificadas >= METAS.preguntas,
    },
    cuenta('Estudiantes en la prueba piloto', cifras.estudiantes, METAS.estudiantes),
    cuenta('Tutores en la prueba piloto', cifras.tutores, METAS.tutores),
    cuenta('Videos en la prueba piloto', cifras.videos, METAS.videos),
  ];
  return (
    <Panel titulo="Metas del trabajo de grado">
      <Tabla
        nombre="Metas del trabajo de grado"
        filas={filas}
        clave={(f) => f.nombre}
        columnas={[
          {
            titulo: 'Meta',
            celda: (f) => (
              <>
                <span className="font-medium">{f.nombre}</span>
                <span className="block text-gris">{f.meta}</span>
              </>
            ),
          },
          { titulo: <span className="sr-only">Comparación con la meta</span>, celda: (f) => f.barra !== null && <Medidor valor={f.barra} meta={f.marca} className="mt-2" />, className: 'hidden w-1/3 md:table-cell' },
          {
            titulo: 'Ahora',
            celda: (f) => (
              <>
                <span className="font-titulo text-xl font-semibold">{f.valor}</span>
                {f.detalle && <span className="block text-gris">{f.detalle}</span>}
              </>
            ),
            numero: true,
          },
          { titulo: 'Estado', celda: (f) => (f.cumple ? <Etiqueta tono="verde">Cumplida</Etiqueta> : <Etiqueta>Falta</Etiqueta>) },
        ]}
      />
    </Panel>
  );
}

/** Las cuatro tareas que se asignan en la prueba piloto, deducidas de lo que hizo cada quien. */
function Tareas({ estudiantes }: { estudiantes: Avance[] }) {
  const completas = estudiantes.filter((e) => TAREAS.every(([clave]) => e[clave])).length;
  return (
    <Panel titulo="Tareas de la prueba piloto">
      {estudiantes.length === 0 ? (
        <Vacio titulo="Todavía no hay estudiantes registrados" />
      ) : (
        <>
          <p className="mb-3">
            {completas} de {plural(estudiantes.length, 'estudiante completó', 'estudiantes completaron')} las cuatro tareas.
          </p>
          <Tabla
            nombre="Avance de cada tarea de la prueba piloto"
            filas={TAREAS.map(([clave, nombre]) => ({ clave, nombre, hechas: estudiantes.filter((e) => e[clave]).length }))}
            clave={(t) => t.clave}
            columnas={[
              { titulo: 'Tarea', celda: (t) => t.nombre },
              { titulo: <span className="sr-only">Proporción</span>, celda: (t) => <Medidor valor={(100 * t.hechas) / estudiantes.length} />, className: 'hidden w-1/3 align-middle sm:table-cell' },
              { titulo: 'La hicieron', celda: (t) => `${numero(t.hechas)} de ${numero(estudiantes.length)}`, numero: true },
            ]}
          />
          <details className="mt-3">
            <summary className="w-fit text-gris hover:text-tinta">Ver estudiante por estudiante</summary>
            <div className="mt-2">
              <Tabla
                nombre="Tareas que completó cada estudiante"
                filas={estudiantes}
                clave={(e) => e.id}
                columnas={[
                  {
                    titulo: 'Estudiante',
                    celda: (e) => (
                      <Link href={`/usuarios/${e.id}`} className={enlace}>
                        {nombreCompleto(e)}
                      </Link>
                    ),
                  },
                  ...TAREAS.map(([clave, , corto]) => ({
                    titulo: corto,
                    className: 'text-center',
                    celda: (e: Avance) =>
                      e[clave] ? (
                        <>
                          <Check aria-hidden className="mx-auto size-5 text-verde" />
                          <span className="sr-only">Hecha</span>
                        </>
                      ) : (
                        <>
                          <span aria-hidden>–</span>
                          <span className="sr-only">Falta</span>
                        </>
                      ),
                  })),
                ]}
              />
            </div>
          </details>
        </>
      )}
    </Panel>
  );
}

/** De 1 a 5 a una escala de 0 a 100 donde más siempre es mejor: las frases pares son negativas y se invierten. */
const aFavor = (promedio: number, i: number) => 25 * (i % 2 === 0 ? promedio - 1 : 5 - promedio);

function Usabilidad({ e }: { e: Encuesta }) {
  const cifra = (n: number | null) => (n === null ? '–' : numero(n, 1));
  return (
    <Panel
      titulo="Encuesta de usabilidad"
      accion={
        e.respuestas > 0 && (
          <a href="/api/admin/encuesta.csv" download className={clasesBoton('secundario', 'chico')}>
            <Download aria-hidden className="size-4" /> Descargar en CSV
          </a>
        )
      }
    >
      {e.respuestas === 0 ? (
        <Vacio titulo="Todavía no hay respuestas">
          Abre la encuesta en{' '}
          <Link href="/admin/configuracion" className={enlace}>
            Configuración
          </Link>{' '}
          cuando termine la prueba piloto.
        </Vacio>
      ) : (
        <div className="space-y-6">
          <Cifras className="grid-cols-2 lg:grid-cols-4">
            <Cifra nombre="Promedio SUS" valor={cifra(e.promedio)} detalle={e.desviacion !== null && `desviación ${cifra(e.desviacion)}`} />
            <Cifra nombre={`Dan ${METAS.sus} o más`} valor={numero(e.puntajes.filter((p) => p >= METAS.sus).length)} detalle={`de ${numero(e.respuestas)}`} />
            <Cifra nombre="Promedio de estudiantes" valor={cifra(e.promedio_estudiantes)} />
            <Cifra nombre="Promedio de tutores" valor={cifra(e.promedio_tutores)} />
          </Cifras>
          <section>
            <h3 className="text-lg">Frase por frase</h3>
            <p className="mb-2 max-w-prose text-gris">Las pares son negativas: en ellas conviene un promedio bajo. La última columna ya lo toma en cuenta, así que más siempre es mejor.</p>
            <Tabla
              nombre="Resultado de cada frase de la encuesta"
              filas={e.afirmaciones.map((a, i) => ({ ...a, i }))}
              clave={(a) => a.i}
              columnas={[
                { titulo: 'Frase', celda: (a) => `${a.i + 1}. ${a.texto}` },
                { titulo: 'Promedio, de 1 a 5', celda: (a) => cifra(a.promedio), numero: true, className: 'hidden sm:table-cell' },
                {
                  titulo: 'A favor',
                  celda: (a) =>
                    a.promedio !== null && (
                      <span className="flex items-center justify-end gap-2.5">
                        <Medidor valor={aFavor(a.promedio, a.i)} className="hidden w-32 sm:block" />
                        <span className="w-11">{numero(aFavor(a.promedio, a.i))}&nbsp;%</span>
                      </span>
                    ),
                  numero: true,
                },
              ]}
            />
          </section>
          {e.comentarios.length > 0 && (
            <section>
              <h3 className="mb-2 text-lg">Comentarios</h3>
              <ul className="space-y-3">
                {e.comentarios.map((c, i) => (
                  <li key={i} className="border-l-4 border-linea pl-3">
                    <p className="break-words whitespace-pre-line">{c.comentario}</p>
                    <p className="text-gris">{hace(c.creada_en)}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Panel>
  );
}

function Modelos({ rondas }: { rondas: Ronda[] }) {
  const { data: guardadas } = useDatos<Guardadas>('/asistente/guardadas?estado=revisadas');
  return (
    <Panel
      titulo="Comparación de modelos"
      accion={
        <Link href="/revision?ver=evaluacion" className={enlace}>
          Preguntas y rondas
        </Link>
      }
    >
      {rondas.length === 0 ? (
        <Vacio titulo="Todavía no hay rondas calificadas por completo">Haz una ronda con cada modelo y las mismas preguntas. Aquí se comparan sus aciertos, su tiempo y su costo.</Vacio>
      ) : (
        <Tabla
          nombre="Comparación de modelos"
          filas={rondas}
          clave={(r) => r.id}
          columnas={[
            {
              titulo: 'Modelo',
              celda: (r) => (
                <>
                  <Link href={`/revision/evaluacion/${r.id}`} className="font-medium hover:underline">
                    {r.modelo}
                  </Link>
                  <span className="block text-gris">
                    {PROVEEDORES[r.proveedor]}, {fecha(r.iniciada_en)}
                  </span>
                </>
              ),
            },
            { titulo: 'Preguntas', celda: (r) => numero(r.calificadas), numero: true, className: 'hidden sm:table-cell' },
            {
              titulo: 'Correctas',
              celda: (r) => (
                <span className="flex items-center justify-end gap-2.5">
                  <Medidor valor={(100 * r.correctas) / r.calificadas} meta={METAS.exactitud} className="hidden w-24 md:block" />
                  <span className="w-11">{porcentaje(r.correctas, r.calificadas)}</span>
                </span>
              ),
              numero: true,
            },
            { titulo: 'Tiempo medio', celda: (r) => segundos(r.milisegundos), numero: true },
            { titulo: 'Costo por pregunta', celda: (r) => dolares(r.costo_usd === null ? null : r.costo_usd / r.respondidas), numero: true, className: 'hidden sm:table-cell' },
          ]}
        />
      )}
      {guardadas && guardadas.totales.calificadas > 0 && (
        <p className="mt-4">
          Fuera de las rondas, los tutores revisaron {plural(guardadas.totales.calificadas, 'respuesta', 'respuestas')} de las{' '}
          <Link href="/revision?ver=conversaciones" className={enlace}>
            conversaciones guardadas
          </Link>
          : {porcentaje(guardadas.totales.correctas, guardadas.totales.calificadas)} correctas.
        </p>
      )}
    </Panel>
  );
}

const EVENTOS: Record<string, string> = {
  registro: 'Cuentas creadas',
  inicio_sesion: 'Inicios de sesión',
  visita: 'Días en que alguien entró',
  video_visto: 'Videos vistos por primera vez',
  video_subido: 'Videos subidos',
  documento_subido: 'Documentos subidos',
  documento_abierto: 'Documentos abiertos',
  busqueda: 'Búsquedas',
  busqueda_sin_resultados: 'Búsquedas sin resultados',
  valoracion: 'Valoraciones de videos',
  comentario: 'Comentarios',
  tutoria_publicada: 'Tutorías publicadas',
  inscripcion: 'Inscripciones en tutorías',
  inscripcion_cancelada: 'Inscripciones canceladas',
  asistencia: 'Asistencias registradas',
  tutoria_valorada: 'Valoraciones de tutorías',
  solicitud_tutoria: 'Tutorías pedidas',
  pizarra_abierta: 'Pizarras abiertas después de la tutoría',
  grabacion_iniciada: 'Grabaciones hechas',
  grabacion_vista: 'Grabaciones vistas',
  plan_guardado: 'Planes de semestre guardados',
  pregunta_asistente: 'Preguntas al asistente',
  respuesta_reportada: 'Respuestas reportadas',
  respuesta_revisada: 'Respuestas revisadas',
  solicitud_tutor: 'Solicitudes para ser tutor',
  encuesta_respondida: 'Encuestas respondidas',
};

function Uso() {
  const [desde, setDesde] = useState(() => claveDeDia(sumarDias(-30)));
  const [hasta, setHasta] = useState(() => claveDeDia());
  const rango = consulta({ desde, hasta });
  const { data, error, isValidating, mutate } = useDatos<{ usuarios: number; tipos: { tipo: string; eventos: number; usuarios: number }[] }>(desde && hasta ? `/admin/uso${rango}` : null, { keepPreviousData: true });
  return (
    <Panel
      titulo="Registros de uso"
      accion={
        <a href={`/api/admin/uso.csv${rango}`} download className={clasesBoton('secundario', 'chico')}>
          <Download aria-hidden className="size-4" /> Descargar en CSV
        </a>
      }
    >
      <p className="mb-4 max-w-prose text-gris">El archivo trae un renglón por cada acción, con un código en lugar del nombre de la persona.</p>
      <div className="mb-4 flex flex-wrap gap-3">
        <Campo etiqueta="Desde" type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} />
        <Campo etiqueta="Hasta" type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} />
      </div>
      {!data ? (
        <Espera error={error} alReintentar={() => mutate()} />
      ) : data.tipos.length === 0 ? (
        <Vacio titulo="No hubo actividad en esas fechas" />
      ) : (
        <div className={clsx('transition-opacity', isValidating && 'opacity-60')}>
          <p className="mb-2 font-medium">{plural(data.usuarios, 'persona usó', 'personas usaron')} la plataforma en esas fechas</p>
          <Tabla
            nombre="Registros de uso por tipo"
            filas={data.tipos}
            clave={(t) => t.tipo}
            columnas={[
              { titulo: 'Acción', celda: (t) => EVENTOS[t.tipo] ?? t.tipo.replaceAll('_', ' ') },
              { titulo: 'Veces', celda: (t) => numero(t.eventos), numero: true },
              { titulo: 'Personas', celda: (t) => (t.usuarios > 0 ? numero(t.usuarios) : '–'), numero: true },
            ]}
          />
        </div>
      )}
    </Panel>
  );
}
