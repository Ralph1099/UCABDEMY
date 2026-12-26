'use client';
import { EditorCurso } from '@/componentes/editor-curso';
import { Encabezado } from '@/componentes/ui';

export default function CursoNuevo() {
  return (
    <>
      <Encabezado titulo="Crear un curso">Un curso ordena videos que ya están publicados, tuyos o de otras personas, para verlos uno tras otro.</Encabezado>
      <EditorCurso curso={{ titulo: '', descripcion: '', materia_id: null, videos: [] }} />
    </>
  );
}
