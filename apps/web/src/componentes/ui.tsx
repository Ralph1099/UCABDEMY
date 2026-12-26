import clsx from 'clsx';
import { CircleCheck, CircleX, Info, LoaderCircle, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { type ComponentProps, type ReactNode, useId } from 'react';
import type { ErrorApi } from '@/lib/api';

type Variante = 'principal' | 'secundario' | 'suave' | 'peligro';
type Tamano = 'normal' | 'chico';

export const clasesBoton = (variante: Variante = 'principal', tamano: Tamano = 'normal') =>
  clsx(
    'inline-flex items-center justify-center gap-2 rounded-md text-center font-medium leading-tight transition-colors disabled:cursor-not-allowed disabled:opacity-55',
    tamano === 'chico' ? 'min-h-9 px-3 text-base' : 'min-h-11 px-5',
    {
      principal: 'bg-verde text-white hover:bg-verde-osc',
      secundario: 'border border-verde/50 bg-white text-verde hover:border-verde hover:bg-verde-claro',
      suave: 'text-verde hover:bg-verde-claro',
      peligro: 'bg-rojo text-white hover:bg-rojo/85',
    }[variante],
  );

export function Boton({ variante, tamano, cargando, className, children, disabled, ...p }: ComponentProps<'button'> & { variante?: Variante; tamano?: Tamano; cargando?: boolean }) {
  return (
    <button type="button" {...p} disabled={disabled || cargando} aria-busy={cargando || undefined} className={clsx(clasesBoton(variante, tamano), className)}>
      {cargando && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export const EnlaceBoton = ({ variante, tamano, className, ...p }: ComponentProps<typeof Link> & { variante?: Variante; tamano?: Tamano }) => (
  <Link {...p} className={clsx(clasesBoton(variante, tamano), className)} />
);

export const enlace = 'font-medium text-verde underline decoration-verde/35 underline-offset-3 hover:decoration-verde';

const caja = 'w-full rounded-md border border-gris/50 bg-white px-3 text-tinta placeholder:text-gris/75 aria-invalid:border-rojo disabled:bg-fondo disabled:text-gris';

interface ConEtiqueta {
  etiqueta: ReactNode;
  ayuda?: ReactNode;
  error?: string | undefined;
  /** Oculta la etiqueta a la vista, pero la conserva para lectores de pantalla. */
  oculta?: boolean;
}

function Marco({ id, etiqueta, ayuda, error, oculta, className, children }: ConEtiqueta & { id: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className={oculta ? 'sr-only' : 'mb-1 block font-medium'}>
        {etiqueta}
      </label>
      {children}
      {error ? (
        <p id={`${id}-nota`} className="mt-1 text-rojo">{error}</p>
      ) : (
        ayuda && <p id={`${id}-nota`} className="mt-1 text-base text-gris">{ayuda}</p>
      )}
    </div>
  );
}
const notas = (id: string, p: ConEtiqueta) => ({ id, 'aria-invalid': p.error ? true : undefined, 'aria-describedby': p.error || p.ayuda ? `${id}-nota` : undefined }) as const;

export function Campo({ etiqueta, ayuda, error, oculta, className, ...p }: ComponentProps<'input'> & ConEtiqueta) {
  const id = useId();
  return (
    <Marco {...{ id, etiqueta, ayuda, error, oculta, className }}>
      <input {...notas(id, { etiqueta, ayuda, error })} {...p} className={clsx(caja, 'h-11')} />
    </Marco>
  );
}

export function AreaTexto({ etiqueta, ayuda, error, oculta, className, ...p }: ComponentProps<'textarea'> & ConEtiqueta) {
  const id = useId();
  return (
    <Marco {...{ id, etiqueta, ayuda, error, oculta, className }}>
      <textarea rows={4} {...notas(id, { etiqueta, ayuda, error })} {...p} className={clsx(caja, 'block py-2')} />
    </Marco>
  );
}

export function Selector({ etiqueta, ayuda, error, oculta, className, children, ...p }: ComponentProps<'select'> & ConEtiqueta) {
  const id = useId();
  return (
    <Marco {...{ id, etiqueta, ayuda, error, oculta, className }}>
      <select {...notas(id, { etiqueta, ayuda, error })} {...p} className={clsx(caja, 'h-11 pr-8')}>
        {children}
      </select>
    </Marco>
  );
}

export function Casilla({ children, className, ...p }: ComponentProps<'input'>) {
  return (
    <label className={clsx('flex items-start gap-2.5', className)}>
      <input type="checkbox" {...p} className="mt-1 size-4.5 shrink-0 accent-verde" />
      <span>{children}</span>
    </label>
  );
}

/** Grupo de opciones en el que se elige una, con aspecto de botones. */
export function Opciones<T extends string>({ etiqueta, valor, opciones, alCambiar, oculta, className }: { etiqueta: string; valor: T; opciones: readonly (readonly [T, ReactNode])[]; alCambiar: (v: T) => void; oculta?: boolean; className?: string }) {
  const nombre = useId();
  return (
    <fieldset className={className}>
      <legend className={oculta ? 'sr-only' : 'mb-1 font-medium'}>{etiqueta}</legend>
      <div className="inline-flex flex-wrap gap-1 rounded-md border border-linea bg-white p-1">
        {opciones.map(([v, texto]) => (
          <label key={v} className="flex min-h-9 items-center gap-1.5 rounded px-3 has-checked:bg-verde has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-azul not-has-checked:hover:bg-verde-claro">
            <input type="radio" name={nombre} value={v} checked={v === valor} onChange={() => alCambiar(v)} className="sr-only" />
            {texto}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const TONOS = {
  neutro: 'bg-fondo text-gris ring-linea',
  verde: 'bg-verde-claro text-verde-osc ring-verde/20',
  azul: 'bg-azul-claro text-azul-osc ring-azul/30',
  amarillo: 'bg-amarillo-claro text-amarillo-osc ring-amarillo/50',
  rojo: 'bg-rojo-claro text-rojo ring-rojo/25',
};
export const Etiqueta = ({ tono = 'neutro', children }: { tono?: keyof typeof TONOS; children: ReactNode }) => (
  <span className={clsx('inline-flex items-center gap-1 rounded px-2 py-0.5 text-sm font-medium whitespace-nowrap ring-1 ring-inset', TONOS[tono])}>{children}</span>
);

const NOTAS = {
  info: [Info, 'border-azul bg-azul-claro'],
  bien: [CircleCheck, 'border-verde bg-verde-claro'],
  cuidado: [TriangleAlert, 'border-amarillo bg-amarillo-claro'],
  error: [CircleX, 'border-rojo bg-rojo-claro'],
} as const;
export function Nota({ tipo = 'info', titulo, children, className }: { tipo?: keyof typeof NOTAS; titulo?: string; children?: ReactNode; className?: string }) {
  const [Icono, clases] = NOTAS[tipo];
  return (
    <div role={tipo === 'error' ? 'alert' : undefined} className={clsx('flex gap-3 border-l-4 px-4 py-3', clases, className)}>
      <Icono aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0">
        {titulo && <p className="font-semibold">{titulo}</p>}
        {children}
      </div>
    </div>
  );
}

/** Error de un envío. Si solo hay campos por corregir, cada campo ya muestra el suyo. */
export const NotaDeError = ({ error, className }: { error: ErrorApi | null | undefined; className?: string }) =>
  error ? (
    <Nota tipo="error" className={className}>
      {error.campos.general ?? error.message}
    </Nota>
  ) : null;

export const Panel = ({ titulo, accion, children, className }: { titulo?: ReactNode; accion?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={clsx('rounded-lg border border-linea bg-white p-5', className)}>
    {(titulo || accion) && (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {titulo && <h2 className="text-xl">{titulo}</h2>}
        {accion}
      </div>
    )}
    {children}
  </section>
);

export const Vacio = ({ titulo, children, accion }: { titulo: string; children?: ReactNode; accion?: ReactNode }) => (
  <div className="rounded-lg border border-dashed border-gris/40 px-5 py-9 text-center">
    <p className="font-titulo text-lg font-semibold">{titulo}</p>
    {children && <div className="mx-auto mt-1 max-w-prose text-gris">{children}</div>}
    {accion && <div className="mt-4 flex flex-wrap justify-center gap-2">{accion}</div>}
  </div>
);

export const Esqueleto = ({ className }: { className?: string }) => <div aria-hidden className={clsx('animate-pulse rounded-md bg-linea/70', className)} />;

/** Mientras llegan los datos, un esqueleto; si fallan, el motivo y un botón para reintentar. */
export function Espera({ error, alReintentar, filas = 3, alto = 'h-24' }: { error?: ErrorApi | undefined; alReintentar?: () => void; filas?: number; alto?: string }) {
  if (error) {
    return (
      <Nota tipo="error" titulo={error.message}>
        {alReintentar && error.estado !== 404 && error.estado !== 403 && (
          <button type="button" onClick={alReintentar} className={enlace}>
            Intentar de nuevo
          </button>
        )}
      </Nota>
    );
  }
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">Cargando…</span>
      {Array.from({ length: filas }, (_, i) => (
        <Esqueleto key={i} className={alto} />
      ))}
    </div>
  );
}

export function Avatar({ persona, tamano = 'size-10' }: { persona: { id: string; nombre: string; apellido: string; tiene_foto?: boolean }; tamano?: string }) {
  if (persona.tiene_foto) return <img src={`/api/usuarios/${persona.id}/foto`} alt="" className={clsx('shrink-0 rounded-full bg-linea object-cover', tamano)} />;
  return (
    <span aria-hidden className={clsx('inline-flex shrink-0 items-center justify-center rounded-full bg-verde-claro font-titulo font-semibold text-verde', tamano)}>
      {persona.nombre.charAt(0)}
      {persona.apellido.charAt(0)}
    </span>
  );
}

export const Encabezado = ({ titulo, children, accion }: { titulo: ReactNode; children?: ReactNode; accion?: ReactNode }) => (
  <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
    <div className="min-w-0">
      <h1 className="text-3xl">{titulo}</h1>
      {children && <div className="mt-1.5 max-w-prose text-gris">{children}</div>}
    </div>
    {accion && <div className="flex flex-wrap gap-2">{accion}</div>}
  </header>
);

/** Correo que, si no cabe en un renglón, se parte después de la arroba. */
export const Correo = ({ children }: { children: string }) => {
  const corte = children.indexOf('@') + 1;
  return (
    <>
      {children.slice(0, corte)}
      <wbr />
      {children.slice(corte)}
    </>
  );
};

export const Barra = ({ valor, etiqueta }: { valor: number; etiqueta: string }) => (
  <div role="progressbar" aria-label={etiqueta} aria-valuenow={Math.round(valor)} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-linea">
    <div className="h-full bg-verde transition-[width]" style={{ width: `${Math.min(100, Math.max(0, valor))}%` }} />
  </div>
);
