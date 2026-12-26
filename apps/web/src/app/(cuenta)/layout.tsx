import Link from 'next/link';
import type { ReactNode } from 'react';
import { Franja, Marca } from '@/componentes/marca';

export default function Cuenta({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <Franja className="h-1.5" />
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-8 sm:py-14">
        <Link href="/" className="mb-7 inline-block">
          <Marca className="text-2xl" />
        </Link>
        <div className="rounded-lg border border-linea bg-white p-5 sm:p-7">{children}</div>
      </main>
    </div>
  );
}
