import { avisar, registrarUso } from '../../comun/avisos.js';
import { bd, sql, type Bd } from '../../comun/bd.js';
import { conflicto, exigir, prohibido } from '../../comun/errores.js';
import { describirFecha } from '../../comun/fechas.js';
import type { UsuarioSesion } from '../../comun/sesion.js';

/** Minutos antes de la hora en que se puede entrar a la sala o registrar asistencia. */
export const MINUTOS_ANTES = 15;

export interface Tutoria {
  id: string;
  tutor_id: string;
  materia_id: number;
  tema_id: number | null;
  modalidad: 'en_linea' | 'presencial';
  titulo: string;
  inicio: Date;
  fin: Date;
  cupo: number;
  lugar: string | null;
  estado: 'programada' | 'en_curso' | 'finalizada' | 'cancelada';
  serie_id: string | null;
  secreto_asistencia: string;
}

export const abierta = (t: Pick<Tutoria, 'estado'>) => t.estado === 'programada' || t.estado === 'en_curso';

export async function leerTutoria(id: string, tx: Bd = bd, bloquear = false): Promise<Tutoria> {
  return exigir(
    await tx.fila<Tutoria>(sql`SELECT * FROM tutorias WHERE id = ${id} ${bloquear ? sql`FOR UPDATE` : sql``}`),
    'Esa tutoría no existe.',
  );
}

/** Tutoría que el usuario dirige. La administración puede actuar en nombre del tutor. */
export async function leerTutoriaPropia(id: string, usuario: UsuarioSesion, tx: Bd = bd, bloquear = false): Promise<Tutoria> {
  const tutoria = await leerTutoria(id, tx, bloquear);
  if (tutoria.tutor_id !== usuario.id && usuario.rol !== 'administrador') throw prohibido('Solo el tutor de la sesión puede hacer esto.');
  return tutoria;
}

/** Tutor, inscrito o administrador: quienes pueden entrar a la sala y ver su pizarra y grabaciones. */
export async function participaEn(tutoria: Pick<Tutoria, 'id' | 'tutor_id'>, usuario: UsuarioSesion): Promise<boolean> {
  if (tutoria.tutor_id === usuario.id || usuario.rol === 'administrador') return true;
  const inscripcion = await bd.fila(sql`
    SELECT 1 AS si FROM inscripciones WHERE tutoria_id = ${tutoria.id} AND estudiante_id = ${usuario.id} AND estado = 'inscrito'`);
  return inscripcion !== undefined;
}

export const fichaDeTutoria = sql`
  t.id, t.modalidad, t.titulo, t.descripcion, t.inicio, t.fin, t.cupo, t.lugar, t.estado, t.motivo_cancelacion, t.serie_id,
  t.materia_id, m.nombre AS materia, t.tema_id, te.nombre AS tema,
  jsonb_build_object('id', u.id, 'nombre', u.nombre, 'apellido', u.apellido, 'tiene_foto', u.foto_clave IS NOT NULL, 'verificado', true) AS tutor,
  n.inscritos, n.en_espera, i.estado AS mi_estado, i.asistencia_en AS mi_asistencia, i.puntaje AS mi_puntaje`;

export const tablasDeTutoria = (usuarioId: string) => sql`
  tutorias t
  JOIN materias m ON m.id = t.materia_id
  JOIN usuarios u ON u.id = t.tutor_id
  LEFT JOIN temas te ON te.id = t.tema_id
  LEFT JOIN inscripciones i ON i.tutoria_id = t.id AND i.estudiante_id = ${usuarioId} AND i.estado <> 'cancelada'
  CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE estado = 'inscrito') AS inscritos, count(*) FILTER (WHERE estado = 'en_espera') AS en_espera
    FROM inscripciones WHERE tutoria_id = t.id
  ) n`;

const contarInscritos = async (tx: Bd, tutoriaId: string) =>
  (await tx.fila<{ n: number }>(sql`SELECT count(*) AS n FROM inscripciones WHERE tutoria_id = ${tutoriaId} AND estado = 'inscrito'`))!.n;

/** Pasa a la lista de inscritos a quienes esperan, en orden de llegada, mientras haya cupos. */
export async function ascenderEspera(tx: Bd, tutoria: Tutoria): Promise<void> {
  const libres = tutoria.cupo - (await contarInscritos(tx, tutoria.id));
  if (libres <= 0 || !abierta(tutoria)) return;
  const ascendidos = await tx.filas<{ estudiante_id: string }>(sql`
    UPDATE inscripciones SET estado = 'inscrito' WHERE tutoria_id = ${tutoria.id} AND estudiante_id IN (
      SELECT estudiante_id FROM inscripciones WHERE tutoria_id = ${tutoria.id} AND estado = 'en_espera' ORDER BY creada_en LIMIT ${libres}
    ) RETURNING estudiante_id`);
  await avisar(
    ascendidos.map((a) => a.estudiante_id),
    {
      titulo: `Se liberó un cupo: ${tutoria.titulo}`,
      cuerpo: `Ya estás inscrito para el ${describirFecha(tutoria.inicio)}. Si no puedes asistir, cancela para dejar el cupo a otra persona.`,
      enlace: `/tutorias/${tutoria.id}`,
      correo: true,
    },
    tx,
  );
}

