'use client';
import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { ConSesion } from '@/componentes/armazon';
import { EnlaceBoton, Espera, Vacio } from '@/componentes/ui';
import { useDatos } from '@/lib/api';
import type { Tutoria } from '@/lib/tipos';

const Sala = dynamic(() => import('@/componentes/sala/sala'), { ssr: false, loading: () => <Cargando /> });
const Cargando = () => (
  <div className="mx-auto max-w-4xl p-8">
    <Espera filas={2} alto="h-40" />
  </div>
);

export default function Pagina() {
  return (
    <ConSesion>
      <PaginaDeSala />
    </ConSesion>
  );
}

/** La sala ocupa toda la pantalla, por eso va fuera del armazón con menú. */
function PaginaDeSala() {
  const { id } = useParams<{ id: string }>();
  const { data: t, error } = useDatos<Tutoria>(`/tutorias/${id}`, { revalidateOnFocus: false });
  if (!t) return error ? <div className="mx-auto max-w-4xl p-8"><Espera error={error} /></div> : <Cargando />;
  const motivo =
    t.modalidad !== 'en_linea' ? 'Esta tutoría es presencial.' : t.estado === 'cancelada' ? 'Esta tutoría se canceló.' : t.estado === 'finalizada' ? 'La tutoría ya terminó.' : !t.participa ? 'Reserva tu cupo para poder entrar.' : null;
  if (motivo) {
    return (
      <div className="mx-auto max-w-xl p-8 pt-20">
        <Vacio titulo={motivo} accion={<EnlaceBoton href={`/tutorias/${t.id}`}>Ver la tutoría</EnlaceBoton>} />
      </div>
    );
  }
  return <Sala t={t} />;
}
