import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { config } from '../../config.js';
import { avisar, registrarUso } from '../../comun/avisos.js';
import { bd, sql } from '../../comun/bd.js';
import { conflicto, exigir, invalido, prohibido } from '../../comun/errores.js';
import { sumarMinutos } from '../../comun/fechas.js';
import { aCsv } from '../../comun/csv.js';
import { conSesion, quien, soloTutor, type UsuarioSesion } from '../../comun/sesion.js';
import { fichaDeTutoria, leerTutoria, leerTutoriaPropia, MINUTOS_ANTES, tablasDeTutoria, type Tutoria } from '../agenda/servicio.js';
import { fichaDeVideo, tablasDeVideo } from '../videos/consultas.js';
import { codigoActual, codigoValido } from './codigo.js';
import { detalleDeAsistencia, reporteDeAsistencia } from './reportes.js';

const tags = ['Tutorías presenciales'];
const id = z.object({ id: z.uuid() });

const MINUTOS_DESPUES = 15;
const DIAS_PARA_CORREGIR = 7;

const enHorario = (t: Pick<Tutoria, 'inicio' | 'fin'>) => {
  const ahora = new Date();
  return ahora >= sumarMinutos(t.inicio, -MINUTOS_ANTES) && ahora <= sumarMinutos(t.fin, MINUTOS_DESPUES);
};

/** Registra a quien está en el salón. Si no se había inscrito y queda cupo, lo inscribe en el momento. */
async function registrarAsistencia(tutoriaId: string, usuario: Pick<UsuarioSesion, 'id'>, metodo: 'qr' | 'codigo' | 'manual') {
  const nueva = await bd.transaccion(async (tx) => {
    const tutoria = await leerTutoria(tutoriaId, tx, true);
    if (tutoria.tutor_id === usuario.id) throw conflicto('Eres el tutor de esta sesión.');
    const actual = await tx.fila<{ estado: string; asistencia_en: Date | null }>(sql`
      SELECT estado, asistencia_en FROM inscripciones WHERE tutoria_id = ${tutoriaId} AND estudiante_id = ${usuario.id}`);
    if (actual?.asistencia_en) return false;
    if (actual?.estado !== 'inscrito' && metodo !== 'manual') {
      const { n } = (await tx.fila<{ n: number }>(sql`SELECT count(*) AS n FROM inscripciones WHERE tutoria_id = ${tutoriaId} AND estado = 'inscrito'`))!;
      if (n >= tutoria.cupo) throw conflicto('No estás inscrito y la tutoría está llena. Pídele al tutor que te registre.', 'sin_cupo');
    }
    await tx.ejecutar(sql`
      INSERT INTO inscripciones (tutoria_id, estudiante_id, estado, asistencia_en, metodo) VALUES (${tutoriaId}, ${usuario.id}, 'inscrito', now(), ${metodo})
      ON CONFLICT (tutoria_id, estudiante_id) DO UPDATE SET estado = 'inscrito', asistencia_en = now(), metodo = EXCLUDED.metodo`);
    await tx.ejecutar(sql`UPDATE tutorias SET estado = 'en_curso', iniciada_en = coalesce(iniciada_en, now()) WHERE id = ${tutoriaId} AND estado = 'programada' AND inicio <= now()`);
    return true;
  });
  if (nueva) registrarUso(usuario.id, 'asistencia', tutoriaId, { metodo });
  return nueva;
}

const periodo = z.object({
  desde: z.iso.date(),
  hasta: z.iso.date(),
  materia: z.coerce.number().int().optional(),
  modalidad: z.enum(['en_linea', 'presencial']).optional(),
});

