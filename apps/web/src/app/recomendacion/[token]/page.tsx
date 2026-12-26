import type { Metadata } from 'next';
import { Franja, Marca } from '@/componentes/marca';
import { Recomendar } from './formulario';

export const metadata: Metadata = { title: 'Recomendación de un tutor', robots: { index: false }, referrer: 'no-referrer' };

export default async function Pagina({ params }: PageProps<'/recomendacion/[token]'>) {
  const { token } = await params;
  return (
    <>
      <Franja className="h-1.5" />
      <main className="mx-auto w-full max-w-xl px-4 py-8 sm:py-14">
        <Marca className="mb-7 text-2xl" />
        <Recomendar token={token} />
      </main>
    </>
  );
}
