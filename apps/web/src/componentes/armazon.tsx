'use client';
import clsx from 'clsx';
import { Bell, CalendarDays, ChartColumn, ClipboardCheck, House, Library, LogOut, Menu, MessageCircleQuestionMark, QrCode, Route, Settings, UserRound, GraduationCap } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ComponentType, type ReactNode, useEffect, useState } from 'react';
import { pedir, useDatos } from '@/lib/api';
import { ContextoUsuario, esAdmin, esTutor, useSesion, useUsuario } from '@/lib/sesion';
import { nombreCompleto, ROLES } from '@/lib/textos';
import { Dialogo } from './dialogo';
import { Franja, Marca } from './marca';
import { Avatar, Espera } from './ui';

interface Destino {
  href: string;
  texto: string;
  Icono: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}
const PRINCIPALES: Destino[] = [
  { href: '/inicio', texto: 'Inicio', Icono: House },
  { href: '/biblioteca', texto: 'Biblioteca', Icono: Library },
  { href: '/tutorias', texto: 'Tutorías', Icono: CalendarDays },
  { href: '/asistente', texto: 'Asistente', Icono: MessageCircleQuestionMark },
  { href: '/planificacion', texto: 'Planificación', Icono: Route },
];

function destinosDe(u: ReturnType<typeof useUsuario>): Destino[] {
  return [
    ...PRINCIPALES,
    { href: '/asistencia', texto: 'Registrar asistencia', Icono: QrCode },
    ...(esTutor(u) || esAdmin(u) ? [{ href: '/revision', texto: 'Revisión', Icono: ClipboardCheck }, { href: '/reportes', texto: 'Reportes', Icono: ChartColumn }] : []),
    ...(esAdmin(u) ? [{ href: '/admin', texto: 'Administración', Icono: Settings }] : []),
  ];
}

export async function cerrarSesion() {
  await pedir('DELETE', '/sesion');
  // Cargar la página de nuevo vacía la memoria: la siguiente persona que use el equipo no ve datos ajenos.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign('/ingresar');
}

/** Páginas que exigen sesión. Si no hay, lleva a iniciarla y después vuelve a la misma dirección. */
export function ConSesion({ children }: { children: ReactNode }) {
  const { data, error, mutate: reintentar } = useSesion();
  const router = useRouter();
  const falta = data && !data.usuario;
  useEffect(() => {
    if (falta) router.replace(`/ingresar?volver=${encodeURIComponent(location.pathname + location.search)}`);
  }, [falta, router]);
  if (!data?.usuario) {
    return (
      <div className="mx-auto max-w-5xl p-6 pt-20">
        <Espera error={data ? undefined : error} alReintentar={() => reintentar()} />
      </div>
    );
  }
  return <ContextoUsuario value={data.usuario}>{children}</ContextoUsuario>;
}

