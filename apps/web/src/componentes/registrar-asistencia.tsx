'use client';
import { CircleCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { pedir } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { Boton, EnlaceBoton, NotaDeError, Panel } from './ui';

interface Registro {
  tutoria_id: string;
  titulo: string;
  ya_registrada: boolean;
}

/** Confirma la asistencia con el código que se ve en el salón. Desde el QR, el código llega escrito y se envía solo. */
export function RegistrarAsistencia({ tutoriaId, codigoDelQr }: { tutoriaId?: string; codigoDelQr?: string | null }) {
  const [codigo, setCodigo] = useState(codigoDelQr ?? '');
  const [listo, setListo] = useState<Registro | null>(null);
  const { enviando, error, enviar } = useEnvio();
  const enviado = useRef(false);

  const registrar = (c: string) => enviar(async () => setListo(await pedir<Registro>('POST', '/asistencias', { codigo: c, ...(tutoriaId ? { tutoria_id: tutoriaId } : {}) })));

  useEffect(() => {
    if (enviado.current || !/^\d{6}$/.test(codigoDelQr ?? '')) return;
    enviado.current = true;
    registrar(codigoDelQr!);
  });

  if (listo) {
    return (
      <Panel className="text-center">
        <CircleCheck aria-hidden className="mx-auto size-16 text-verde" />
        <h2 role="status" className="mt-3 text-2xl">
          {listo.ya_registrada ? 'Tu asistencia ya estaba registrada' : 'Tu asistencia quedó registrada'}
        </h2>
        <p className="mt-1 mb-5">{listo.titulo}</p>
        <EnlaceBoton href={`/tutorias/${listo.tutoria_id}`} variante="secundario">
          Ver la tutoría
        </EnlaceBoton>
      </Panel>
    );
  }
  return (
    <Panel>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          registrar(codigo);
        }}
      >
        <label htmlFor="codigo" className="block font-medium">
          Código de seis números que muestra el tutor
        </label>
        <input
          id="codigo"
          value={codigo}
          onChange={(e) => {
            const c = e.target.value.replace(/\D/g, '').slice(0, 6);
            setCodigo(c);
            if (c.length === 6 && !enviando) registrar(c);
          }}
          inputMode="numeric"
          autoComplete="off"
          autoFocus={!codigoDelQr}
          placeholder="000000"
          className="h-18 w-full rounded-md border border-gris/50 bg-white text-center font-titulo text-4xl font-semibold tracking-[0.25em] tabular-nums placeholder:text-linea"
        />
        <NotaDeError error={error} />
        <Boton type="submit" className="w-full" cargando={enviando} disabled={codigo.length !== 6}>
          Registrar mi asistencia
        </Boton>
      </form>
    </Panel>
  );
}
