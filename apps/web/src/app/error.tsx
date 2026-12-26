'use client';
import { useEffect } from 'react';
import { Boton, EnlaceBoton } from '@/componentes/ui';

export default function Fallo({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <main className="mx-auto max-w-xl px-4 py-14">
      <h1 className="text-3xl">Algo falló en esta página</h1>
      <p className="mt-2 text-gris">Lo que ya habías guardado sigue ahí. Intenta abrirla otra vez.</p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Boton onClick={retry}>Intentar de nuevo</Boton>
        <EnlaceBoton href="/inicio" variante="secundario">
          Ir al inicio
        </EnlaceBoton>
      </div>
    </main>
  );
}
