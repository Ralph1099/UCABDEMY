'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Boton, Campo, enlace, NotaDeError } from '@/componentes/ui';
import { pedir } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';
import { cargarSesion } from '@/lib/sesion';

export default function Recuperar() {
  const router = useRouter();
  const [correo, setCorreo] = useState<string | null>(null);
  const { enviando, error, enviar, campo } = useEnvio();

  if (!correo) {
    return (
      <form
        key="correo"
        className="space-y-4"
        onSubmit={(e) => {
          const v = valoresDe(e);
          enviar(async () => {
            await pedir('POST', '/cuentas/codigo', { correo: v.correo, tipo: 'restablecer_clave' });
            setCorreo(v.correo!);
          });
        }}
      >
        <h1 className="text-2xl">Recuperar la contraseña</h1>
        <p className="text-gris">Te enviamos un código para elegir una contraseña nueva.</p>
        <NotaDeError error={error} />
        <Campo etiqueta="Correo institucional" name="correo" type="email" autoComplete="username" required error={campo('correo')} />
        <Boton type="submit" cargando={enviando} className="w-full">
          Enviar código
        </Boton>
      </form>
    );
  }
  return (
    <form
      key="clave"
      className="space-y-4"
      onSubmit={(e) => {
        const v = valoresDe(e);
        enviar(async () => {
          await pedir('POST', '/cuentas/clave', { correo, codigo: v.codigo, clave: v.clave });
          await cargarSesion();
          router.replace('/inicio');
        });
      }}
    >
      <h1 className="text-2xl">Elige una contraseña nueva</h1>
      <p className="text-gris">
        Si hay una cuenta con <strong className="text-tinta">{correo}</strong>, el código ya va en camino.
      </p>
      <NotaDeError error={error} />
      <Campo etiqueta="Código" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required error={campo('codigo')} />
      <Campo etiqueta="Contraseña nueva" name="clave" type="password" autoComplete="new-password" minLength={8} required ayuda="Al menos 8 caracteres. Se cierran las sesiones abiertas en otros equipos." error={campo('clave')} />
      <Boton type="submit" cargando={enviando} className="w-full">
        Cambiar la contraseña
      </Boton>
      <button type="button" onClick={() => setCorreo(null)} className={enlace}>
        Usar otro correo
      </button>
    </form>
  );
}
