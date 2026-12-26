'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { FilaTutoria, Lugar } from '@/componentes/fichas';
import { SelectorMateria } from '@/componentes/materias';
import { Pestanas } from '@/componentes/pestanas';
import { Boton, Encabezado, enlace, EnlaceBoton, Espera, Etiqueta, Opciones, Vacio } from '@/componentes/ui';
import { consulta, pedir, useDatos } from '@/lib/api';
import { diaCercano, hace, porDia } from '@/lib/fechas';
import { esAdmin, esTutor, useUsuario } from '@/lib/sesion';
import { MODALIDADES, nombreCompleto } from '@/lib/textos';
import type { FichaTutoria, Modalidad, Solicitud } from '@/lib/tipos';

export default function Pagina() {
  return (
    <Suspense>
      <Tutorias />
    </Suspense>
  );
}

function Tutorias() {
  const usuario = useUsuario();
  const atiende = esTutor(usuario) || esAdmin(usuario);
  const vista = useSearchParams().get('vista') ?? 'proximas';
  const opciones = [
    { id: 'proximas', texto: 'Agenda', href: '/tutorias' },
    { id: 'mias', texto: 'Mis tutorías', href: '/tutorias?vista=mias' },
    ...(esTutor(usuario) ? [{ id: 'imparto', texto: 'Las que imparto', href: '/tutorias?vista=imparto' }] : []),
    ...(atiende ? [{ id: 'solicitudes', texto: 'Solicitudes', href: '/tutorias?vista=solicitudes' }] : []),
    { id: 'historial', texto: 'Historial', href: '/tutorias?vista=historial' },
  ];
  return (
    <>
      <Encabezado
        titulo="Tutorías"
        accion={
          <>
            <EnlaceBoton href="/tutorias/pedir" variante={atiende ? 'secundario' : 'principal'}>
              Pedir una tutoría
            </EnlaceBoton>
            {atiende && <EnlaceBoton href="/tutorias/nueva">Publicar una tutoría</EnlaceBoton>}
          </>
        }
      />
      <Pestanas etiqueta="Vistas de tutorías" actual={vista} opciones={opciones} />
      {vista === 'mias' ? <Mias /> : vista === 'imparto' ? <Imparto /> : vista === 'solicitudes' ? <PorAtender /> : vista === 'historial' ? <Historial /> : <Agenda />}
    </>
  );
}

