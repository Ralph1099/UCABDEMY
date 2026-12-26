import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { bd, sql } from '../src/comun/bd.js';
import { ColaPostgres } from '../src/comun/cola.js';
import { configurarServicios } from '../src/comun/servicios.js';
import { empezarRonda } from '../src/modulos/asistente/evaluacion.js';

/**
 * Evaluación del asistente desde la consola (también se puede hacer en la aplicación, en Revisión).
 *   npm run evaluar -- --importar preguntas.csv      agrega preguntas (codigo_materia;pregunta;respuesta_esperada)
 *   npm run evaluar -- --proveedor abierto           hace responder todo el conjunto con ese modelo (anthropic o abierto). El sistema debe estar encendido
 *   npm run evaluar                                  compara las rondas hechas
 */
const dato = (nombre: string) => {
  const i = process.argv.indexOf(`--${nombre}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

/** Lee CSV con punto y coma, con comillas dobles cuando un texto lleva saltos de línea o punto y coma. */
function leerCsv(texto: string): string[][] {
  const filas: string[][] = [[]];
  let celda = '';
  let entreComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!;
    if (entreComillas) {
      if (c === '"' && texto[i + 1] === '"') celda += texto[++i];
      else if (c === '"') entreComillas = false;
      else celda += c;
    } else if (c === '"') entreComillas = true;
    else if (c === ';' || c === '\n') {
      filas.at(-1)!.push(celda.trim());
      celda = '';
      if (c === '\n') filas.push([]);
    } else if (c !== '\r') celda += c;
  }
  filas.at(-1)!.push(celda.trim());
  return filas.filter((f) => f.some(Boolean));
}

/** Excel guarda los CSV en UTF-8 o en Windows-1252, según el formato que se elija. */
function leerTexto(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Entran todas las filas o ninguna. Las que ya estaban no se repiten: se puede volver a importar el mismo archivo con más preguntas. */
async function importar(archivo: string) {
  // npm cambia de carpeta antes de ejecutar esto; INIT_CWD es la carpeta donde se escribió el comando.
  const filas = leerCsv(leerTexto(await readFile(path.resolve(process.env.INIT_CWD ?? '.', archivo))));
  const hayTitulos = /^c[oó]digo/i.test(filas[0]?.[0] ?? '');
  const agregadas = await bd.transaccion(async (tx) => {
    let suma = 0;
    for (const [i, [codigo, pregunta, respuesta]] of filas.entries()) {
      if (i === 0 && hayTitulos) continue;
      if (!codigo || !pregunta || !respuesta) throw new Error(`La fila ${i + 1} no tiene los tres datos: codigo_materia;pregunta;respuesta_esperada`);
      const materia = await tx.fila<{ id: number }>(sql`SELECT id FROM materias WHERE codigo = ${codigo}`);
      if (!materia) throw new Error(`La fila ${i + 1} usa el código ${codigo}, que no está en el catálogo.`);
      suma += await tx.ejecutar(sql`
        INSERT INTO preguntas_evaluacion (materia_id, pregunta, respuesta_esperada)
        SELECT id, ${pregunta}, ${respuesta} FROM materias WHERE id = ${materia.id}
          AND NOT EXISTS (SELECT 1 FROM preguntas_evaluacion WHERE materia_id = ${materia.id} AND pregunta = ${pregunta} AND activa)`);
    }
    return suma;
  });
  const repetidas = filas.length - (hayTitulos ? 1 : 0) - agregadas;
  console.log(`Preguntas agregadas: ${agregadas}. ${repetidas > 0 ? `Ya estaban: ${repetidas}. ` : ''}Un tutor de cada materia debe aprobarlas en Revisión, Evaluación.`);
}

async function correr(proveedor: string) {
  if (proveedor !== 'anthropic' && proveedor !== 'abierto') throw new Error('El proveedor debe ser anthropic o abierto.');
  const cola = new ColaPostgres();
  await cola.iniciar();
  configurarServicios({ cola });
  const { id, modelo, total } = await empezarRonda(proveedor, null);
  await cola.detener();
  console.log(`Ronda ${id}: ${modelo} va a responder ${total} preguntas. Las responde el trabajador, así que se puede cerrar esta ventana.`);
  for (let antes = -1; ; await esperar(2000)) {
    const r = (await bd.fila<{ n: number; terminada: boolean; error: string | null }>(sql`
      SELECT (SELECT count(*) FROM resultados_evaluacion WHERE ronda_id = c.id) AS n, terminada_en IS NOT NULL AS terminada, error FROM rondas_evaluacion c WHERE id = ${id}`))!;
    if (r.n !== antes) console.log(`${r.n} de ${total}${r.error ? `. En pausa: ${r.error}` : ''}`);
    antes = r.n;
    if (r.terminada) return;
  }
}

async function comparar() {
  const filas = await bd.filas<Record<string, number | string | null>>(sql`
    SELECT c.id, c.modelo, c.total, count(r.id) AS respondidas, count(r.calificacion) AS calificadas, count(*) FILTER (WHERE r.calificacion = 'correcta') AS correctas,
           avg(r.milisegundos) / 1000 AS segundos, sum(r.costo_usd) AS costo, c.error
    FROM rondas_evaluacion c LEFT JOIN resultados_evaluacion r ON r.ronda_id = c.id GROUP BY c.id ORDER BY c.id`);
  if (filas.length === 0) return console.log('Todavía no hay rondas.');
  console.table(
    filas.map((f) => ({
      ronda: f.id,
      modelo: f.modelo,
      respondidas: `${f.respondidas} de ${f.total}`,
      exactitud: Number(f.calificadas) > 0 ? `${Math.round((100 * Number(f.correctas)) / Number(f.calificadas))} % (${f.calificadas} calificadas)` : 'sin calificar',
      'segundos por respuesta': f.segundos === null ? '' : Number(f.segundos).toFixed(1),
      'costo total (USD)': f.costo === null ? '' : Number(f.costo).toFixed(4),
      error: f.error ?? '',
    })),
  );
}

const [archivo, proveedor] = [dato('importar'), dato('proveedor')];
try {
  if (archivo) await importar(archivo);
  if (proveedor) await correr(proveedor);
  if (!archivo) await comparar();
} catch (error) {
  console.error(archivo ? `No se agregó ninguna pregunta. ${(error as Error).message}` : (error as Error).message);
  process.exitCode = 1;
} finally {
  await bd.cerrar();
}
process.exit();
