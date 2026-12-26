'use client';
import { FilaTutoria } from '@/componentes/fichas';
import { RegistrarAsistencia } from '@/componentes/registrar-asistencia';
import { Encabezado } from '@/componentes/ui';
import { useDatos } from '@/lib/api';
import { claveDeDia } from '@/lib/fechas';
import { useUsuario } from '@/lib/sesion';
import type { FichaTutoria } from '@/lib/tipos';

export default function Asistencia() {
  const yo = useUsuario().id;
  const { data } = useDatos<{ tutorias: FichaTutoria[] }>('/tutorias?vista=inscritas&modalidad=presencial');
  const hoy = data?.tutorias.filter((t) => claveDeDia(t.inicio) === claveDeDia()) ?? [];
  return (
    <div className="mx-auto max-w-md">
      <Encabezado titulo="Registrar asistencia">Escanea el código QR del salón con la cámara del teléfono, o escribe los seis números aquí. En las tutorías en línea la asistencia se registra sola al entrar a la sala.</Encabezado>
      <RegistrarAsistencia />
      {hoy.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-lg">Tus tutorías presenciales de hoy</h2>
          <div className="rounded-lg border border-linea bg-white">
            {hoy.map((t) => (
              <FilaTutoria key={t.id} t={t} yo={yo} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
