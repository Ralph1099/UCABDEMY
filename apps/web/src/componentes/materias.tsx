'use client';
import type { ComponentProps } from 'react';
import { useCatalogo } from '@/lib/catalogo';
import { useUsuario } from '@/lib/sesion';
import { Selector } from './ui';

type Props = Omit<ComponentProps<typeof Selector>, 'children' | 'value' | 'onChange' | 'etiqueta'> & {
  etiqueta?: string;
  valor: number | null;
  alCambiar: (id: number | null) => void;
  vacio?: string;
};

/** Las materias de la malla, por semestre. Al final, las que ya no están en ella y conservan contenido. */
export function SelectorMateria({ etiqueta = 'Materia', valor, alCambiar, vacio = 'Elige una materia', solo, ...p }: Props & { solo?: number[] }) {
  const usuario = useUsuario();
  const c = useCatalogo();
  const permitida = (id: number) => !solo || solo.includes(id);
  const grupos = c.semestres(usuario.carrera_id).map(([s, ms]) => [`Semestre ${s}`, ms.filter((m) => permitida(m.id))] as const);
  const usadas = new Set(grupos.flatMap(([, ms]) => ms.map((m) => m.id)));
  const otras = c.materias.filter((m) => !usadas.has(m.id) && permitida(m.id));
  return (
    <Selector etiqueta={etiqueta} value={valor ?? ''} onChange={(e) => alCambiar(e.target.value ? Number(e.target.value) : null)} {...p}>
      <option value="">{vacio}</option>
      {[...grupos, ['Fuera de la malla', otras] as const].map(
        ([nombre, materias]) =>
          materias.length > 0 && (
            <optgroup key={nombre} label={nombre}>
              {materias.map((m) => (
                <option key={m.id} value={m.id}>
                  {c.nombreDe(m)}
                </option>
              ))}
            </optgroup>
          ),
      )}
    </Selector>
  );
}

export function SelectorTema({ etiqueta = 'Tema', materiaId, valor, alCambiar, vacio = 'Sin tema específico', ...p }: Props & { materiaId: number | null }) {
  const temas = useCatalogo().temasDe(materiaId);
  return (
    <Selector etiqueta={etiqueta} value={valor ?? ''} disabled={temas.length === 0} onChange={(e) => alCambiar(e.target.value ? Number(e.target.value) : null)} {...p}>
      <option value="">{materiaId && temas.length === 0 ? 'Esta materia no tiene temas cargados' : vacio}</option>
      {temas.map((t) => (
        <option key={t.id} value={t.id}>
          {t.nombre}
        </option>
      ))}
    </Selector>
  );
}
