import clsx from 'clsx';
import type { ReactNode } from 'react';

export interface Columna<T> {
  titulo: ReactNode;
  celda: (fila: T) => ReactNode;
  /** Alinea a la derecha con cifras del mismo ancho, para compararlas de un vistazo. */
  numero?: boolean;
  className?: string;
}

/** Tabla de datos. Si no cabe, se desplaza hacia los lados dentro de su propio marco. */
export function Tabla<T>({ nombre, columnas, filas, clave }: { nombre: string; columnas: Columna<T>[]; filas: T[]; clave: (fila: T) => string | number }) {
  return (
    <div role="region" aria-label={nombre} tabIndex={0} className="relative overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-gris/40">
            {columnas.map((c, i) => (
              <th key={i} scope="col" className={clsx('px-2 py-2 align-bottom font-medium text-gris first:pl-0 last:pr-0 sm:px-3', c.numero && 'text-right', c.className)}>
                {c.titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={clave(f)} className="border-b border-linea last:border-0">
              {columnas.map((c, i) => (
                <td key={i} className={clsx('px-2 py-2.5 first:pl-0 last:pr-0 sm:px-3', c.numero && 'text-right tabular-nums', c.className)}>
                  {c.celda(f)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Los mismos datos de un gráfico, en tabla. */
export const EnTabla = ({ children }: { children: ReactNode }) => (
  <details className="mt-3">
    <summary className="w-fit text-gris hover:text-tinta">Ver los datos en una tabla</summary>
    <div className="mt-2">{children}</div>
  </details>
);
