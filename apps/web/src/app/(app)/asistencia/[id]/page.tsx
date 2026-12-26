'use client';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { RegistrarAsistencia } from '@/componentes/registrar-asistencia';
import { Encabezado } from '@/componentes/ui';
import { useDatos } from '@/lib/api';
import { rangoDeHoras } from '@/lib/fechas';
import type { Tutoria } from '@/lib/tipos';

export default function Pagina() {
  return (
    <Suspense>
      <DesdeElQr />
    </Suspense>
  );
}

/** A esta página lleva el QR del salón: /asistencia/<tutoría>?c=<código> */
function DesdeElQr() {
  const { id } = useParams<{ id: string }>();
  const codigo = useSearchParams().get('c');
  const { data: t } = useDatos<Tutoria>(`/tutorias/${id}`);
  return (
    <div className="mx-auto max-w-md">
      <Encabezado titulo={t?.titulo ?? 'Registrar asistencia'}>{t && `${t.lugar}, ${rangoDeHoras(t.inicio, t.fin)}`}</Encabezado>
      <RegistrarAsistencia tutoriaId={id} codigoDelQr={codigo} />
    </div>
  );
}
