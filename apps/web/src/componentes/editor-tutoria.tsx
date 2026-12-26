'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { consulta, pedir, useDatos } from '@/lib/api';
import { useCatalogo } from '@/lib/catalogo';
import { useEnvio } from '@/lib/envio';
import { aIso, claveDeDia, diaCercano, hora, horaDeCampo, sumarDias } from '@/lib/fechas';
import { esAdmin, useUsuario } from '@/lib/sesion';
import { nombreCompleto, plural } from '@/lib/textos';
import type { FichaMaterial, Modalidad, Solicitud, Tutoria } from '@/lib/tipos';
import { SelectorMateria, SelectorTema } from './materias';
import { useAvisar } from './proveedores';
import { AreaTexto, Boton, Campo, Casilla, EnlaceBoton, Nota, NotaDeError, Opciones, Panel, Selector } from './ui';

interface Inicial {
  materia: number | null;
  tema: number | null;
  modalidad: Modalidad | null;
  solicitud: string | null;
}

/** Publica una tutoría nueva o cambia una que ya existe. */
export function EditorTutoria({ t, inicial }: { t?: Tutoria; inicial?: Inicial }) {
  const usuario = useUsuario();
  const router = useRouter();
  const avisar = useAvisar();
  const catalogo = useCatalogo();
  const { enviando, error, enviar, campo } = useEnvio();
  const [d, setD] = useState({
    modalidad: t?.modalidad ?? inicial?.modalidad ?? ('en_linea' as Modalidad),
    materia_id: t?.materia_id ?? inicial?.materia ?? (usuario.materias_tutor.length === 1 ? usuario.materias_tutor[0]! : null),
    tema_id: t?.tema_id ?? inicial?.tema ?? null,
    titulo: t?.titulo ?? '',
    descripcion: t?.descripcion ?? '',
    dia: t ? claveDeDia(t.inicio) : claveDeDia(sumarDias(1)),
    hora: t ? horaDeCampo(t.inicio) : '15:00',
    minutos: t ? Math.round((new Date(t.fin).getTime() - new Date(t.inicio).getTime()) / 60_000) : 60,
    cupo: t ? String(t.cupo) : '',
    lugar: t?.lugar ?? '',
    materiales: t?.materiales.map((m) => m.id) ?? [],
    semanas: 1,
  });
  const cambiar = (x: Partial<typeof d>) => setD((antes) => ({ ...antes, ...x }));
  const solicitudes = useDatos<{ solicitudes: Solicitud[] }>(inicial?.solicitud ? '/solicitudes-tutoria?vista=atender' : null);
  const solicitud = solicitudes.data?.solicitudes.find((s) => s.id === inicial?.solicitud);
  const documentos = useDatos<{ materiales: FichaMaterial[] }>(d.materia_id ? `/materiales${consulta({ materia: d.materia_id })}` : null).data?.materiales.filter((m) => m.estado === 'publicado') ?? [];
  const enLinea = d.modalidad === 'en_linea';
  const tema = catalogo.temas.find((x) => x.id === d.tema_id)?.nombre;
  const duraciones = [...new Set([45, 60, 90, 120, 180, d.minutos])].sort((a, b) => a - b);

  return (
    <form
      className="max-w-3xl space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        enviar(async () => {
          const cuerpo = {
            materia_id: d.materia_id,
            tema_id: d.tema_id,
            titulo: d.titulo,
            descripcion: d.descripcion,
            inicio: aIso(d.dia, d.hora),
            minutos: d.minutos,
            cupo: Number(d.cupo) || (enLinea ? 6 : 20),
            lugar: enLinea ? null : d.lugar,
            materiales: d.materiales,
          };
          if (t) {
            await pedir('PUT', `/tutorias/${t.id}`, cuerpo);
            avisar('Tutoría guardada');
            router.push(`/tutorias/${t.id}`);
          } else {
            const { id, ids } = await pedir<{ id: string; ids: string[] }>('POST', '/tutorias', { ...cuerpo, modalidad: d.modalidad, semanas: d.semanas, solicitud_id: solicitud?.id ?? null });
            avisar(ids.length > 1 ? `Publicaste ${ids.length} tutorías` : 'Tutoría publicada');
            router.push(`/tutorias/${id}`);
          }
        });
      }}
    >
      {solicitud && (
        <Nota titulo={`Respondes a la solicitud de ${nombreCompleto(solicitud.estudiante)}`}>
          <p>{solicitud.detalle}</p>
          {solicitud.disponibilidad && <p>Puede: {solicitud.disponibilidad}</p>}
        </Nota>
      )}
      <Panel titulo="Qué vas a explicar" className="space-y-4">
        {!t && <Opciones etiqueta="Modalidad" valor={d.modalidad} alCambiar={(modalidad) => cambiar({ modalidad })} opciones={[['en_linea', 'En línea'], ['presencial', 'Presencial']]} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectorMateria valor={d.materia_id} alCambiar={(materia_id) => cambiar({ materia_id, tema_id: null, materiales: [] })} solo={esAdmin(usuario) ? undefined : usuario.materias_tutor} required error={campo('materia_id')} />
          <SelectorTema materiaId={d.materia_id} valor={d.tema_id} alCambiar={(tema_id) => cambiar({ tema_id })} error={campo('tema_id')} />
        </div>
        <Campo etiqueta="Título" value={d.titulo} onChange={(e) => cambiar({ titulo: e.target.value })} required minLength={3} maxLength={160} placeholder={tema ? `Ejercicios de ${tema.charAt(0).toLowerCase()}${tema.slice(1)}` : 'Repaso para el primer parcial'} error={campo('titulo')} />
        <AreaTexto etiqueta="Descripción" value={d.descripcion} onChange={(e) => cambiar({ descripcion: e.target.value })} maxLength={2000} rows={3} ayuda="Qué se va a ver y qué conviene repasar o llevar." />
      </Panel>

      <Panel titulo="Cuándo y dónde" className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo etiqueta="Día" type="date" value={d.dia} min={claveDeDia()} onChange={(e) => cambiar({ dia: e.target.value })} required error={campo('inicio')} />
          <Campo etiqueta="Hora de inicio" type="time" step={300} value={d.hora} onChange={(e) => cambiar({ hora: e.target.value })} required />
          <Selector etiqueta="Duración" value={d.minutos} onChange={(e) => cambiar({ minutos: Number(e.target.value) })}>
            {duraciones.map((m) => (
              <option key={m} value={m}>
                {m % 60 === 0 ? plural(m / 60, 'hora', 'horas') : m === 90 ? 'Hora y media' : `${m} minutos`}
              </option>
            ))}
          </Selector>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {!enLinea && <Campo etiqueta="Salón o lugar" value={d.lugar} onChange={(e) => cambiar({ lugar: e.target.value })} required maxLength={160} placeholder="Módulo de aulas, salón 12" error={campo('lugar')} />}
          <Campo etiqueta="Cupos" type="number" inputMode="numeric" min={1} max={200} value={d.cupo} onChange={(e) => cambiar({ cupo: e.target.value })} placeholder={enLinea ? '6' : '20'} ayuda={enLinea ? 'La videollamada está pensada para grupos pequeños.' : undefined} error={campo('cupo')} />
        </div>
        {!t && (
          <div>
            <Casilla checked={d.semanas > 1} onChange={(e) => cambiar({ semanas: e.target.checked ? 4 : 1 })}>
              Se repite cada semana a la misma hora
            </Casilla>
            {d.semanas > 1 && <Campo etiqueta="Cantidad de semanas" type="number" inputMode="numeric" min={2} max={18} value={d.semanas} onChange={(e) => cambiar({ semanas: Math.min(18, Math.max(2, Number(e.target.value) || 2)) })} className="mt-3 max-w-48" />}
          </div>
        )}
      </Panel>

      {documentos.length > 0 && (
        <Panel titulo="Documentos para repasar antes">
          <div className="max-h-60 space-y-2 overflow-y-auto">
            {documentos.map((m) => (
              <Casilla key={m.id} checked={d.materiales.includes(m.id)} onChange={(e) => cambiar({ materiales: e.target.checked ? [...d.materiales, m.id] : d.materiales.filter((x) => x !== m.id) })}>
                {m.titulo} <span className="text-gris">({nombreCompleto(m.autor)})</span>
              </Casilla>
            ))}
          </div>
        </Panel>
      )}

      <NotaDeError error={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Boton type="submit" cargando={enviando}>
          {t ? 'Guardar cambios' : 'Publicar'}
        </Boton>
        <EnlaceBoton href={t ? `/tutorias/${t.id}` : '/tutorias'} variante="secundario">
          Volver
        </EnlaceBoton>
        {d.dia && d.hora && (
          <p className="text-gris">
            {diaCercano(aIso(d.dia, d.hora))}, {hora(aIso(d.dia, d.hora))}
            {d.semanas > 1 && `, ${d.semanas} semanas seguidas`}
          </p>
        )}
      </div>
    </form>
  );
}
