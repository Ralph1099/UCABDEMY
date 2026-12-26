import clsx from 'clsx';
import { Circle, CircleCheck, CircleX, Clock, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

const ICONOS = {
  bien: [CircleCheck, 'text-verde', 'Listo: '],
  falta: [Circle, 'text-gris', 'Falta: '],
  espera: [Clock, 'text-amarillo-osc', 'En espera: '],
  mal: [CircleX, 'text-rojo', 'No se cumple: '],
} as const;
/** Un requisito para ser tutor, con su estado o con el icono que lo identifica. */
export function Requisito({ children, ...p }: { children: ReactNode } & ({ estado: keyof typeof ICONOS } | { Icono: LucideIcon })) {
  const [Icono, color, leido] = 'estado' in p ? ICONOS[p.estado] : [p.Icono, 'text-verde', ''];
  return (
    <li className="flex gap-3">
      <Icono aria-hidden className={clsx('mt-0.5 size-5 shrink-0', color)} />
      <span className="min-w-0">
        <span className="sr-only">{leido}</span>
        {children}
      </span>
    </li>
  );
}
