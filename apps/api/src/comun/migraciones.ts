import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { RAIZ } from '../config.js';
import { piscina } from './bd.js';

const CARPETA = path.join(RAIZ, 'apps/api/migraciones');

/** Aplica en orden los archivos .sql que falten. Cada uno va en su transacción y se ejecuta una sola vez. */
export async function migrar(): Promise<string[]> {
  const cliente = await piscina.connect();
  const aplicadas: string[] = [];
  try {
    // El bloqueo evita que dos procesos migren a la vez.
    await cliente.query(`SELECT pg_advisory_lock(hashtext('ucabdemy_migraciones'))`);
    await cliente.query(`CREATE TABLE IF NOT EXISTS migraciones (nombre text PRIMARY KEY, aplicada_en timestamptz NOT NULL DEFAULT now())`);
    const hechas = new Set((await cliente.query<{ nombre: string }>('SELECT nombre FROM migraciones')).rows.map((f) => f.nombre));
    const archivos = (await readdir(CARPETA)).filter((a) => a.endsWith('.sql')).sort();

    for (const archivo of archivos.filter((a) => !hechas.has(a))) {
      const texto = await readFile(path.join(CARPETA, archivo), 'utf8');
      try {
        await cliente.query('BEGIN');
        await cliente.query(texto);
        await cliente.query('INSERT INTO migraciones (nombre) VALUES ($1)', [archivo]);
        await cliente.query('COMMIT');
      } catch (error) {
        await cliente.query('ROLLBACK');
        throw new Error(`Falló la migración ${archivo}`, { cause: error });
      }
      aplicadas.push(archivo);
    }
  } finally {
    await cliente.query(`SELECT pg_advisory_unlock(hashtext('ucabdemy_migraciones'))`).catch(() => {});
    cliente.release();
  }
  return aplicadas;
}
