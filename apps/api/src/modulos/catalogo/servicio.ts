import { type Bd, sql } from '../../comun/bd.js';
import { invalido } from '../../comun/errores.js';

/** Una fila del plan de estudios, tal como aparece en el pensum. */
export interface FilaPlan {
  semestre: number;
  codigo: string;
  nombre: string;
  unidades_credito: number;
  /** Códigos de las materias que hay que aprobar antes. */
  prelaciones?: string[];
  /** Códigos de las materias que se pueden cursar a la vez. */
  correquisitos?: string[];
  uc_requeridas?: number | null;
}

/**
 * Lee un plan escrito como texto, con una materia por línea:
 *
 *   # 2
 *   FING-02003 | Cálculo Diferencial | 6 | FING-02002 ~FING-02001 20UC
 *
 * "# 2" abre un semestre. Al final van los requisitos: las prelaciones con su código, los
 * correquisitos con ~ delante y las unidades de crédito aprobadas que hacen falta con UC.
 */
export function leerPlan(texto: string): FilaPlan[] {
  let semestre = 0;
  const filas: FilaPlan[] = [];
  for (const [i, cruda] of texto.split(/\r?\n/).entries()) {
    const linea = cruda.trim();
    if (!linea) continue;
    const error = (mensaje: string) => invalido(`Línea ${i + 1}: ${mensaje}`);
    if (linea.startsWith('#')) {
      semestre = Number(linea.slice(1));
      if (!Number.isInteger(semestre) || semestre < 1 || semestre > 12) throw error('después de # va el número del semestre, del 1 al 12.');
      continue;
    }
    if (!semestre) throw error('antes de la primera materia indica el semestre, por ejemplo "# 1".');
    const [codigo = '', nombre = '', unidades = '', requisitos = '', ...sobra] = linea.split('|').map((c) => c.trim());
    if (sobra.length > 0) throw error('sobran columnas. Son cuatro: código, nombre, unidades de crédito y requisitos.');
    if (codigo.length < 2 || codigo.length > 20 || /[\s~]/.test(codigo)) throw error('falta el código de la materia o tiene espacios.');
    if (nombre.length < 2 || nombre.length > 120) throw error('falta el nombre de la materia o es muy largo.');
    if (!/^\d{1,2}$/.test(unidades)) throw error('las unidades de crédito deben ser un número entero.');
    const partes = requisitos.split(/\s+/).filter(Boolean);
    const uc = partes.find((p) => /^\d+UC$/i.test(p));
    filas.push({
      semestre,
      codigo,
      nombre,
      unidades_credito: Number(unidades),
      prelaciones: partes.filter((p) => !p.startsWith('~') && p !== uc),
      correquisitos: partes.filter((p) => p.startsWith('~')).map((p) => p.slice(1)),
      uc_requeridas: uc ? parseInt(uc, 10) || null : null,
    });
  }
  return filas;
}

/** Lo contrario de leerPlan, para corregir una línea sin escribir todo de nuevo. Las filas van ordenadas por semestre. */
export function escribirPlan(filas: FilaPlan[]): string {
  const lineas: string[] = [];
  let semestre = 0;
  for (const f of filas) {
    if (f.semestre !== semestre) {
      if (semestre) lineas.push('');
      semestre = f.semestre;
      lineas.push(`# ${semestre}`);
    }
    const requisitos = [...(f.prelaciones ?? []), ...(f.correquisitos ?? []).map((c) => `~${c}`), ...(f.uc_requeridas ? [`${f.uc_requeridas}UC`] : [])];
    lineas.push([f.codigo, f.nombre, f.unidades_credito, ...(requisitos.length ? [requisitos.join(' ')] : [])].join(' | '));
  }
  return lineas.join('\n');
}

/**
 * Reemplaza el plan de una carrera. Las materias se identifican por su código, así que
 * las que ya existen (porque otra carrera las comparte) conservan sus videos y tutorías.
 */
export async function cargarPlan(tx: Bd, carreraId: number, filas: FilaPlan[]): Promise<void> {
  const codigos = new Set<string>();
  for (const { codigo } of filas) {
    if (codigos.has(codigo)) throw invalido(`El código ${codigo} está repetido en el plan.`);
    codigos.add(codigo);
  }
  for (const fila of filas) {
    for (const requisito of [...(fila.prelaciones ?? []), ...(fila.correquisitos ?? [])]) {
      if (!codigos.has(requisito)) throw invalido(`${fila.nombre} exige ${requisito}, que no está en el plan.`);
      if (requisito === fila.codigo) throw invalido(`${fila.nombre} no puede ser requisito de sí misma.`);
    }
  }

  const ids = new Map<string, number>();
  for (const fila of filas) {
    const materia = await tx.fila<{ id: number }>(sql`
      INSERT INTO materias (codigo, nombre) VALUES (${fila.codigo}, ${fila.nombre})
      ON CONFLICT (codigo) DO UPDATE SET nombre = EXCLUDED.nombre
      RETURNING id`);
    ids.set(fila.codigo, materia!.id);
  }

  await tx.ejecutar(sql`DELETE FROM carrera_materias WHERE carrera_id = ${carreraId}`);
  for (const fila of filas) {
    await tx.ejecutar(sql`
      INSERT INTO carrera_materias (carrera_id, materia_id, semestre, unidades_credito, uc_requeridas)
      VALUES (${carreraId}, ${ids.get(fila.codigo)}, ${fila.semestre}, ${fila.unidades_credito}, ${fila.uc_requeridas})`);
  }
  for (const fila of filas) {
    for (const [tipo, requisitos] of [['prelacion', fila.prelaciones], ['correquisito', fila.correquisitos]] as const) {
      for (const requisito of requisitos ?? []) {
        await tx.ejecutar(sql`
          INSERT INTO prelaciones (carrera_id, materia_id, requisito_id, tipo)
          VALUES (${carreraId}, ${ids.get(fila.codigo)}, ${ids.get(requisito)}, ${tipo})`);
      }
    }
  }
}
