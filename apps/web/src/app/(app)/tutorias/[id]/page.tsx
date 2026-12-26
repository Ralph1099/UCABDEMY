'use client';
import { CalendarDays, FileText, MapPin, Pencil, Repeat, UsersRound, Video } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { Alternativas } from '@/componentes/alternativas';
import { Confirmar, Dialogo } from '@/componentes/dialogo';
import { PonerEstrellas, Valoracion } from '@/componentes/estrellas';
import { EstadoTutoria, Lugar } from '@/componentes/fichas';
import { useAvisar } from '@/componentes/proveedores';
import { Inscritos } from '@/componentes/tutoria-inscritos';
import { RecursosDeTutoria } from '@/componentes/tutoria-recursos';
import { AreaTexto, Avatar, Boton, Casilla, enlace, EnlaceBoton, Espera, Nota, NotaDeError, Panel } from '@/componentes/ui';
import { abreEn, useAhora } from '@/lib/ahora';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { diaCercano, hora, rangoDeHoras } from '@/lib/fechas';
import { useUsuario } from '@/lib/sesion';
import { nombreCompleto, plural } from '@/lib/textos';
import type { Tutoria } from '@/lib/tipos';

export default function PaginaDeTutoria() {
  const { id } = useParams<{ id: string }>();
  const { data: t, error, mutate } = useDatos<Tutoria>(`/tutorias/${id}`, { refreshInterval: 30_000 });
  if (!t) return <Espera error={error} alReintentar={() => mutate()} />;
  return <Detalle t={t} alCambiar={() => mutate()} />;
}

function Dato({ Icono, children }: { Icono: typeof Video; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <Icono aria-hidden className="mt-0.5 size-5 shrink-0 text-verde" />
      <span>{children}</span>
    </li>
  );
}

