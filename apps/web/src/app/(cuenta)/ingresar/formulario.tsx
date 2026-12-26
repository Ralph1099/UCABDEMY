'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Boton, Campo, enlace, NotaDeError } from '@/componentes/ui';
import { ErrorApi, pedir } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';
import { cargarSesion } from '@/lib/sesion';

/** Solo se vuelve a direcciones de esta misma aplicación. */
const destinoSeguro = (ruta?: string) => (ruta && /^\/(?![/\\])/.test(ruta) ? ruta : '/inicio');

export function Ingresar({ volver }: { volver?: string }) {
  const router = useRouter();
  const { enviando, error, enviar, campo } = useEnvio();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        const v = valoresDe(e);
        enviar(async () => {
          try {
            await pedir('POST', '/sesion', { correo: v.correo, clave: v.clave });
          } catch (fallo) {
            if (fallo instanceof ErrorApi && fallo.codigo === 'correo_sin_verificar') {
              await pedir('POST', '/cuentas/codigo', { correo: v.correo, tipo: 'verificar_correo' });
              return router.push(`/verificar?correo=${encodeURIComponent(v.correo!)}`);
            }
            throw fallo;
          }
          await cargarSesion();
          router.replace(destinoSeguro(volver));
        });
      }}
    >
      <h1 className="text-2xl">Iniciar sesión</h1>
      <NotaDeError error={error} />
      <Campo etiqueta="Correo institucional" name="correo" type="email" autoComplete="username" required error={campo('correo')} />
      <Campo etiqueta="Contraseña" name="clave" type="password" autoComplete="current-password" required error={campo('clave')} />
      <Boton type="submit" cargando={enviando} className="w-full">
        Entrar
      </Boton>
      <p className="flex flex-wrap justify-between gap-2">
        <Link href="/recuperar" className={enlace}>
          Olvidé mi contraseña
        </Link>
        <Link href="/registro" className={enlace}>
          Crear una cuenta
        </Link>
      </p>
    </form>
  );
}