/** Sesiones agrupadas por día. */
function PorDia({ tutorias }: { tutorias: FichaTutoria[] }) {
  const yo = useUsuario().id;
  return (
    <div className="space-y-6">
      {porDia(tutorias).map(([dia, sesiones]) => (
        <section key={dia}>
          <h2 className="mb-2 text-lg">{diaCercano(sesiones[0]!.inicio)}</h2>
          <div className="rounded-lg border border-linea bg-white">
            {sesiones.map((t) => (
              <FilaTutoria key={t.id} t={t} yo={yo} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Agenda() {
  const [materia, setMateria] = useState<number | null>(null);
  const [modalidad, setModalidad] = useState<Modalidad | 'todas'>('todas');
  const { data, error, mutate } = useDatos<{ tutorias: FichaTutoria[] }>(`/tutorias${consulta({ materia, modalidad: modalidad === 'todas' ? null : modalidad })}`, { keepPreviousData: true });
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <SelectorMateria oculta vacio="Todas las materias" valor={materia} alCambiar={setMateria} className="w-full sm:w-80" />
        <Opciones etiqueta="Modalidad" oculta valor={modalidad} alCambiar={setModalidad} opciones={[['todas', 'Todas'], ['en_linea', 'En línea'], ['presencial', 'Presenciales']]} />
      </div>
      {!data ? (
        <Espera error={error} alReintentar={() => mutate()} />
      ) : data.tutorias.length === 0 ? (
        <Vacio titulo="No hay tutorías publicadas con estos filtros" accion={<EnlaceBoton href={`/tutorias/pedir${consulta({ materia })}`}>Pedir una tutoría</EnlaceBoton>}>
          Si pides una, los tutores verificados de la materia reciben un aviso.
        </Vacio>
      ) : (
        <PorDia tutorias={data.tutorias} />
      )}
    </>
  );
}

const ESTADOS = { abierta: ['azul', 'Esperando un tutor'], atendida: ['verde', 'Ya tiene tutoría'], cerrada: ['neutro', 'Cerrada'] } as const;

function Mias() {
  const { data, error, mutate } = useDatos<{ tutorias: FichaTutoria[] }>('/tutorias?vista=inscritas');
  const solicitudes = useDatos<{ solicitudes: Solicitud[] }>('/solicitudes-tutoria');
  const pedidas = solicitudes.data?.solicitudes ?? [];
  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  return (
    <div className="space-y-10">
      {data.tutorias.length === 0 ? (
        <Vacio titulo="No tienes tutorías próximas" accion={<EnlaceBoton href="/tutorias">Ver la agenda</EnlaceBoton>} />
      ) : (
        <PorDia tutorias={data.tutorias} />
      )}
      {pedidas.length > 0 && (
        <section>
          <h2 className="mb-2 text-xl">Tutorías que pediste</h2>
          <ul className="divide-y divide-linea rounded-lg border border-linea bg-white">
            {pedidas.map((s) => (
              <li key={s.id} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">
                    <Lugar de={s} />
                  </p>
                  <Etiqueta tono={ESTADOS[s.estado][0]}>{ESTADOS[s.estado][1]}</Etiqueta>
                </div>
                <p className="mt-1">{s.detalle}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-4 text-gris">
                  {hace(s.creada_en)}
                  {s.tutoria_id && (
                    <Link href={`/tutorias/${s.tutoria_id}`} className={enlace}>
                      Ver la tutoría
                    </Link>
                  )}
                  {s.estado === 'abierta' && (
                    <button
                      type="button"
                      className={enlace}
                      onClick={async () => {
                        await pedir('DELETE', `/solicitudes-tutoria/${s.id}`).catch(() => {});
                        solicitudes.mutate();
                      }}
                    >
                      Ya no la necesito
                    </button>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Imparto() {
  const { data, error, mutate } = useDatos<{ tutorias: FichaTutoria[] }>('/tutorias?vista=imparto');
  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  if (data.tutorias.length === 0) {
    return (
      <Vacio titulo="No tienes tutorías publicadas" accion={<EnlaceBoton href="/tutorias/nueva">Publicar una tutoría</EnlaceBoton>}>
        Publica tus horarios para que los estudiantes reserven su cupo.
      </Vacio>
    );
  }
  return <PorDia tutorias={data.tutorias} />;
}

function PorAtender() {
  const usuario = useUsuario();
  const { data, error, mutate } = useDatos<{ solicitudes: Solicitud[] }>('/solicitudes-tutoria?vista=atender');
  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  if (data.solicitudes.length === 0) return <Vacio titulo="No hay solicitudes por atender">Cuando alguien pida una tutoría de tus materias, la verás aquí y te llegará un aviso.</Vacio>;
  return (
    <ul className="space-y-3">
      {data.solicitudes.map((s) => (
        <li key={s.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 rounded-lg border border-linea bg-white p-5">
          <div className="min-w-0 flex-1 basis-80">
            <h2 className="text-lg">
              <Lugar de={s} />
            </h2>
            <p className="mt-1">{s.detalle}</p>
            {s.disponibilidad && (
              <p className="mt-1">
                <span className="font-medium">Puede:</span> {s.disponibilidad}
              </p>
            )}
            <p className="mt-1 text-gris">
              {nombreCompleto(s.estudiante)}, {hace(s.creada_en)}. {s.modalidad ? `Prefiere ${MODALIDADES[s.modalidad].toLowerCase()}.` : ''}
            </p>
          </div>
          {(!esAdmin(usuario) || esTutor(usuario)) && (
            <EnlaceBoton tamano="chico" href={`/tutorias/nueva${consulta({ solicitud: s.id, materia: s.materia_id, tema: s.tema_id, modalidad: s.modalidad })}`}>
              Abrir una tutoría
            </EnlaceBoton>
          )}
        </li>
      ))}
    </ul>
  );
}

function Historial() {
  const yo = useUsuario().id;
  const [todas, setTodas] = useState(false);
  const { data, error, mutate } = useDatos<{ tutorias: FichaTutoria[] }>(`/tutorias?vista=historial&limite=${todas ? 100 : 20}`, { keepPreviousData: true });
  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  if (data.tutorias.length === 0) return <Vacio titulo="Aquí verás las tutorías que ya pasaron">Desde cada una puedes ver la grabación y descargar la pizarra.</Vacio>;
  return (
    <>
      <div className="rounded-lg border border-linea bg-white">
        {data.tutorias.map((t) => (
          <FilaTutoria key={t.id} t={t} yo={yo} conDia />
        ))}
      </div>
      {!todas && data.tutorias.length === 20 && (
        <div className="mt-5 text-center">
          <Boton variante="secundario" onClick={() => setTodas(true)}>
            Ver más
          </Boton>
        </div>
      )}
    </>
  );
}
