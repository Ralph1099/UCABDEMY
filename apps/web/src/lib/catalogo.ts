'use client';
import { useMemo } from 'react';
import { useDatos } from './api';
import type { Catalogo, Materia } from './tipos';

/** Carreras, materias y temas: la clasificación común de los seis módulos. Cambia poco, así que se pide una vez. */
export function useCatalogo() {
  const { data } = useDatos<Catalogo>('/catalogo', { revalidateOnFocus: false, revalidateIfStale: false });
  return useMemo(() => {
    const vacio: Catalogo = { carreras: [], materias: [], plan: [], prelaciones: [], temas: [] };
    const c = data ?? vacio;
    const porId = new Map(c.materias.map((m) => [m.id, m]));
    // Dos planes pueden tener materias distintas con el mismo nombre: en ese caso se muestra también el código.
    const veces = new Map<string, number>();
    for (const m of c.materias) veces.set(m.nombre, (veces.get(m.nombre) ?? 0) + 1);
    return {
      ...c,
      listo: !!data,
      materia: (id: number) => porId.get(id),
      nombreDe: (m: Materia) => ((veces.get(m.nombre) ?? 0) > 1 ? `${m.nombre} (${m.codigo})` : m.nombre),
      temasDe: (materiaId: number | null) => c.temas.filter((t) => t.materia_id === materiaId),
      nombreDeCarrera: (id: number | null) => {
        const carrera = c.carreras.find((x) => x.id === id);
        return carrera ? `${carrera.nombre}${carrera.plan ? `, ${carrera.plan}` : ''}` : null;
      },
      /** Materias de una carrera agrupadas por semestre, en orden. */
      semestres: (carreraId: number | null) => {
        const grupos = new Map<number, Materia[]>();
        for (const f of c.plan) {
          if (f.carrera_id !== carreraId) continue;
          const m = porId.get(f.materia_id);
          if (m) grupos.set(f.semestre, [...(grupos.get(f.semestre) ?? []), m]);
        }
        return [...grupos].sort((a, b) => a[0] - b[0]);
      },
    };
  }, [data]);
}
export type UsoDeCatalogo = ReturnType<typeof useCatalogo>;
