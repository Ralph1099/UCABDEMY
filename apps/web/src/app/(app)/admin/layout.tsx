'use client';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Pestanas } from '@/componentes/pestanas';
import { Encabezado, Nota } from '@/componentes/ui';
import { useResumen } from '@/lib/resumen';
import { esAdmin, useUsuario } from '@/lib/sesion';

export default function Disposicion({ children }: { children: ReactNode }) {
  if (!esAdmin(useUsuario())) return <Nota titulo="Esta sección es para la administración">Si necesitas un cambio en tu cuenta, escribe a la coordinación.</Nota>;
  return <Administracion>{children}</Administracion>;
}

function Administracion({ children }: { children: ReactNode }) {
  const ruta = usePathname();
  const pendientes = useResumen().data?.pendientes;
  const con = (texto: string, n?: number) => (n ? `${texto} (${n})` : texto);
  return (
    <>
      <Encabezado titulo="Administración" />
      <Pestanas
        etiqueta="Secciones de administración"
        actual={ruta}
        opciones={[
          { id: '/admin', texto: 'Resumen' },
          { id: '/admin/usuarios', texto: 'Usuarios' },
          { id: '/admin/tutores', texto: con('Tutores', pendientes?.solicitudes_tutor) },
          { id: '/admin/contenido', texto: con('Contenido', pendientes?.denuncias) },
          { id: '/admin/catalogo', texto: 'Catálogo' },
          { id: '/admin/validacion', texto: 'Validación' },
          { id: '/admin/configuracion', texto: 'Configuración' },
        ].map((o) => ({ ...o, href: o.id }))}
      />
      {children}
    </>
  );
}