function Detalle({ t, alCambiar }: { t: Tutoria; alCambiar: () => Promise<unknown> }) {
  const usuario = useUsuario();
  const esElTutor = t.tutor.id === usuario.id;
  const falto = t.estado === 'finalizada' && t.mi_estado === 'inscrito' && !t.mi_asistencia;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div>
        <div className="mb-2">
          <EstadoTutoria t={t} tutor={esElTutor} />
        </div>
        <h1 className="text-3xl">{t.titulo}</h1>
        <p className="mt-1">
          <Lugar de={t} />
        </p>
      </div>
      <aside className="space-y-4 lg:sticky lg:top-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        {esElTutor || (t.dirige && !t.mi_estado) ? <AccionesDelTutor t={t} alCambiar={alCambiar} /> : <AccionesDelEstudiante t={t} alCambiar={alCambiar} />}
        <Panel className="hidden lg:block">
          <QuienImparte t={t} />
        </Panel>
      </aside>
      <div className="min-w-0 space-y-6">
        {t.estado === 'cancelada' && (
          <Nota tipo="cuidado" titulo="Esta tutoría se canceló">
            {t.motivo_cancelacion}
          </Nota>
        )}
        <ul className="space-y-2.5">
          <Dato Icono={CalendarDays}>
            {diaCercano(t.inicio)}, {rangoDeHoras(t.inicio, t.fin)}
          </Dato>
          <Dato Icono={t.modalidad === 'en_linea' ? Video : MapPin}>{t.modalidad === 'en_linea' ? 'En línea, con videollamada y pizarra' : t.lugar}</Dato>
          <Dato Icono={UsersRound}>
            {t.inscritos} de {plural(t.cupo, 'cupo ocupado', 'cupos ocupados')}
            {t.en_espera > 0 && `, ${t.en_espera} en espera`}
          </Dato>
          {t.serie_id && <Dato Icono={Repeat}>Se repite cada semana</Dato>}
        </ul>
        {t.descripcion && <p className="max-w-prose whitespace-pre-wrap">{t.descripcion}</p>}
        {t.materiales.length > 0 && (
          <Panel titulo="Para repasar antes">
            <ul className="space-y-1.5">
              {t.materiales.map((m) => (
                <li key={m.id}>
                  <a href={`/api/materiales/${m.id}/archivo`} target="_blank" rel="noreferrer" className={`${enlace} inline-flex items-center gap-2`}>
                    <FileText aria-hidden className="size-4.5" />
                    {m.titulo}
                    <span className="sr-only">(PDF, se abre en otra pestaña)</span>
                  </a>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {t.participa && t.modalidad === 'en_linea' && <RecursosDeTutoria t={t} />}
        {t.dirige && <Inscritos t={t} alCambiar={alCambiar} />}
        {(falto || (t.estado === 'cancelada' && t.mi_estado)) && <Alternativas tutoriaId={t.id} materiaId={t.materia_id} temaId={t.tema_id} />}
      </div>

      <Panel className="lg:hidden">
        <QuienImparte t={t} />
      </Panel>
    </div>
  );
}

const QuienImparte = ({ t }: { t: Tutoria }) => (
  <Link href={`/usuarios/${t.tutor.id}`} className="flex items-center gap-3">
    <Avatar persona={t.tutor} tamano="size-12" />
    <span className="min-w-0 leading-snug">
      <span className="block font-medium hover:underline">{nombreCompleto(t.tutor)}</span>
      <span className="block text-gris">{plural(t.tutor_cifras.sesiones, 'sesión impartida', 'sesiones impartidas')}</span>
      {t.tutor_cifras.votos > 0 && <Valoracion promedio={t.tutor_cifras.valoracion} votos={t.tutor_cifras.votos} />}
    </span>
  </Link>
);

function AccionesDelEstudiante({ t, alCambiar }: { t: Tutoria; alCambiar: () => Promise<unknown> }) {
  const ahora = useAhora();
  const avisar = useAvisar();
  const { enviando, error, enviar } = useEnvio();
  const [salir, setSalir] = useState(false);
  const vigente = (t.estado === 'programada' || t.estado === 'en_curso') && ahora < new Date(t.fin).getTime();
  const abierta = ahora >= abreEn(t.inicio);
  const libres = t.cupo - t.inscritos;

  if (t.estado === 'cancelada') return null; // el motivo y las alternativas ya están en la página
  if (t.estado === 'finalizada' || (t.mi_asistencia && !vigente)) return t.mi_asistencia ? <Valorar t={t} alCambiar={alCambiar} /> : <Panel>{t.mi_estado === 'inscrito' ? 'No quedó registrada tu asistencia. Abajo tienes opciones para ponerte al día.' : 'Esta tutoría ya terminó.'}</Panel>;
  if (!vigente && t.mi_estado !== 'inscrito') return <Panel>Esta tutoría ya no admite inscripciones.</Panel>;

  const inscribirme = () =>
    enviar(async () => {
      const { estado } = await pedir<{ estado: string }>('POST', `/tutorias/${t.id}/inscripcion`);
      await alCambiar();
      avisar(estado === 'inscrito' ? 'Tu cupo está reservado' : 'Quedaste en la lista de espera');
    });

  return (
    <Panel className="space-y-3">
      <NotaDeError error={error} />
      {!t.mi_estado ? (
        <>
          <p>{libres > 0 ? (libres === 1 ? 'Queda un cupo.' : `Quedan ${libres} cupos.`) : 'No quedan cupos. Si alguien cancela, el lugar pasa a quien espera, en orden de llegada.'}</p>
          <Boton className="w-full" cargando={enviando} onClick={inscribirme}>
            {libres > 0 ? 'Reservar mi cupo' : 'Entrar en la lista de espera'}
          </Boton>
        </>
      ) : (
        <>
          {t.mi_estado === 'en_espera' ? (
            <p>Estás en la lista de espera. Te avisamos por correo si se libera un cupo.</p>
          ) : t.modalidad === 'en_linea' ? (
            abierta ? (
              <EnlaceBoton href={`/sala/${t.id}`} className="w-full">
                <Video aria-hidden className="size-5" /> Entrar a la sala
              </EnlaceBoton>
            ) : (
              <p>
                Tu cupo está reservado. La sala abre {diaCercano(t.inicio).toLowerCase()} a las {hora(new Date(abreEn(t.inicio)))}
              </p>
            )
          ) : t.mi_asistencia ? (
            <Nota tipo="bien">Tu asistencia está registrada.</Nota>
          ) : abierta ? (
            <EnlaceBoton href="/asistencia" className="w-full">
              Registrar mi asistencia
            </EnlaceBoton>
          ) : (
            <p>Tu cupo está reservado. Al llegar, escanea el código que muestre el tutor para registrar tu asistencia.</p>
          )}
          {!t.mi_asistencia && (
            <Boton variante="suave" tamano="chico" className="w-full" onClick={() => setSalir(true)}>
              {t.mi_estado === 'en_espera' ? 'Salir de la lista' : 'No puedo ir'}
            </Boton>
          )}
        </>
      )}
      {salir && (
        <Confirmar
          titulo={t.mi_estado === 'en_espera' ? '¿Salir de la lista de espera?' : '¿Cancelar tu inscripción?'}
          accion={t.mi_estado === 'en_espera' ? 'Salir de la lista' : 'Cancelar mi inscripción'}
          alCerrar={() => setSalir(false)}
          alConfirmar={async () => {
            await pedir('DELETE', `/tutorias/${t.id}/inscripcion`);
            await alCambiar();
          }}
        >
          <p>{t.mi_estado === 'en_espera' ? 'Perderás tu lugar en la fila.' : t.en_espera > 0 ? 'Tu cupo pasa a la primera persona que espera.' : 'Tu cupo queda libre para otra persona.'}</p>
        </Confirmar>
      )}
    </Panel>
  );
}

function Valorar({ t, alCambiar }: { t: Tutoria; alCambiar: () => Promise<unknown> }) {
  const [puntaje, setPuntaje] = useState<number | null>(t.mi_puntaje);
  const [comentario, setComentario] = useState('');
  const [enviado, setEnviado] = useState(false);
  const { enviando, error, enviar } = useEnvio();
  if (enviado) return <Nota tipo="bien">Gracias por tu opinión.</Nota>;
  return (
    <Panel titulo={t.mi_puntaje ? 'Tu valoración' : '¿Cómo te fue?'} className="space-y-3">
      <PonerEstrellas etiqueta="Valoración de la tutoría" valor={puntaje} alCambiar={setPuntaje} sePuedeQuitar={false} />
      {puntaje !== null && puntaje !== t.mi_puntaje && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            enviar(async () => {
              await pedir('PUT', `/tutorias/${t.id}/valoracion`, { puntaje, comentario });
              setEnviado(true);
              await alCambiar();
            });
          }}
        >
          <AreaTexto etiqueta="Comentario (opcional)" rows={3} value={comentario} onChange={(e) => setComentario(e.target.value)} maxLength={1000} ayuda="El tutor lo ve sin tu nombre." />
          <NotaDeError error={error} />
          <Boton type="submit" cargando={enviando} className="w-full">
            Enviar
          </Boton>
        </form>
      )}
    </Panel>
  );
}

function AccionesDelTutor({ t, alCambiar }: { t: Tutoria; alCambiar: () => Promise<unknown> }) {
  const ahora = useAhora();
  const usuario = useUsuario();
  const [ventana, setVentana] = useState<'cancelar' | 'terminar' | null>(null);
  const abierta = t.estado === 'programada' || t.estado === 'en_curso';
  const empezo = ahora >= new Date(t.inicio).getTime();
  const codigoListo = ahora >= abreEn(t.inicio) && ahora <= new Date(t.fin).getTime() + 15 * 60_000;
  if (t.estado === 'cancelada') return null;
  if (!abierta) {
    const sinAsistencia = t.inscritos > 0 && !t.inscripciones?.some((i) => i.asistencia_en);
    return (
      <>
        {codigoListo && t.modalidad === 'presencial' && (
          <EnlaceBoton href={`/codigo/${t.id}`} className="w-full">
            Mostrar el código de asistencia
          </EnlaceBoton>
        )}
        {sinAsistencia && (
          <Panel className="space-y-3">
            <p>No quedó registrada la asistencia de nadie. Si la sesión no se pudo dar, por ejemplo porque se fue la luz, dilo aquí para que no cuente como falta.</p>
            <Boton variante="secundario" className="w-full" onClick={() => setVentana('cancelar')}>
              No se pudo dar
            </Boton>
            {ventana === 'cancelar' && <Cancelar t={t} alCerrar={() => setVentana(null)} alCambiar={alCambiar} />}
          </Panel>
        )}
      </>
    );
  }
  return (
    <Panel className="space-y-2.5">
      {t.modalidad === 'en_linea' ? (
        <>
          <EnlaceBoton href={`/sala/${t.id}`} className="w-full">
            <Video aria-hidden className="size-5" /> {empezo || t.tutor.id !== usuario.id ? 'Entrar a la sala' : 'Preparar la sala'}
          </EnlaceBoton>
          {!empezo && t.tutor.id === usuario.id && <p className="text-gris">Puedes entrar antes y dejar la pizarra lista. Los estudiantes entran desde las {hora(new Date(abreEn(t.inicio)))}</p>}
        </>
      ) : codigoListo ? (
        <EnlaceBoton href={`/codigo/${t.id}`} className="w-full">
          Mostrar el código de asistencia
        </EnlaceBoton>
      ) : (
        <p className="text-gris">El código de asistencia estará disponible desde las {hora(new Date(abreEn(t.inicio)))}</p>
      )}
      <EnlaceBoton href={`/tutorias/${t.id}/editar`} variante="secundario" className="w-full">
        <Pencil aria-hidden className="size-4" /> Editar
      </EnlaceBoton>
      {empezo && (
        <Boton variante="secundario" className="w-full" onClick={() => setVentana('terminar')}>
          Dar por terminada
        </Boton>
      )}
      <Boton variante="suave" className="w-full" onClick={() => setVentana('cancelar')}>
        Cancelar la tutoría
      </Boton>
      {ventana === 'terminar' && (
        <Confirmar
          titulo="¿Terminar la tutoría?"
          accion="Terminar"
          alCerrar={() => setVentana(null)}
          alConfirmar={async () => {
            await pedir('POST', `/tutorias/${t.id}/finalizacion`);
            await alCambiar();
          }}
        >
          <p>A quienes asistieron les pedimos su valoración. A quienes faltaron les ofrecemos videos y otras tutorías.</p>
        </Confirmar>
      )}
      {ventana === 'cancelar' && <Cancelar t={t} alCerrar={() => setVentana(null)} alCambiar={alCambiar} />}
    </Panel>
  );
}

function Cancelar({ t, alCerrar, alCambiar }: { t: Tutoria; alCerrar: () => void; alCambiar: () => Promise<unknown> }) {
  const [motivo, setMotivo] = useState('');
  const [siguientes, setSiguientes] = useState(false);
  const { enviando, error, enviar, campo } = useEnvio();
  const yaPaso = t.estado === 'finalizada';
  return (
    <Dialogo titulo={yaPaso ? 'La tutoría no se pudo dar' : 'Cancelar la tutoría'} alCerrar={alCerrar}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          enviar(async () => {
            await pedir('POST', `/tutorias/${t.id}/cancelacion`, { motivo, siguientes });
            await alCambiar();
            alCerrar();
          });
        }}
      >
        <AreaTexto etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} required minLength={5} maxLength={500} rows={3} ayuda={t.inscritos > 0 ? `Se lo enviamos por correo a ${plural(t.inscritos + t.en_espera, 'persona', 'personas')}.` : undefined} error={campo('motivo')} />
        {t.serie_id && !yaPaso && (
          <Casilla checked={siguientes} onChange={(e) => setSiguientes(e.target.checked)}>
            Cancelar también las siguientes semanas
          </Casilla>
        )}
        <NotaDeError error={error} />
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>
            Volver
          </Boton>
          <Boton type="submit" variante={yaPaso ? 'principal' : 'peligro'} cargando={enviando}>
            {yaPaso ? 'Enviar' : 'Cancelar la tutoría'}
          </Boton>
        </div>
      </form>
    </Dialogo>
  );
}
