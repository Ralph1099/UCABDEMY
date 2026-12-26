'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Boton, Campo, enlace, NotaDeError, Selector } from '@/componentes/ui';
import { pedir } from '@/lib/api';
import { useCatalogo } from '@/lib/catalogo';
import { useEnvio, valoresDe } from '@/lib/envio';

export default function Registro() {
  const router = useRouter();
  const { carreras, semestres } = useCatalogo();
  const { enviando, error, enviar, campo } = useEnvio();
  const ultimo = semestres(carreras[0]?.id ?? null).at(-1)?.[0] ?? 8;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        const v = valoresDe(e);
        enviar(async () => {
          await pedir('POST', '/cuentas', {
            nombre: v.nombre,
            apellido: v.apellido,
            correo: v.correo,
            clave: v.clave,
            semestre: Number(v.semestre),
          });
          router.push(`/verificar?correo=${encodeURIComponent(v.correo!)}`);
        });
      }}
    >
      <h1 className="text-2xl">Crear una cuenta</h1>
      <NotaDeError error={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo etiqueta="Nombre" name="nombre" autoComplete="given-name" required error={campo('nombre')} />
        <Campo etiqueta="Apellido" name="apellido" autoComplete="family-name" required error={campo('apellido')} />
      </div>
      <Campo etiqueta="Correo institucional" name="correo" type="email" autoComplete="username" required ayuda="El que te dio la universidad. Ahí llega el código para activar la cuenta." error={campo('correo')} />
      <Campo etiqueta="Contraseña" name="clave" type="password" autoComplete="new-password" minLength={8} required ayuda="Al menos 8 caracteres. No uses la misma de tu correo." error={campo('clave')} />
      <Selector etiqueta="Semestre que cursas" name="semestre" defaultValue="" required ayuda="De Ingeniería Informática. Sirve para mostrarte los videos de tus materias." error={campo('semestre')}>
        <option value="" disabled>
          Elige tu semestre
        </option>
        {Array.from({ length: ultimo }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </Selector>
      <Boton type="submit" cargando={enviando} className="w-full">
        Crear cuenta
      </Boton>
      <p>
        ¿Ya tienes cuenta?{' '}
        <Link href="/ingresar" className={enlace}>
          Inicia sesión
        </Link>
      </p>
    </form>
  );
}
