'use client';
import { useState } from 'react';
import { AreaTexto, Boton, Espera, Nota, NotaDeError, Panel } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { numero } from '@/lib/textos';

interface Pedido {
  estudiante: string;
  materia: string;
  nota: number;
  motivacion: string;
  profesor_nombre: string;
  recomendacion: 'pendiente' | 'confirmada' | 'rechazada';
  estado: 'pendiente' | 'aprobada' | 'rechazada';
}

/** La abre un profesor desde su correo. No necesita cuenta: el enlace vale para una sola respuesta. */
export function Recomendar({ token }: { token: string }) {
  const ruta = `/recomendaciones/${token}`;
  const { data: p, error: fallo, mutate } = useDatos<Pedido>(ruta, { revalidateOnFocus: false });
  const [comentario, setComentario] = useState('');
  const { enviando, error, enviar } = useEnvio();
  if (fallo?.estado === 404) {
    return (
      <Panel>
        <h1 className="text-2xl">Este enlace no es válido</h1>
        <p className="mt-3">Ábralo directamente desde el correo que recibió. Si lo copió, revise que esté completo.</p>
      </Panel>
    );
  }
  if (!p) return <Espera error={fallo} alReintentar={() => mutate()} filas={1} alto="h-64" />;
  if (p.recomendacion !== 'pendiente' || p.estado !== 'pendiente') {
    return (
      <Nota tipo="bien" titulo={p.recomendacion === 'pendiente' ? 'Esta solicitud ya se cerró' : 'Su respuesta quedó registrada'}>
        {p.recomendacion === 'confirmada' ? `Usted recomendó a ${p.estudiante} para dar tutorías de ${p.materia}. Gracias por su tiempo.` : p.recomendacion === 'rechazada' ? `Usted prefirió no recomendar a ${p.estudiante}. Gracias por su tiempo.` : 'No hace falta que responda.'}
      </Nota>
    );
  }
  const responder = (decision: 'confirmada' | 'rechazada') =>
    enviar(async () => {
      await pedir('POST', ruta, { decision, comentario: comentario.trim() });
      await mutate();
    });
  return (
    <Panel>
      <h1 className="text-2xl">¿Recomienda a {p.estudiante} como tutor de {p.materia}?</h1>
      <p className="mt-3">
        {p.profesor_nombre}: {p.estudiante} quiere dar tutorías de esta materia a otros estudiantes en UCABDEMY y lo indicó a usted como referencia. Declaró una nota final de {numero(p.nota)} puntos.
      </p>
      {p.motivacion && (
        <blockquote className="mt-3 border-l-4 border-azul bg-azul-claro px-4 py-3">
          <p className="whitespace-pre-line">{p.motivacion}</p>
        </blockquote>
      )}
      <AreaTexto etiqueta="Comentario para la administración" ayuda="Opcional. El estudiante no lo ve." value={comentario} onChange={(e) => setComentario(e.target.value)} rows={3} maxLength={1000} className="mt-4" />
      <NotaDeError error={error} className="mt-4" />
      <div className="mt-4 flex flex-wrap gap-2">
        <Boton cargando={enviando} onClick={() => responder('confirmada')}>
          Sí, lo recomiendo
        </Boton>
        <Boton variante="secundario" disabled={enviando} onClick={() => responder('rechazada')}>
          No puedo recomendarlo
        </Boton>
      </div>
    </Panel>
  );
}
