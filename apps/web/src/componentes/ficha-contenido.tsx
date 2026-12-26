'use client';
import { useState } from 'react';
import { SelectorMateria, SelectorTema } from './materias';
import { AreaTexto, Campo, Casilla } from './ui';

export interface DatosDeContenido {
  titulo: string;
  descripcion: string;
  materia_id: number | null;
  tema_id: number | null;
  /** Solo en los videos. */
  introductorio?: boolean;
}

/** Título, descripción, materia y tema: los mismos campos para videos, documentos y grabaciones. */
export function CamposDeContenido({ datos, alCambiar, campo, ejemplo, esVideo }: { datos: DatosDeContenido; alCambiar: (d: DatosDeContenido) => void; campo: (n: string) => string | undefined; ejemplo?: string; esVideo?: boolean }) {
  const [tocada, setTocada] = useState(false);
  const cambiar = (d: Partial<DatosDeContenido>) => alCambiar({ ...datos, ...d });
  return (
    <>
      <Campo etiqueta="Título" value={datos.titulo} onChange={(e) => cambiar({ titulo: e.target.value })} minLength={3} maxLength={160} required placeholder={ejemplo} error={campo('titulo')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectorMateria valor={datos.materia_id} required onBlur={() => setTocada(true)} alCambiar={(materia_id) => cambiar({ materia_id, tema_id: null })} error={campo('materia_id') ?? (tocada && !datos.materia_id ? 'Elige la materia.' : undefined)} />
        <SelectorTema materiaId={datos.materia_id} valor={datos.tema_id} alCambiar={(tema_id) => cambiar({ tema_id })} error={campo('tema_id')} />
      </div>
      <AreaTexto etiqueta="Descripción" value={datos.descripcion} onChange={(e) => cambiar({ descripcion: e.target.value })} maxLength={4000} ayuda="Qué se explica y qué hace falta saber antes." error={campo('descripcion')} />
      {esVideo && (
        <Casilla checked={datos.introductorio ?? false} onChange={(e) => cambiar({ introductorio: e.target.checked })}>
          Es un video introductorio
          <span className="block text-gris">Para quien todavía no la ha cursado. Sale en «Qué ver antes de empezar», en Planificación.</span>
        </Casilla>
      )}
    </>
  );
}
