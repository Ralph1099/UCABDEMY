import type { Metadata } from 'next';
import Link from 'next/link';
import { Franja, Marca } from '@/componentes/marca';
import { EnlaceBoton } from '@/componentes/ui';

export const metadata: Metadata = { title: 'Página no encontrada' };

export default function NoEncontrada() {
  return (
    <>
      <Franja className="h-1.5" />
      <main className="mx-auto max-w-xl px-4 py-14">
        <Link href="/">
          <Marca className="text-2xl" />
        </Link>
        <h1 className="mt-10 text-3xl">Esta página no existe</h1>
        <p className="mt-2 text-gris">Puede que el enlace esté incompleto o que el contenido se haya borrado.</p>
        <div className="mt-6 flex flex-wrap gap-2">
          <EnlaceBoton href="/inicio">Ir al inicio</EnlaceBoton>
          <EnlaceBoton href="/biblioteca" variante="secundario">
            Buscar en la biblioteca
          </EnlaceBoton>
        </div>
      </main>
    </>
  );
}
