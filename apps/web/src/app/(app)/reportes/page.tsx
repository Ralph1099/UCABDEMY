'use client';
import clsx from 'clsx';
import { Download, Send } from 'lucide-react';
import { useState } from 'react';
import { Dialogo } from '@/componentes/dialogo';
import { BarraDeFila, Cifra, Cifras, MapaHorario, Medidor, nombreDeDia, nombreDeHora } from '@/componentes/graficos';
import { SelectorMateria } from '@/componentes/materias';
import { useAvisar } from '@/componentes/proveedores';
import { EnTabla, Tabla } from '@/componentes/tabla';
import { AreaTexto, Boton, Campo, clasesBoton, Encabezado, Espera, Etiqueta, Nota, NotaDeError, Opciones, Panel, Vacio } from '@/componentes/ui';
import { consulta, pedir, useDatos } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';
import { claveDeDia, fecha, sumarDias } from '@/lib/fechas';
import { esAdmin, esTutor, useUsuario } from '@/lib/sesion';
import { nombreCompleto, numero, plural, porcentaje } from '@/lib/textos';
import type { Modalidad } from '@/lib/tipos';

interface PorMateria {
  materia_id: number;
  materia: string;
  sesiones: number;
  cupos: number;
  inscritos: number;
  en_espera: number;
  esperados: number;
  asistentes: number;
}
interface PorHorario {
  dia: number;
  hora: number;
  sesiones: number;
  demanda: number;
  esperados: number;
  asistentes: number;
}
interface Ausente {
  id: string;
  nombre: string;
  apellido: string;
  correo: string;
  materia: string;
  tutor: string;
  asistencias: number;
  ultima: string;
  faltas: number;
}
interface Reporte {
  por_materia: PorMateria[];
  por_horario: PorHorario[];
  solicitudes: { materia_id: number; materia: string; solicitudes: number; sin_atender: number }[];
  dejaron_de_asistir: Ausente[];
}

export default function Pagina() {
  const usuario = useUsuario();
  if (!esTutor(usuario) && !esAdmin(usuario)) return <Nota titulo="Los reportes son para tutores y administración">Aquí se ve la asistencia de las tutorías que cada quien imparte.</Nota>;
  return <Reportes />;
}

const suma = <T,>(lista: T[], de: (x: T) => number) => lista.reduce((t, x) => t + de(x), 0);

function Reportes() {
  const usuario = useUsuario();
  const admin = esAdmin(usuario);
  const [periodo, setPeriodo] = useState<'30' | '90' | 'otro'>('30');
  const [desde, setDesde] = useState(() => claveDeDia(sumarDias(-30)));
  const [hasta, setHasta] = useState(() => claveDeDia());
  const [materia, setMateria] = useState<number | null>(null);
  const [modalidad, setModalidad] = useState<Modalidad | 'todas'>('todas');
  const filtros = consulta({ desde, hasta, materia, modalidad: modalidad === 'todas' ? null : modalidad });
  const { data, error, isValidating, mutate } = useDatos<Reporte>(desde && hasta ? `/reportes/asistencia${filtros}` : null, { keepPreviousData: true });

  return (
    <>
      <Encabezado
        titulo="Asistencia y demanda"
        accion={
          <a href={`/api/reportes/asistencia.csv${filtros}`} download className={clasesBoton('secundario')}>
            <Download aria-hidden className="size-4.5" /> Descargar en CSV
          </a>
        }
      >
        {admin ? 'Todas las tutorías de la plataforma. Sirve para decidir dónde y a qué hora abrir más.' : 'Las tutorías que impartes.'}
      </Encabezado>

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <Opciones
          etiqueta="Período"
          oculta
          valor={periodo}
          opciones={[['30', 'Últimos 30 días'], ['90', '90 días'], ['otro', 'Otras fechas']]}
          alCambiar={(p) => {
            setPeriodo(p);
            if (p === 'otro') return;
            setDesde(claveDeDia(sumarDias(-Number(p))));
            setHasta(claveDeDia());
          }}
        />
        {periodo === 'otro' && (
          <>
            <Campo etiqueta="Desde" type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} />
            <Campo etiqueta="Hasta" type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} />
          </>
        )}
        <SelectorMateria oculta vacio="Todas las materias" valor={materia} alCambiar={setMateria} solo={admin ? undefined : usuario.materias_tutor} className="w-full sm:w-64" />
        <Opciones etiqueta="Modalidad" oculta valor={modalidad} alCambiar={setModalidad} opciones={[['todas', 'Todas'], ['en_linea', 'En línea'], ['presencial', 'Presenciales']]} />
      </div>

      {!data ? (
        <Espera error={error} alReintentar={() => mutate()} />
      ) : (
        <div className={clsx('space-y-6 transition-opacity', isValidating && 'opacity-60')}>{data.por_materia.length === 0 ? <Vacio titulo="No hubo tutorías con estos filtros">Prueba con un período más largo o con otra materia.</Vacio> : <Asistencia d={data} />}</div>
      )}
      {data && (
        <div className="mt-6 space-y-6">
          {admin && data.solicitudes.length > 0 && <Solicitudes filas={data.solicitudes} />}
          <Ausentes filas={data.dejaron_de_asistir} conTutor={admin} />
        </div>
      )}
    </>
  );
}

