import clsx from 'clsx';

/** Los tres colores de la universidad. Es la firma visual de la plataforma. */
export const Franja = ({ className }: { className?: string }) => (
  <div aria-hidden className={clsx('flex h-1', className)}>
    <i className="flex-1 bg-amarillo" />
    <i className="flex-1 bg-azul" />
    <i className="flex-1 bg-verde" />
  </div>
);

export const Marca = ({ clara, className }: { clara?: boolean; className?: string }) => (
  <span className={clsx('inline-flex items-center gap-2 font-titulo text-xl font-semibold tracking-wide', clara ? 'text-white' : 'text-verde', className)}>
    <span aria-hidden className="flex h-5 flex-col justify-between">
      <i className="block h-1 w-4 bg-amarillo" />
      <i className="block h-1 w-4 bg-azul" />
      <i className={clsx('block h-1 w-4', clara ? 'bg-white' : 'bg-verde')} />
    </span>
    <span>
      UCAB<span className={clsx('font-normal', !clara && 'text-tinta')}>DEMY</span>
    </span>
  </span>
);
