'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAvisar } from '@/componentes/proveedores';
import { Boton, Campo, enlace, NotaDeError } from '@/componentes/ui';
import { pedir } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';
import { cargarSesion } from '@/lib/sesion';

export function Verificar({ correoInicial }: { correoInicial: string }) {
  const router = useRouter();
  const avisar = useAvisar();
  const [correo, setCorreo] = useState(correoInicial);
  const { enviando, error, enviar, campo } = useEnvio();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        const v = valoresDe(e);
        enviar(async () => {
          await pedir('POST', '/cuentas/verificacion', { correo, codigo: v.codigo });
          await cargarSesion();
          router.replace('/inicio');
        });
      }}
    >
      <h1 className="text-2xl">Confirma tu correo</h1>
      <p className="text-gris">
        {correoInicial ? (
          <>
            Enviamos un código de seis dígitos a <strong className="text-tinta">{correoInicial}</strong>. Si no lo ves, revisa el correo no deseado.
          </>
        ) : (
          'Escribe tu correo y el código de seis dígitos que recibiste.'
        )}
      </p>
      <NotaDeError error={error} />
      {!correoInicial && <Campo etiqueta="Correo institucional" type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} required error={campo('correo')} />}
      <Campo etiqueta="Código" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus error={campo('codigo')} className="[&_input]:font-mono [&_input]:text-xl [&_input]:tracking-[0.35em]" />
      <Boton type="submit" cargando={enviando} className="w-full">
        Activar mi cuenta
      </Boton>
      <button
        type="button"
        className={enlace}
        onClick={() =>
          enviar(async () => {
            await pedir('POST', '/cuentas/codigo', { correo, tipo: 'verificar_correo' });
            avisar('Enviamos otro código');
          })
        }
      >
        Enviar otro código
      </button>
    </form>
  );
}
