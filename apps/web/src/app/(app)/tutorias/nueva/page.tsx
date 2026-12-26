'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { EditorTutoria } from '@/componentes/editor-tutoria';
import { Encabezado, EnlaceBoton, Vacio } from '@/componentes/ui';
import { esAdmin, esTutor, useUsuario } from '@/lib/sesion';
import type { Modalidad } from '@/lib/tipos';

export default function Pagina() {
  return (
    <Suspense>
      <TutoriaNueva />
    </Suspense>
  );
}

function TutoriaNueva() {
  const usuario = useUsuario();
  const q = useSearchParams();
  if (!esTutor(usuario) && !esAdmin(usuario)) {
    return (
      <Vacio titulo="Para publicar tutorías tienes que estar verificado" accion={<EnlaceBoton href="/ser-tutor">Quiero ser tutor</EnlaceBoton>}>
        Se verifica materia por materia: la nota que sacaste, la recomendación de un profesor y una inducción corta.
      </Vacio>
    );
  }
  const modalidad = q.get('modalidad');
  return (
    <>
      <Encabezado titulo="Publicar una tutoría">Los estudiantes reservan su cupo y reciben un recordatorio antes de empezar.</Encabezado>
      <EditorTutoria
        inicial={{
          materia: Number(q.get('materia')) || null,
          tema: Number(q.get('tema')) || null,
          modalidad: modalidad === 'en_linea' || modalidad === 'presencial' ? (modalidad as Modalidad) : null,
          solicitud: q.get('solicitud'),
        }}
      />
    </>
  );
}