export function Armazon({ children }: { children: ReactNode }) {
  const usuario = useUsuario();
  const ruta = usePathname();
  const [menu, setMenu] = useState(false);
  const { data } = useDatos<{ sin_leer: number }>('/notificaciones', { refreshInterval: 60_000 });
  const destinos = destinosDe(usuario);
  const activo = (d: Destino) => ruta === d.href || ruta.startsWith(`${d.href}/`) || (d.href === '/biblioteca' && /^\/(videos|cursos|subir)/.test(ruta));
  const sinLeer = data?.sin_leer ?? 0;

  const campana = (
    <Link href="/notificaciones" className="relative rounded-md p-2.5 hover:bg-verde-claro">
      <span className="sr-only">{sinLeer ? `Notificaciones, ${sinLeer} sin leer` : 'Notificaciones'}</span>
      <Bell aria-hidden className="size-5.5" />
      {sinLeer > 0 && <span aria-hidden className="absolute top-1 right-1 min-w-4.5 rounded-full bg-amarillo px-1 text-center text-xs leading-4.5 font-bold text-tinta">{sinLeer > 9 ? '9+' : sinLeer}</span>}
    </Link>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15.5rem_1fr]">
      <a href="#contenido" className="sr-only z-50 bg-white p-3 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Ir al contenido
      </a>

      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-linea bg-white lg:flex">
        <Franja />
        <Link href="/inicio" className="px-5 py-5">
          <Marca />
        </Link>
        <nav aria-label="Principal" className="flex-1 space-y-0.5 overflow-y-auto px-3">
          {destinos.map((d) => (
            <Link key={d.href} href={d.href} aria-current={activo(d) ? 'page' : undefined} className="flex items-center gap-3 rounded-md px-3 py-2.5 font-medium hover:bg-verde-claro aria-[current=page]:bg-verde aria-[current=page]:text-white">
              <d.Icono aria-hidden className="size-5 shrink-0" />
              {d.texto}
            </Link>
          ))}
        </nav>
        <div className="border-t border-linea p-3">
          <Link href={`/usuarios/${usuario.id}`} className="flex items-center gap-3 rounded-md p-2 hover:bg-verde-claro">
            <Avatar persona={usuario} />
            <span className="min-w-0 leading-tight">
              <span className="block truncate font-medium">{nombreCompleto(usuario)}</span>
              <span className="text-sm text-gris">{ROLES[usuario.rol]}</span>
            </span>
          </Link>
          <div className="mt-1 flex items-center">
            {campana}
            <Link href="/ajustes" aria-label="Ajustes de la cuenta" className="rounded-md p-2.5 hover:bg-verde-claro">
              <UserRound aria-hidden className="size-5.5" />
            </Link>
            <button type="button" onClick={cerrarSesion} className="ml-auto flex items-center gap-1.5 rounded-md p-2.5 text-gris hover:bg-verde-claro hover:text-tinta">
              <LogOut aria-hidden className="size-4.5" />
              Salir
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 border-b border-linea bg-white lg:hidden">
          <Franja />
          <div className="flex items-center justify-between px-4 py-1.5">
            <Link href="/inicio">
              <Marca />
            </Link>
            <div className="flex items-center gap-1">
              {campana}
              <Link href={`/usuarios/${usuario.id}`}>
                <span className="sr-only">Mi perfil</span>
                <Avatar persona={usuario} tamano="size-9" />
              </Link>
            </div>
          </div>
        </header>

        <main id="contenido" className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-28 sm:px-6 lg:px-10 lg:pt-9 lg:pb-14">
          {children}
        </main>

        <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-linea bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
          {PRINCIPALES.slice(0, 4).map((d) => (
            <Link key={d.href} href={d.href} aria-current={activo(d) ? 'page' : undefined} className="flex flex-col items-center gap-0.5 border-t-3 border-transparent pt-1.5 pb-1.5 text-sm text-gris aria-[current=page]:border-verde aria-[current=page]:font-semibold aria-[current=page]:text-verde">
              <d.Icono aria-hidden className="size-5.5" />
              {d.texto}
            </Link>
          ))}
          <button type="button" onClick={() => setMenu(true)} className="flex flex-col items-center gap-0.5 border-t-3 border-transparent pt-1.5 text-sm text-gris">
            <Menu aria-hidden className="size-5.5" />
            Más
          </button>
        </nav>
      </div>

      {menu && (
        <Dialogo titulo="Menú" alCerrar={() => setMenu(false)}>
          <nav aria-label="Más secciones" className="-mx-2" onClick={(e) => (e.target as HTMLElement).closest('a') && setMenu(false)}>
            {[
              ...destinos.slice(4),
              { href: '/ajustes', texto: 'Ajustes de la cuenta', Icono: UserRound },
              ...(esAdmin(usuario) ? [] : [{ href: '/ser-tutor', texto: esTutor(usuario) ? 'Mis materias como tutor' : 'Quiero ser tutor', Icono: GraduationCap }]),
            ].map((d) => (
              <Link key={d.href} href={d.href} className={clsx('flex items-center gap-3 rounded-md px-3 py-3 font-medium hover:bg-verde-claro', activo(d) && 'text-verde')}>
                <d.Icono aria-hidden className="size-5" />
                {d.texto}
              </Link>
            ))}
            <button type="button" onClick={cerrarSesion} className="flex w-full items-center gap-3 rounded-md px-3 py-3 font-medium text-gris hover:bg-verde-claro">
              <LogOut aria-hidden className="size-5" />
              Cerrar sesión
            </button>
          </nav>
        </Dialogo>
      )}
    </div>
  );
}
