import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import type { ParteSubida } from './almacen.js';
import { esPdf, esVideo } from './archivos.js';
import { bd, json, sql } from './bd.js';
import { conflicto, exigir, invalido } from './errores.js';
import { servicios } from './servicios.js';

export type Proposito = 'video' | 'material' | 'grabacion';

/** S3 exige partes de 5 MB como mínimo, salvo la última. Con ese tamaño se pierde poco si la conexión se corta. */
export const TAMANO_PARTE = 5 * 1024 * 1024;

const MB = 1024 * 1024;
const REGLAS: Record<Proposito, { maximo: number; valido: (inicio: Buffer) => boolean; error: string }> = {
  video: { maximo: config.MAX_MB_VIDEO * MB, valido: esVideo, error: 'El archivo no parece un video. Usa MP4, MOV, WebM, MKV o AVI.' },
  material: { maximo: config.MAX_MB_MATERIAL * MB, valido: esPdf, error: 'El archivo no es un PDF.' },
  grabacion: { maximo: 4096 * MB, valido: esVideo, error: 'La grabación no se pudo leer.' },
};

interface Subida {
  id: string;
  usuario_id: string;
  proposito: Proposito;
  clave: string;
  id_multiparte: string;
  nombre_archivo: string;
  tipo_mime: string;
  tamano: number | null;
  partes: ParteSubida[];
  completada_en: Date | null;
}

export async function iniciarSubida(datos: {
  usuarioId: string;
  proposito: Proposito;
  nombre: string;
  tipo: string;
  tamano: number | null;
}): Promise<string> {
  const regla = REGLAS[datos.proposito];
  if (datos.tamano !== null && datos.tamano > regla.maximo) {
    throw invalido(`El archivo no puede pesar más de ${Math.round(regla.maximo / MB)} MB.`, 'muy_grande');
  }
  // No se confía en el tipo que declara el navegador: un HTML guardado como tal se abriría como página de la plataforma.
  const tipo = datos.proposito === 'material' ? 'application/pdf' : (/^video\/[\w.+-]+/.exec(datos.tipo)?.[0] ?? 'application/octet-stream');
  const clave = `subidas/${randomUUID()}`;
  const multiparte = await servicios.almacen.iniciarPartes(clave, tipo);
  const subida = await bd.fila<{ id: string }>(sql`
    INSERT INTO subidas (usuario_id, proposito, clave, id_multiparte, nombre_archivo, tipo_mime, tamano)
    VALUES (${datos.usuarioId}, ${datos.proposito}, ${clave}, ${multiparte}, ${datos.nombre}, ${tipo}, ${datos.tamano})
    RETURNING id`);
  return subida!.id;
}

export async function buscarSubida(id: string, usuarioId: string): Promise<Subida> {
  return exigir(
    await bd.fila<Subida>(sql`SELECT * FROM subidas WHERE id = ${id} AND usuario_id = ${usuarioId}`),
    'Esa carga no existe o ya venció.',
  );
}

export async function recibirParte(id: string, usuarioId: string, numero: number, cuerpo: Buffer): Promise<void> {
  const subida = await buscarSubida(id, usuarioId);
  if (subida.completada_en) throw conflicto('Esa carga ya terminó.');
  const regla = REGLAS[subida.proposito];
  if (!Buffer.isBuffer(cuerpo) || cuerpo.length === 0) throw invalido('La parte llegó vacía.');
  if (numero === 1 && !regla.valido(cuerpo)) throw invalido(regla.error, 'tipo_no_admitido');
  const recibido = subida.partes.reduce((suma, p) => (p.numero === numero ? suma : suma + p.tamano), cuerpo.length);
  if (recibido > regla.maximo) throw invalido(`El archivo no puede pesar más de ${Math.round(regla.maximo / MB)} MB.`, 'muy_grande');

  const etiqueta = await servicios.almacen.subirParte(subida.clave, subida.id_multiparte, numero, cuerpo);
  const parte: ParteSubida = { numero, etiqueta, tamano: cuerpo.length };
  // Se escribe en una sola sentencia porque el navegador envía varias partes a la vez.
  await bd.ejecutar(sql`
    UPDATE subidas SET partes = ${json([parte])}::jsonb ||
      coalesce((SELECT jsonb_agg(p) FROM jsonb_array_elements(partes) p WHERE (p->>'numero')::int <> ${numero}), '[]')
    WHERE id = ${id}`);
}

/** Une las partes en un solo objeto. Se puede llamar otra vez sin problema si la respuesta anterior se perdió. */
export async function completarSubida(id: string, usuarioId: string, proposito: Proposito): Promise<Subida & { tamano: number }> {
  const subida = await buscarSubida(id, usuarioId);
  if (subida.proposito !== proposito) throw invalido('Esa carga es de otro tipo de archivo.');
  const partes = [...subida.partes].sort((a, b) => a.numero - b.numero);
  const tamano = partes.reduce((suma, p) => suma + p.tamano, 0);
  if (subida.completada_en) return { ...subida, tamano };

  const completas = partes.length > 0 && partes.every((p, i) => p.numero === i + 1);
  if (!completas || (subida.tamano !== null && subida.tamano !== tamano)) {
    throw conflicto('Faltan partes del archivo. Vuelve a intentar la carga.', 'carga_incompleta');
  }
  await servicios.almacen.unirPartes(subida.clave, subida.id_multiparte, partes);
  await bd.ejecutar(sql`UPDATE subidas SET completada_en = now(), tamano = ${tamano} WHERE id = ${id}`);
  return { ...subida, tamano };
}

export async function descartarSubida(subida: { id: string; clave: string; id_multiparte: string }): Promise<void> {
  await servicios.almacen.descartarPartes(subida.clave, subida.id_multiparte).catch(() => {});
  await bd.ejecutar(sql`DELETE FROM subidas WHERE id = ${subida.id} AND completada_en IS NULL`);
}
