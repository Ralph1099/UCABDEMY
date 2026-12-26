'use client';
import { Maximize } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { ConSesion } from '@/componentes/armazon';
import { Franja, Marca } from '@/componentes/marca';
import { Boton, EnlaceBoton, Espera } from '@/componentes/ui';
import { useAhora } from '@/lib/ahora';
import { useDatos } from '@/lib/api';
import type { Tutoria } from '@/lib/tipos';

type Codigo = { registrados: number; inscritos: number } & ({ disponible: false } | { disponible: true; codigo: string; segundos: number });

export default function Pagina() {
  return (
    <ConSesion>
      <CodigoDelSalon />
    </ConSesion>
  );
}

/** Pantalla para proyectar en el salón: el código y su QR cambian cada minuto. */
function CodigoDelSalon() {
  const { id } = useParams<{ id: string }>();
  const ahora = useAhora(1000);
  const { data: t, error } = useDatos<Tutoria>(`/tutorias/${id}`);
  const [vence, setVence] = useState(0);
  const { data: c, error: errorCodigo, mutate } = useDatos<Codigo>(`/tutorias/${id}/codigo`, {
    refreshInterval: 5000,
    refreshWhenHidden: true,
    onSuccess: (nuevo) => setVence(nuevo.disponible ? Date.now() + nuevo.segundos * 1000 : 0),
  });
  const [qr, setQr] = useState<string | null>(null);
  const codigo = c?.disponible ? c.codigo : null;
  const segundos = Math.max(0, Math.ceil((vence - ahora) / 1000));

  useEffect(() => {
    if (codigo) QRCode.toDataURL(`${location.origin}/asistencia/${id}?c=${codigo}`, { width: 900, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#14231c' } }).then(setQr);
  }, [codigo, id]);
  useEffect(() => {
    if (codigo && segundos === 0) mutate();
  }, [codigo, segundos, mutate]);

  if (!t || !c) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <Espera error={error ?? errorCodigo} />
      </div>
    );
  }
  return (
    <div className="flex min-h-dvh flex-col bg-white">
      <Franja className="h-2" />
      <header className="flex items-center justify-between gap-4 px-6 py-3">
        <Link href={`/tutorias/${id}`} aria-label="Volver a la tutoría">
          <Marca />
        </Link>
        <Boton variante="suave" tamano="chico" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>
          <Maximize aria-hidden className="size-4" /> Pantalla completa
        </Boton>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-[4vmin] px-6 pb-8 text-center">
        <div>
          <h1 className="text-[clamp(1.5rem,4vmin,3rem)]">{t.titulo}</h1>
          <p className="text-[clamp(1rem,2.4vmin,1.6rem)] text-gris">{t.lugar}</p>
        </div>
        {c.disponible ? (
          <div className="flex flex-wrap items-center justify-center gap-x-[7vmin] gap-y-6">
            {qr && <img src={qr} alt="Código QR para registrar la asistencia" className="w-[min(46vmin,80vw)]" />}
            <div>
              <p className="text-[clamp(1.1rem,3vmin,2rem)]">Escanea el código o escribe</p>
              <p className="my-[1vmin] font-titulo text-[clamp(3.5rem,15vmin,11rem)] leading-none font-semibold tracking-[0.08em] text-verde tabular-nums" aria-live="off">
                {c.codigo.slice(0, 3)} {c.codigo.slice(3)}
              </p>
              <p className="text-[clamp(1.1rem,3vmin,2rem)]">
                en <strong>{location.host}/asistencia</strong>
              </p>
              <div aria-hidden className="mx-auto mt-[3vmin] h-2 max-w-sm overflow-hidden rounded-full bg-linea">
                <div className="h-full bg-amarillo transition-[width] duration-1000 ease-linear" style={{ width: `${Math.min(100, (segundos / 60) * 100)}%` }} />
              </div>
            </div>
          </div>
        ) : (
          <div>
            <p className="mb-4 max-w-prose text-xl">El código se puede mostrar desde quince minutos antes de empezar hasta quince minutos después de terminar.</p>
            <EnlaceBoton href={`/tutorias/${id}`}>Volver a la tutoría</EnlaceBoton>
          </div>
        )}
        <p role="status" className="text-[clamp(1.1rem,3vmin,2rem)]">
          <strong className="font-titulo text-[1.5em] text-verde">{c.registrados}</strong> de {c.inscritos} registrados
        </p>
      </main>
    </div>
  );
}