function Asistencia({ d }: { d: Reporte }) {
  const esperados = suma(d.por_materia, (m) => m.esperados);
  const asistentes = suma(d.por_materia, (m) => m.asistentes);
  const enEspera = suma(d.por_materia, (m) => m.en_espera);
  const mayor = Math.max(...d.por_materia.map((m) => m.inscritos));
  const bloque = (dia: number, hora: number) => d.por_horario.find((h) => h.dia === dia && h.hora === hora)!;
  return (
    <>
      <Cifras className="grid-cols-2 lg:grid-cols-4">
        <Cifra nombre="Sesiones" valor={numero(suma(d.por_materia, (m) => m.sesiones))} />
        <Cifra nombre="Inscripciones" valor={numero(suma(d.por_materia, (m) => m.inscritos))} detalle={`de ${numero(suma(d.por_materia, (m) => m.cupos))} cupos`} />
        <Cifra nombre="En lista de espera" valor={numero(enEspera)} />
        <Cifra nombre="Asistencia" valor={porcentaje(asistentes, esperados)} detalle={esperados > 0 && `${numero(asistentes)} de ${numero(esperados)}`} />
      </Cifras>

      <Panel titulo="Por materia">
        <Tabla
          nombre="Asistencia y demanda por materia"
          filas={d.por_materia}
          clave={(m) => m.materia_id}
          columnas={[
            { titulo: 'Materia', celda: (m) => <span className="font-medium">{m.materia}</span>, className: 'min-w-36' },
            { titulo: 'Sesiones', celda: (m) => numero(m.sesiones), numero: true, className: 'hidden sm:table-cell' },
            { titulo: 'Inscritos', celda: (m) => numero(m.inscritos), numero: true },
            { titulo: <span className="sr-only">Comparación de inscritos</span>, celda: (m) => <BarraDeFila valor={m.inscritos} maximo={mayor} className="mt-1.5" />, className: 'hidden w-1/4 md:table-cell' },
            { titulo: 'Cupos ocupados', celda: (m) => porcentaje(m.inscritos, m.cupos), numero: true, className: 'hidden sm:table-cell' },
            { titulo: 'En espera', celda: (m) => (m.en_espera > 0 ? <Etiqueta tono="amarillo">{numero(m.en_espera)}</Etiqueta> : '0'), numero: true },
            {
              titulo: 'Asistieron',
              celda: (m) => (
                <span className="flex items-center justify-end gap-2.5">
                  {m.esperados > 0 && <Medidor valor={(100 * m.asistentes) / m.esperados} className="hidden w-16 sm:block" />}
                  <span className="w-11">{porcentaje(m.asistentes, m.esperados)}</span>
                </span>
              ),
              numero: true,
            },
          ]}
        />
      </Panel>

      <Panel titulo="Por día y hora">
        <p className="mb-4 text-gris">Personas inscritas o en lista de espera, según la hora en que empieza la sesión.</p>
        <div className="max-w-2xl">
          <MapaHorario
            unidad="Personas"
            bloques={d.por_horario.map((h) => ({ dia: h.dia, hora: h.hora, valor: h.demanda }))}
            detalle={(dia, hora) => {
              const h = bloque(dia, hora);
              return (
                <>
                  <strong className="block text-base">{plural(h.demanda, 'persona', 'personas')}</strong>
                  {plural(h.sesiones, 'sesión', 'sesiones')}
                  {h.esperados > 0 && `, asistió el ${porcentaje(h.asistentes, h.esperados)}`}
                </>
              );
            }}
          />
        </div>
        <EnTabla>
          <Tabla
            nombre="Demanda y asistencia por día y hora"
            filas={d.por_horario}
            clave={(h) => `${h.dia}-${h.hora}`}
            columnas={[
              { titulo: 'Día', celda: (h) => <span className="capitalize">{nombreDeDia(h.dia)}</span> },
              { titulo: 'Hora', celda: (h) => nombreDeHora(h.hora) },
              { titulo: 'Sesiones', celda: (h) => numero(h.sesiones), numero: true },
              { titulo: 'Personas', celda: (h) => numero(h.demanda), numero: true },
              { titulo: 'Asistieron', celda: (h) => porcentaje(h.asistentes, h.esperados), numero: true },
            ]}
          />
        </EnTabla>
      </Panel>
    </>
  );
}

