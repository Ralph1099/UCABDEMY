import clsx from 'clsx';
import type { ReactNode } from 'react';
import { numero } from '@/lib/textos';

/** Fila de cifras principales, separadas por una línea fina. */
export const Cifras = ({ className, children }: { className: string; children: ReactNode }) => <dl className={clsx('grid gap-px overflow-hidden rounded-lg border border-linea bg-linea', className)}>{children}</dl>;

export const Cifra = ({ nombre, valor, detalle }: { nombre: ReactNode; valor: ReactNode; detalle?: ReactNode }) => (
  <div className="bg-white px-4 py-4 sm:px-5">
    <dt className="text-gris">{nombre}</dt>
    <dd>
      <span className="font-titulo text-2xl font-semibold whitespace-nowrap sm:text-3xl">{valor}</span>
      {detalle && <span className="block text-gris sm:ml-2 sm:inline">{detalle}</span>}
    </dd>
  </div>
);

/** Barra de una fila. El número va al lado, fuera de la barra, así que la barra no necesita leerse aparte. */
export const BarraDeFila = ({ valor, maximo, className }: { valor: number; maximo: number; className?: string }) => (
  <span aria-hidden className={clsx('block h-3 w-full', className)}>
    <span className="block h-full min-w-0.5 rounded-r bg-serie" style={{ width: `${maximo > 0 ? Math.min(100, (100 * valor) / maximo) : 0}%` }} />
  </span>
);

/** Proporción de 0 a 100, con la meta marcada si la hay. */
export const Medidor = ({ valor, meta, className }: { valor: number; meta?: number; className?: string }) => (
  <span aria-hidden className={clsx('relative block h-2 shrink-0 rounded-full bg-[#d3e8dd]', className)}>
    <span className="block h-full rounded-full bg-serie" style={{ width: `${Math.min(100, Math.max(0, valor))}%` }} />
    {meta !== undefined && <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-tinta" style={{ left: `${meta}%` }} />}
  </span>
);

/** Detalle que aparece al pasar el puntero. Repite lo que ya está en la tabla de datos, así que se oculta a los lectores de pantalla. */
const Globo = ({ lado, children }: { lado: 'izquierda' | 'centro' | 'derecha'; children: ReactNode }) => (
  <span
    aria-hidden
    className={clsx(
      'pointer-events-none absolute bottom-full z-20 mb-1.5 hidden w-max max-w-56 rounded-md bg-tinta px-2.5 py-1.5 text-left text-sm leading-snug font-normal text-white shadow-lg group-hover:block',
      { izquierda: 'left-0', centro: 'left-1/2 -translate-x-1/2', derecha: 'right-0' }[lado],
    )}
  >
    {children}
  </span>
);

/** Una sola medida a lo largo de las semanas. La última es la que está en curso. */
export function Columnas({ titulo, puntos }: { titulo: string; puntos: { nombre: string; valor: number }[] }) {
  const tope = Math.max(1, ...puntos.map((p) => p.valor));
  const mayor = puntos.findIndex((p) => p.valor === tope);
  return (
    <figure className="rounded-lg border border-linea bg-white px-5 pt-4 pb-3">
      <figcaption>
        <span className="block text-gris">{titulo}</span>
        <span className="font-titulo text-2xl font-semibold">{numero(puntos.at(-1)?.valor ?? 0)}</span> <span className="text-gris">esta semana</span>
      </figcaption>
      <div aria-hidden>
        <div className="mt-6 flex h-24 items-end gap-0.5 border-b border-gris/40">
          {puntos.map((p, i) => (
            <span key={p.nombre} className="group relative flex h-full flex-1 items-end justify-center">
              <span className="relative w-full max-w-6 rounded-t bg-serie group-hover:bg-verde" style={{ height: `${(100 * p.valor) / tope}%` }}>
                {i === mayor && <span className="absolute bottom-full left-1/2 -translate-x-1/2 text-sm text-gris group-hover:hidden">{numero(p.valor)}</span>}
              </span>
              <Globo lado={i < 4 ? 'izquierda' : i > puntos.length - 5 ? 'derecha' : 'centro'}>
                <strong className="block text-base">{numero(p.valor)}</strong>
                Semana del {p.nombre}
              </Globo>
            </span>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-sm text-gris">
          <span>{puntos[0]?.nombre}</span>
          <span>{puntos.at(-1)?.nombre}</span>
        </div>
      </div>
    </figure>
  );
}

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
export const nombreDeDia = (dia: number) => DIAS[dia - 1]!;
export const nombreDeHora = (hora: number) => `${hora % 12 || 12}:00\u00a0${hora < 12 ? 'a.' : 'p.'}\u00a0m.`;

const RAMPA = ['bg-rampa-1 text-tinta', 'bg-rampa-2 text-tinta', 'bg-rampa-3 text-white', 'bg-rampa-4 text-white'];

/** Semana tipo: los días en columnas y las horas en filas. Más oscuro es más gente. */
export function MapaHorario({ bloques, unidad, detalle }: { bloques: { dia: number; hora: number; valor: number }[]; unidad: string; detalle: (dia: number, hora: number) => ReactNode }) {
  const tope = Math.max(1, ...bloques.map((b) => b.valor));
  const paso = Math.max(1, Math.ceil(tope / RAMPA.length));
  const nivel = (v: number) => Math.min(RAMPA.length - 1, Math.floor((v - 1) / paso));
  const dias = [1, 2, 3, 4, 5, 6, ...(bloques.some((b) => b.dia === 7) ? [7] : [])];
  const horas = bloques.map((b) => b.hora);
  const filas = Array.from({ length: Math.max(...horas) - Math.min(...horas) + 1 }, (_, i) => Math.min(...horas) + i);
  return (
    <>
      <table className="w-full table-fixed border-separate border-spacing-0.5 tabular-nums">
        <thead>
          <tr>
            <th className="w-18 sm:w-24">
              <span className="sr-only">Hora</span>
            </th>
            {dias.map((d) => (
              <th key={d} scope="col" className="pb-1 font-normal text-gris">
                <abbr title={nombreDeDia(d)} className="no-underline">
                  {nombreDeDia(d).slice(0, 3)}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((h) => (
            <tr key={h}>
              <th scope="row" className="pr-2 text-right text-sm font-normal whitespace-nowrap text-gris">
                {nombreDeHora(h)}
              </th>
              {dias.map((d) => {
                const b = bloques.find((x) => x.dia === d && x.hora === h);
                return (
                  <td key={d} className={clsx('group relative h-9 rounded-sm p-0 text-center font-medium', b ? (b.valor > 0 ? RAMPA[nivel(b.valor)] : 'bg-linea/60 text-gris') : 'bg-fondo')}>
                    {b && (
                      <>
                        {numero(b.valor)}
                        <Globo lado={d <= 2 ? 'izquierda' : d >= dias.length - 1 ? 'derecha' : 'centro'}>{detalle(d, h)}</Globo>
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gris">
        <span>{unidad}:</span>
        {RAMPA.map((clase, i) => {
          const desde = i * paso + 1;
          const hasta = i === RAMPA.length - 1 ? tope : Math.min(tope, (i + 1) * paso);
          return (
            desde <= tope && (
              <span key={clase} className="inline-flex items-center gap-1.5">
                <span aria-hidden className={clsx('size-3.5 rounded-sm', clase)} />
                {desde >= hasta ? desde : `${desde} a ${hasta}`}
              </span>
            )
          );
        })}
      </div>
    </>
  );
}
