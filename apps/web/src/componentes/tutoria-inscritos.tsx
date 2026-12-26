'use client';
import { useState } from 'react';
import { pedir } from '@/lib/api';
import { useAhora } from '@/lib/ahora';
import { useEnvio, valoresDe } from '@/lib/envio';
import { nombreCompleto, plural } from '@/lib/textos';
import type { Tutoria } from '@/lib/tipos';
import { Valoracion } from './estrellas';
import { Avatar, Boton, Campo, NotaDeError, Panel } from './ui';

const REGISTRO = { sala: 'Entró a la sala', qr: 'Con el QR', codigo: 'Con el código', manual: 'La marcó el tutor' } as const;

/** Lista de la sesión, para quien la dirige: marcar o corregir la asistencia y ver las opiniones. */
export function Inscritos({ t, alCambiar }: { t: Tutoria; alCambiar: () => Promise<unknown> }) {
  const ahora = useAhora();
  const { enviando, error, enviar } = useEnvio();
  const [cambiando, setCambiando] = useState<string | null>(null);
  const lista = t.inscripciones ?? [];
  const inscritos = lista.filter((i) => i.estado === 'inscrito');
  const espera = lista.filter((i) => i.estado === 'en_espera');
  const inicio = new Date(t.inicio).getTime();
  const sePuedeMarcar = t.estado !== 'cancelada' && ahora >= inicio - 15 * 60_000 && ahora <= new Date(t.fin).getTime() + 7 * 86_400_000;
  const asistieron = inscritos.filter((i) => i.asistencia_en).length;

  const marcar = (usuario_id: string, asistio: boolean) => {
    setCambiando(usuario_id);
    return enviar(async () => {
      await pedir('PUT', `/tutorias/${t.id}/asistencias`, { usuario_id, asistio });
      await alCambiar();
    });
  };

  return (
    <Panel titulo={sePuedeMarcar ? `Asistencia: ${asistieron} de ${inscritos.length}` : plural(inscritos.length, 'inscrito', 'inscritos')}>
      <NotaDeError error={error} className="mb-3" />
      {inscritos.length === 0 && <p className="text-gris">Todavía no se ha inscrito nadie.</p>}
      <ul className="divide-y divide-linea">
        {inscritos.map((i) => (
          <li key={i.id} className="flex items-center gap-3 py-2.5">
            <Avatar persona={i} tamano="size-9" />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="font-medium">{nombreCompleto(i)}</p>
              <p className="truncate text-gris">{i.asistencia_en && i.metodo ? REGISTRO[i.metodo] : i.correo}</p>
            </div>
            {sePuedeMarcar && (
              <label className="flex shrink-0 items-center gap-2">
                <input type="checkbox" checked={!!i.asistencia_en} disabled={enviando && cambiando === i.id} onChange={(e) => marcar(i.id, e.target.checked)} className="size-5 accent-verde" />
                Asistió
              </label>
            )}
          </li>
        ))}
      </ul>
      {espera.length > 0 && (
        <p className="mt-3 border-t border-linea pt-3">
          <span className="font-medium">En espera:</span> {espera.map(nombreCompleto).join(', ')}
        </p>
      )}
      {sePuedeMarcar && t.modalidad === 'presencial' && (
        <form
          className="mt-4 flex flex-wrap items-end gap-2 border-t border-linea pt-4"
          onSubmit={(e) => {
            const v = valoresDe(e);
            const formulario = e.currentTarget;
            enviar(async () => {
              await pedir('PUT', `/tutorias/${t.id}/asistencias`, { correo: v.correo, asistio: true });
              formulario.reset();
              await alCambiar();
            });
          }}
        >
          <Campo etiqueta="Registrar a alguien que vino sin teléfono" name="correo" type="email" required placeholder="Su correo institucional" className="min-w-60 flex-1" />
          <Boton type="submit" variante="secundario" cargando={enviando && !cambiando}>
            Registrar
          </Boton>
        </form>
      )}
      {t.opiniones && t.opiniones.length > 0 && (
        <div className="mt-4 border-t border-linea pt-4">
          <h3 className="text-lg">Lo que opinaron</h3>
          <ul className="mt-2 space-y-2">
            {t.opiniones.map((o, i) => (
              <li key={i} className="flex gap-3">
                <span className="shrink-0">
                  <Valoracion promedio={o.puntaje} votos={1} />
                </span>
                <span>{o.comentario || <span className="text-gris">Sin comentario</span>}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