/** Lo que se pidió y no necesariamente tiene una tutoría abierta. */
const Solicitudes = ({ filas }: { filas: Reporte['solicitudes'] }) => (
  <Panel titulo="Tutorías que pidieron los estudiantes">
    <Tabla
      nombre="Solicitudes de tutoría por materia"
      filas={filas}
      clave={(s) => s.materia_id}
      columnas={[
        { titulo: 'Materia', celda: (s) => <span className="font-medium">{s.materia}</span>, className: 'min-w-36' },
        { titulo: 'Solicitudes', celda: (s) => numero(s.solicitudes), numero: true },
        { titulo: <span className="sr-only">Comparación de solicitudes</span>, celda: (s) => <BarraDeFila valor={s.solicitudes} maximo={Math.max(...filas.map((f) => f.solicitudes))} className="mt-1.5" />, className: 'hidden w-1/3 sm:table-cell' },
        { titulo: 'Sin atender', celda: (s) => (s.sin_atender > 0 ? <Etiqueta tono="amarillo">{numero(s.sin_atender)}</Etiqueta> : '0'), numero: true },
      ]}
    />
  </Panel>
);

function Ausentes({ filas, conTutor }: { filas: Ausente[]; conTutor: boolean }) {
  const [a, setA] = useState<Ausente | null>(null);
  const avisar = useAvisar();
  const { enviando, error, enviar, setError } = useEnvio();
  return (
    <Panel titulo="Dejaron de asistir">
      <p className="mb-3 text-gris">Fueron al menos una vez y faltaron a las dos últimas sesiones o más que dio ese tutor de esa materia.</p>
      {filas.length === 0 ? (
        <p>Nadie en este período.</p>
      ) : (
        <Tabla
          nombre="Estudiantes que dejaron de asistir"
          filas={filas}
          clave={(f) => `${f.id}-${f.materia}-${f.tutor}`}
          columnas={[
            {
              titulo: 'Estudiante',
              celda: (f) => (
                <>
                  <span className="font-medium">{nombreCompleto(f)}</span>
                  <span className="block text-gris sm:hidden">
                    {f.materia}. Última vez: {fecha(f.ultima)}
                  </span>
                </>
              ),
            },
            { titulo: 'Materia', celda: (f) => f.materia, className: 'hidden min-w-36 sm:table-cell' },
            ...(conTutor ? [{ titulo: 'Tutor', celda: (f: Ausente) => f.tutor, className: 'hidden min-w-32 sm:table-cell' }] : []),
            { titulo: 'Última vez', celda: (f) => fecha(f.ultima), className: 'hidden whitespace-nowrap sm:table-cell' },
            { titulo: 'Fue a', celda: (f) => numero(f.asistencias), numero: true, className: 'hidden sm:table-cell' },
            { titulo: 'Faltó a', celda: (f) => numero(f.faltas), numero: true, className: 'whitespace-nowrap' },
            {
              titulo: <span className="sr-only">Acciones</span>,
              celda: (f) => (
                <Boton variante="secundario" tamano="chico" onClick={() => (setError(null), setA(f))}>
                  <Send aria-hidden className="size-4" />
                  <span className="sr-only sm:not-sr-only">Escribirle</span>
                </Boton>
              ),
              className: 'text-right',
            },
          ]}
        />
      )}
      {a && (
        <Dialogo titulo={`Escribirle a ${a.nombre}`} alCerrar={() => setA(null)}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              const { mensaje } = valoresDe(e);
              enviar(async () => {
                await pedir('POST', '/reportes/recordatorios', { usuario_id: a.id, mensaje });
                setA(null);
                avisar('Mensaje enviado');
              });
            }}
          >
            <AreaTexto
              etiqueta="Mensaje"
              name="mensaje"
              rows={5}
              required
              minLength={10}
              maxLength={1000}
              defaultValue={`Hola, ${a.nombre}. Hace ${plural(a.faltas, 'sesión', 'sesiones')} que no te vemos en las tutorías de ${a.materia}. Si el horario ya no te sirve, pide otro en la agenda o una tutoría en línea.`}
              ayuda="Le llega como notificación y por correo."
            />
            <NotaDeError error={error} />
            <div className="flex justify-end gap-2">
              <Boton variante="secundario" onClick={() => setA(null)}>
                Volver
              </Boton>
              <Boton type="submit" cargando={enviando}>
                Enviar
              </Boton>
            </div>
          </form>
        </Dialogo>
      )}
    </Panel>
  );
}