/** Inscribe al estudiante, o lo deja en espera si no quedan cupos. */
export async function inscribir(tutoriaId: string, usuario: UsuarioSesion): Promise<'inscrito' | 'en_espera'> {
  const estado = await bd.transaccion(async (tx) => {
    // El bloqueo de la fila impide que dos personas tomen el último cupo a la vez.
    const tutoria = await leerTutoria(tutoriaId, tx, true);
    if (tutoria.tutor_id === usuario.id) throw conflicto('No puedes inscribirte en tu propia tutoría.');
    if (!abierta(tutoria) || tutoria.fin < new Date()) throw conflicto('Esta tutoría ya no admite inscripciones.');

    const cruce = await tx.fila<{ titulo: string }>(sql`
      SELECT t.titulo FROM inscripciones i JOIN tutorias t ON t.id = i.tutoria_id
      WHERE i.estudiante_id = ${usuario.id} AND i.estado = 'inscrito' AND t.id <> ${tutoria.id} AND t.estado IN ('programada', 'en_curso')
        AND tstzrange(t.inicio, t.fin) && tstzrange(${tutoria.inicio}, ${tutoria.fin}) LIMIT 1`);
    if (cruce) throw conflicto(`A esa hora ya estás inscrito en "${cruce.titulo}".`, 'cruce_de_horario');

    const nuevo = (await contarInscritos(tx, tutoria.id)) < tutoria.cupo ? 'inscrito' : 'en_espera';
    const fila = await tx.fila<{ estado: 'inscrito' | 'en_espera' }>(sql`
      INSERT INTO inscripciones (tutoria_id, estudiante_id, estado) VALUES (${tutoria.id}, ${usuario.id}, ${nuevo})
      ON CONFLICT (tutoria_id, estudiante_id) DO UPDATE SET estado = EXCLUDED.estado, creada_en = now() WHERE inscripciones.estado = 'cancelada'
      RETURNING estado`);
    if (!fila) return (await tx.fila<{ estado: 'inscrito' | 'en_espera' }>(sql`
      SELECT estado FROM inscripciones WHERE tutoria_id = ${tutoria.id} AND estudiante_id = ${usuario.id}`))!.estado;
    await avisar(
      tutoria.tutor_id,
      {
        titulo: `${usuario.nombre} ${usuario.apellido} ${nuevo === 'inscrito' ? 'se inscribió' : 'está en espera'}: ${tutoria.titulo}`,
        cuerpo: describirFecha(tutoria.inicio),
        enlace: `/tutorias/${tutoria.id}`,
      },
      tx,
    );
    return nuevo;
  });
  registrarUso(usuario.id, 'inscripcion', tutoriaId, { estado });
  return estado;
}

/** Cierra la sesión, pide la valoración a quienes asistieron y ofrece alternativas a quienes faltaron. */
export async function finalizarTutoria(id: string): Promise<boolean> {
  return bd.transaccion(async (tx) => {
    const tutoria = await tx.fila<Tutoria>(sql`
      UPDATE tutorias SET estado = 'finalizada', finalizada_en = now() WHERE id = ${id} AND estado IN ('programada', 'en_curso') RETURNING *`);
    if (!tutoria) return false;
    const inscritos = await tx.filas<{ estudiante_id: string; asistio: boolean }>(sql`
      SELECT estudiante_id, asistencia_en IS NOT NULL AS asistio FROM inscripciones WHERE tutoria_id = ${id} AND estado = 'inscrito'`);
    await avisar(
      inscritos.filter((i) => i.asistio).map((i) => i.estudiante_id),
      { titulo: `¿Cómo te fue en "${tutoria.titulo}"?`, cuerpo: 'Valora la tutoría para ayudar a otros estudiantes a elegir.', enlace: `/tutorias/${id}` },
      tx,
    );
    await avisar(
      inscritos.filter((i) => !i.asistio).map((i) => i.estudiante_id),
      { titulo: `Te perdiste "${tutoria.titulo}"`, cuerpo: 'Mira las opciones para ponerte al día: videos del tema y otras tutorías.', enlace: `/tutorias/${id}` },
      tx,
    );
    return true;
  });
}
