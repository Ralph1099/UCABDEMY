'use client';
import { useParams } from 'next/navigation';
import { EditorTutoria } from '@/componentes/editor-tutoria';
import { Encabezado, Espera, Nota } from '@/componentes/ui';
import { useDatos } from '@/lib/api';
import type { Tutoria } from '@/lib/tipos';

export default function EditarTutoria() {
  const { id } = useParams<{ id: string }>();
  const { data: t, error } = useDatos<Tutoria>(`/tutorias/${id}`, { revalidateOnFocus: false });
  if (!t) return <Espera error={error} />;
  if (!t.dirige) return <Nota tipo="error">Solo el tutor de la sesión puede cambiarla.</Nota>;
  return (
    <>
      <Encabezado titulo="Editar la tutoría">{t.inscritos > 0 && 'Si cambias la hora o el lugar, avisamos a quienes se inscribieron.'}</Encabezado>
      <EditorTutoria t={t} />
    </>
  );
}
