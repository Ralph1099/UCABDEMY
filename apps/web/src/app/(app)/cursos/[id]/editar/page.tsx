'use client';
import { useParams } from 'next/navigation';
import { EditorCurso, type DatosDeCurso } from '@/componentes/editor-curso';
import { Encabezado, Espera, Nota } from '@/componentes/ui';
import { useDatos } from '@/lib/api';

export default function EditarCurso() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useDatos<DatosDeCurso & { puede_editar: boolean }>(`/cursos/${id}`, { revalidateOnFocus: false });
  if (!data) return <Espera error={error} />;
  if (!data.puede_editar) return <Nota tipo="error">Solo quien creó el curso puede cambiarlo.</Nota>;
  return (
    <>
      <Encabezado titulo="Editar el curso" />
      <EditorCurso curso={data} />
    </>
  );
}
