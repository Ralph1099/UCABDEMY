'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { FilaTutoria } from '@/componentes/fichas';
import { SelectorMateria, SelectorTema } from '@/componentes/materias';
import { useAvisar } from '@/componentes/proveedores';
import { AreaTexto, Boton, Campo, Encabezado, EnlaceBoton, NotaDeError, Opciones, Panel } from '@/componentes/ui';
import { consulta, pedir, useDatos } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';
import { useUsuario } from '@/lib/sesion';
import { plural } from '@/lib/textos';
import type { FichaTutoria } from '@/lib/tipos';

export default function Pagina() {
  return (
    <Suspense>
      <Pedir />
    </Suspense>
  );
}

function Pedir() {
  const q = useSearchParams();
  const router = useRouter();
  const avisar = useAvisar();
  const yo = useUsuario().id;
  const [materia, setMateria] = useState<number | null>(Number(q.get('materia')) || null);
  const [tema, setTema] = useState<number | null>(Number(q.get('tema')) || null);
  const [modalidad, setModalidad] = useState<'cualquiera' | 'en_linea' | 'presencial'>('cualquiera');
  const { enviando, error, enviar, campo } = useEnvio();
  const abiertas = useDatos<{ tutorias: FichaTutoria[] }>(materia ? `/tutorias${consulta({ materia, limite: 4 })}` : null).data?.tutorias.filter((t) => t.tutor.id !== yo) ?? [];
  return (
    <div className="max-w-3xl">
      <Encabezado titulo="Pedir una tutoría">Los tutores verificados de la materia reciben tu solicitud. Cuando uno abra la sesión, te llega un aviso para inscribirte.</Encabezado>
      <form
        onSubmit={(e) => {
          const v = valoresDe(e);
          enviar(async () => {
            const { tutores } = await pedir<{ tutores: number }>('POST', '/solicitudes-tutoria', { materia_id: materia, tema_id: tema, modalidad: modalidad === 'cualquiera' ? null : modalidad, detalle: v.detalle, disponibilidad: v.disponibilidad });
            avisar(tutores > 0 ? `Solicitud enviada a ${plural(tutores, 'tutor', 'tutores')}` : 'Solicitud guardada. Esta materia todavía no tiene tutores: la administración la verá en sus reportes.');
            router.push('/tutorias?vista=mias');
          });
        }}
      >
        <Panel className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectorMateria valor={materia} alCambiar={(m) => (setMateria(m), setTema(null))} required error={campo('materia_id')} />
            <SelectorTema materiaId={materia} valor={tema} alCambiar={setTema} />
          </div>
          {abiertas.length > 0 && (
            <div>
              <p className="mb-2 font-medium">Ya hay tutorías abiertas de esta materia. Quizá te sirva una:</p>
              <div className="rounded-lg border border-linea">
                {abiertas.map((t) => (
                  <FilaTutoria key={t.id} t={t} yo={yo} conDia />
                ))}
              </div>
            </div>
          )}
          <AreaTexto etiqueta="¿Qué necesitas?" name="detalle" required minLength={5} maxLength={1000} placeholder="No entiendo cuándo usar la regla de la cadena y cuándo la del producto. Tengo parcial el 20." error={campo('detalle')} />
          <Opciones etiqueta="¿Cómo la prefieres?" valor={modalidad} alCambiar={setModalidad} opciones={[['cualquiera', 'Me da igual'], ['en_linea', 'En línea'], ['presencial', 'Presencial']]} />
          <Campo etiqueta="¿Qué días y horas puedes?" name="disponibilidad" maxLength={300} placeholder="Martes y jueves después de las 4" error={campo('disponibilidad')} />
          <NotaDeError error={error} />
          <div className="flex gap-2">
            <Boton type="submit" cargando={enviando}>
              Enviar solicitud
            </Boton>
            <EnlaceBoton href="/tutorias" variante="secundario">
              Volver
            </EnlaceBoton>
          </div>
        </Panel>
      </form>
    </div>
  );
}