/** Asistencia con código o QR, alternativas para quien faltó y reportes. */
export const rutasPresenciales: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', conSesion);

  app.get('/tutorias/:id/codigo', { schema: { tags, summary: 'Código vigente para proyectar en el salón. Cambia cada minuto', params: id } }, async (peticion) => {
    const tutoria = await leerTutoriaPropia(peticion.params.id, quien(peticion));
    if (tutoria.modalidad !== 'presencial') throw conflicto('En las tutorías en línea la asistencia se registra al entrar a la sala.');
    const { registrados, inscritos } = (await bd.fila<{ registrados: number; inscritos: number }>(sql`
      SELECT count(asistencia_en) AS registrados, count(*) AS inscritos FROM inscripciones WHERE tutoria_id = ${tutoria.id} AND estado = 'inscrito'`))!;
    if (tutoria.estado === 'cancelada' || !enHorario(tutoria)) return { disponible: false as const, registrados, inscritos };
    const { codigo, segundos } = codigoActual(tutoria.secreto_asistencia);
    return { disponible: true as const, codigo, segundos, url: `${config.URL_WEB}/asistencia/${tutoria.id}?c=${codigo}`, registrados, inscritos };
  });

  app.post(
    '/asistencias',
    {
      config: { rateLimit: { max: 10, timeWindow: '5 minutes' } },
      schema: {
        tags,
        summary: 'Confirmar la asistencia propia con el QR (envía tutoria_id) o escribiendo el código',
        body: z.object({ codigo: z.string().trim().regex(/^\d{6}$/, 'El código tiene seis números.'), tutoria_id: z.uuid().optional() }),
      },
    },
    async (peticion) => {
      const usuario = quien(peticion);
      const { codigo, tutoria_id } = peticion.body;
      // Primero las sesiones en las que está inscrito, por si dos salones coinciden en el código.
      const vigentes = await bd.filas<Tutoria>(sql`
        SELECT t.* FROM tutorias t LEFT JOIN inscripciones i ON i.tutoria_id = t.id AND i.estudiante_id = ${usuario.id} AND i.estado = 'inscrito'
        WHERE t.modalidad = 'presencial' AND t.estado <> 'cancelada' AND (${tutoria_id}::uuid IS NULL OR t.id = ${tutoria_id})
          AND now() BETWEEN t.inicio - make_interval(mins => ${MINUTOS_ANTES}) AND t.fin + make_interval(mins => ${MINUTOS_DESPUES})
        ORDER BY (i.estudiante_id IS NOT NULL) DESC, t.inicio`);
      if (tutoria_id && vigentes.length === 0) throw conflicto('Esta tutoría no está abierta para registrar asistencia.', 'fuera_de_horario');
      const tutoria = vigentes.find((t) => codigoValido(t.secreto_asistencia, codigo));
      if (!tutoria) throw invalido('Ese código no es válido o ya venció. Usa el que se ve ahora en la pantalla.', 'codigo_incorrecto');
      const nueva = await registrarAsistencia(tutoria.id, usuario, tutoria_id ? 'qr' : 'codigo');
      return { tutoria_id: tutoria.id, titulo: tutoria.titulo, ya_registrada: !nueva };
    },
  );

  app.put(
    '/tutorias/:id/asistencias',
    {
      schema: {
        tags,
        summary: 'El tutor marca o corrige la asistencia de alguien, por usuario o por correo',
        params: id,
        body: z.object({ usuario_id: z.uuid().optional(), correo: z.email().optional(), asistio: z.boolean() }).refine((b) => b.usuario_id || b.correo, 'Indica a quién.'),
      },
    },
    async (peticion) => {
      const tutoria = await leerTutoriaPropia(peticion.params.id, quien(peticion));
      const { usuario_id, correo, asistio } = peticion.body;
      const ahora = new Date();
      if (ahora < sumarMinutos(tutoria.inicio, -MINUTOS_ANTES)) throw conflicto('La asistencia se registra desde quince minutos antes de empezar.');
      if (ahora > sumarMinutos(tutoria.fin, DIAS_PARA_CORREGIR * 24 * 60)) throw conflicto(`La asistencia se puede corregir hasta ${DIAS_PARA_CORREGIR} días después.`);
      const estudiante = exigir(
        await bd.fila<{ id: string; nombre: string; apellido: string }>(sql`
          SELECT id, nombre, apellido FROM usuarios WHERE estado = 'activo' AND (id = ${usuario_id}::uuid OR correo = ${correo?.toLowerCase()})`),
        'No hay ninguna cuenta activa con ese correo.',
      );
      if (asistio) await registrarAsistencia(tutoria.id, estudiante, 'manual');
      else {
        await bd.ejecutar(sql`
          UPDATE inscripciones SET asistencia_en = NULL, metodo = NULL, puntaje = NULL, comentario = NULL WHERE tutoria_id = ${tutoria.id} AND estudiante_id = ${estudiante.id}`);
      }
      return estudiante;
    },
  );

  app.get('/tutorias/:id/alternativas', { schema: { tags, summary: 'Opciones para quien no pudo asistir: otras tutorías y videos del tema', params: id } }, async (peticion) => {
    const usuario = quien(peticion);
    const tutoria = await leerTutoria(peticion.params.id);
    const [tutorias, videos] = await Promise.all([
      bd.filas(sql`
        SELECT ${fichaDeTutoria} FROM ${tablasDeTutoria(usuario.id)}
        WHERE t.materia_id = ${tutoria.materia_id} AND t.id <> ${tutoria.id} AND t.estado = 'programada' AND t.inicio > now() AND t.tutor_id <> ${usuario.id}
        ORDER BY (t.modalidad = 'en_linea') DESC, (t.tema_id IS NOT DISTINCT FROM ${tutoria.tema_id}::int) DESC, t.inicio LIMIT 4`),
      bd.filas(sql`
        SELECT ${fichaDeVideo} FROM ${tablasDeVideo} WHERE v.materia_id = ${tutoria.materia_id} AND v.estado = 'publicado'
        ORDER BY (v.tema_id IS NOT DISTINCT FROM ${tutoria.tema_id}::int) DESC, r.ponderada DESC LIMIT 4`),
    ]);
    return { tutorias, videos };
  });

  // --- Reportes -------------------------------------------------------------------

  const alcance = (usuario: UsuarioSesion, query: z.infer<typeof periodo>) => {
    if (query.hasta < query.desde) throw invalido('La fecha final debe ser posterior a la inicial.');
    return { ...query, tutor: usuario.rol === 'administrador' ? undefined : usuario.id };
  };

  app.get(
    '/reportes/asistencia',
    { onRequest: soloTutor, schema: { tags, summary: 'Asistencia y demanda por materia y horario. Un tutor solo ve sus sesiones', querystring: periodo } },
    async (peticion) => reporteDeAsistencia(alcance(quien(peticion), peticion.query)),
  );

  app.get(
    '/reportes/asistencia.csv',
    { onRequest: soloTutor, schema: { tags, summary: 'Detalle de asistencia para una hoja de cálculo', querystring: periodo } },
    async (peticion, respuesta) => {
      const filas = await detalleDeAsistencia(alcance(quien(peticion), peticion.query));
      return respuesta
        .type('text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="asistencia-${peticion.query.desde}-a-${peticion.query.hasta}.csv"`)
        .send(
          aCsv(filas, {
            fecha: 'Fecha', hora: 'Hora', codigo_materia: 'Código', materia: 'Materia', tema: 'Tema', titulo: 'Tutoría', modalidad: 'Modalidad', lugar: 'Lugar', tutor: 'Tutor',
            estudiante: 'Estudiante', correo: 'Correo', inscripcion: 'Inscripción', asistio: 'Asistió', metodo: 'Registro', puntaje: 'Valoración',
          }),
        );
    },
  );

  app.post(
    '/reportes/recordatorios',
    {
      onRequest: soloTutor,
      schema: {
        tags,
        summary: 'Escribir a un estudiante que dejó de asistir',
        body: z.object({ usuario_id: z.uuid(), mensaje: z.string().trim().min(10).max(1000) }),
      },
    },
    async (peticion, respuesta) => {
      const tutor = quien(peticion);
      const { usuario_id, mensaje } = peticion.body;
      const relacion = await bd.fila(sql`
        SELECT 1 AS si FROM inscripciones i JOIN tutorias t ON t.id = i.tutoria_id
        WHERE i.estudiante_id = ${usuario_id} AND (${tutor.rol === 'administrador'} OR t.tutor_id = ${tutor.id}) LIMIT 1`);
      if (!relacion) throw prohibido('Solo puedes escribir a estudiantes que han estado en tus tutorías.');
      await avisar(usuario_id, { titulo: `${tutor.nombre} ${tutor.apellido} te escribió`, cuerpo: mensaje, enlace: '/tutorias', correo: true });
      return respuesta.status(204).send();
    },
  );
};
