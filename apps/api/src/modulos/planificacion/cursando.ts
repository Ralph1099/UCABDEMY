import { bd, sql } from '../../comun/bd.js';
import type { UsuarioSesion } from '../../comun/sesion.js';
import { periodoActual, proximosPeriodos } from './periodos.js';

interface Materia {
  id: number;
  nombre: string;
}
export interface MateriasDelMomento {
  /** sin_semestre: la persona no ha dicho en qué semestre va. completo: no le queda ninguna por delante. */
  momento: 'cursando' | 'siguiente' | 'sin_semestre' | 'completo';
  /** Semestre de la malla, o null si las materias salen de lo que la persona planificó. */
  semestre: number | null;
  periodo: string;
  materias: Materia[];
}

/**
 * Las materias que la persona está cursando. Si ya terminó el semestre, las del siguiente.
 *   - Lo que planificó para el período manda sobre las materias de su semestre en la malla.
 *   - Al aprobar todas las de su semestre, la cuenta pasa sola al siguiente (PUT /perfil/materias-aprobadas).
 *   - En agosto y septiembre no hay clases: cuenta lo planificado para el período que viene.
 */
export async function materiasDelMomento(usuario: Pick<UsuarioSesion, 'id' | 'carrera_id' | 'semestre'>, hoy = new Date()): Promise<MateriasDelMomento> {
  const actual = periodoActual(hoy);
  const proximo = proximosPeriodos(hoy)[0]!;
  const semestre = usuario.semestre;
  const [malla, planificadas] = await Promise.all([
    bd.filas<Materia & { semestre: number; aprobada: boolean }>(sql`
      SELECT m.id, m.nombre, c.semestre, EXISTS (SELECT 1 FROM materias_aprobadas WHERE usuario_id = ${usuario.id} AND materia_id = m.id) AS aprobada
      FROM carrera_materias c JOIN materias m ON m.id = c.materia_id
      WHERE c.carrera_id = ${usuario.carrera_id} AND c.semestre IN (${semestre}::int, ${semestre}::int + 1) AND m.activa ORDER BY m.nombre`),
    bd.filas<Materia & { periodo: string; aprobada: boolean }>(sql`
      SELECT m.id, m.nombre, p.periodo, EXISTS (SELECT 1 FROM materias_aprobadas WHERE usuario_id = ${usuario.id} AND materia_id = m.id) AS aprobada
      FROM planes p JOIN plan_materias pm ON pm.plan_id = p.id JOIN materias m ON m.id = pm.materia_id
      WHERE p.usuario_id = ${usuario.id} AND m.activa ORDER BY m.nombre`),
  ]);
  const buscar = (periodo: string, delSemestre: number | null) => {
    const plan = planificadas.filter((m) => m.periodo === periodo);
    const materias = plan.length > 0 ? plan : malla.filter((m) => m.semestre === delSemestre);
    return { semestre: plan.length > 0 ? null : delSemestre, materias: materias.filter((m) => !m.aprobada).map(({ id, nombre }) => ({ id, nombre })) };
  };

  if (actual) {
    const ahora = buscar(actual.id, semestre);
    if (ahora.materias.length > 0) return { momento: 'cursando', periodo: actual.nombre, ...ahora };
  }
  const enVacaciones = !actual && !planificadas.some((m) => m.periodo === proximo.id);
  if (enVacaciones) {
    const suyas = buscar(proximo.id, semestre);
    if (suyas.materias.length > 0) return { momento: 'cursando', periodo: proximo.nombre, ...suyas };
  }
  const despues = buscar(proximo.id, semestre && semestre + 1);
  const momento = despues.materias.length > 0 ? 'siguiente' : semestre ? 'completo' : 'sin_semestre';
  return { momento, periodo: proximo.nombre, ...despues };
}
