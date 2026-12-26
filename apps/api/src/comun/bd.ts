import pg from 'pg';
import { config } from '../config.js';

// PostgreSQL entrega bigint y numeric como texto; aquí caben de sobra en un number.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);

/** Consulta con sus parámetros separados del texto. Se crea con la etiqueta sql`...`. */
export class Sql {
  constructor(
    readonly trozos: readonly string[],
    readonly valores: readonly unknown[],
  ) {}

  get texto(): string {
    return this.trozos.reduce((acumulado, trozo, i) => (i === 0 ? trozo : `${acumulado}$${i}${trozo}`), '');
  }
}

/**
 * Arma una consulta parametrizada: sql`SELECT * FROM videos WHERE id = ${id}`.
 * Los valores nunca se concatenan al texto, así que no hay inyección de SQL.
 * Un sql`...` dentro de otro se inserta como parte de la consulta.
 */
export function sql(plantilla: TemplateStringsArray, ...valores: unknown[]): Sql {
  const trozos = [plantilla[0]!];
  const parametros: unknown[] = [];
  valores.forEach((valor, i) => {
    if (valor instanceof Sql) {
      trozos[trozos.length - 1] += valor.trozos[0]!;
      trozos.push(...valor.trozos.slice(1));
      parametros.push(...valor.valores);
      trozos[trozos.length - 1] += plantilla[i + 1]!;
    } else {
      parametros.push(valor === undefined ? null : valor);
      trozos.push(plantilla[i + 1]!);
    }
  });
  return new Sql(trozos, parametros);
}

/** Une condiciones con AND. Sin condiciones devuelve TRUE. */
export function todas(condiciones: Sql[]): Sql {
  if (condiciones.length === 0) return sql`TRUE`;
  return condiciones.slice(1).reduce((acumulado, c) => sql`${acumulado} AND ${c}`, condiciones[0]!);
}

/** pg convierte los arreglos de JavaScript en arreglos de SQL; para una columna jsonb hay que enviarlos como texto. */
export const json = (valor: unknown): string => JSON.stringify(valor);

export interface Bd {
  filas<T extends object>(consulta: Sql): Promise<T[]>;
  fila<T extends object>(consulta: Sql): Promise<T | undefined>;
  /** Ejecuta y devuelve cuántas filas cambiaron. */
  ejecutar(consulta: Sql): Promise<number>;
}

function envolver(cliente: pg.Pool | pg.PoolClient): Bd {
  const consultar = (c: Sql) => cliente.query(c.texto, c.valores as unknown[]);
  return {
    filas: async <T extends object>(c: Sql) => (await consultar(c)).rows as T[],
    fila: async <T extends object>(c: Sql) => (await consultar(c)).rows[0] as T | undefined,
    ejecutar: async (c) => (await consultar(c)).rowCount ?? 0,
  };
}

export const piscina = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: 12,
  // Con filtros (por materia, por ejemplo) el índice vectorial sigue buscando hasta completar los resultados pedidos.
  options: '-c hnsw.iterative_scan=strict_order',
});
piscina.on('error', (error) => console.error('Conexión inactiva con PostgreSQL perdida:', error.message));

export const bd = {
  ...envolver(piscina),

  async transaccion<T>(trabajo: (tx: Bd) => Promise<T>): Promise<T> {
    const cliente = await piscina.connect();
    try {
      await cliente.query('BEGIN');
      const resultado = await trabajo(envolver(cliente));
      await cliente.query('COMMIT');
      return resultado;
    } catch (error) {
      await cliente.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      cliente.release();
    }
  },

  cerrar: () => piscina.end(),
};

/** Código de error de PostgreSQL y restricción violada, si el error viene de la base de datos. */
export function errorDeBd(error: unknown): { codigo: string; restriccion?: string } | null {
  if (error instanceof pg.DatabaseError && error.code) return { codigo: error.code, restriccion: error.constraint };
  return null;
}
