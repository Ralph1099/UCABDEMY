import { beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../../src/app.js';
import { bd, sql } from '../../src/comun/bd.js';
import { mantener } from '../../src/comun/mantenimiento.js';
import { codigoActual } from '../../src/modulos/tutorias-presenciales/codigo.js';
import { cola, iniciar, materia, persona, type Persona, videoListo } from '../apoyo.js';

let app: App;
let tutor: Persona;
let calculo: number;
beforeAll(async () => {
  app = await iniciar();
  tutor = await persona(app, { materias: ['FING-02003'], nombre: 'Tomás' });
  calculo = await materia('FING-02003');
});

/** Un tutor no puede tener dos sesiones a la misma hora: las pruebas que mueven el reloj usan uno propio. */
const tutorNuevo = () => persona(app, { materias: ['FING-02003'] });

let desplazamiento = 0;
/** Publica una tutoría en un horario libre. */
const publicar = async (datos: object = {}, quien = tutor) => {
  const inicio = new Date(Date.now() + 86_400_000 + desplazamiento++ * 7_200_000).toISOString();
  const r = await quien.pedir<{ id: string; ids: string[]; error?: { mensaje: string } }>('POST', '/tutorias', {
    modalidad: 'presencial', materia_id: calculo, titulo: 'Límites', inicio, minutos: 60, cupo: 2, lugar: 'Aula 12', ...datos,
  });
  return { ...r, id: r.datos?.id };
};
/** Mueve la sesión en el tiempo: minutos desde que empezó. */
const comenzoHace = (id: string, minutos: number) =>
  bd.ejecutar(sql`UPDATE tutorias SET inicio = now() - make_interval(mins => ${minutos}), fin = now() - make_interval(mins => ${minutos}) + interval '60 minutes' WHERE id = ${id}`);
const inscribir = async (quien: Persona, id: string) => (await quien.pedir<{ estado: string }>('POST', `/tutorias/${id}/inscripcion`)).datos.estado;
const avisosDe = async (quien: Persona) => (await quien.pedir<{ notificaciones: { titulo: string; cuerpo: string }[] }>('GET', '/notificaciones')).datos.notificaciones;

describe('publicación de horarios', () => {
  it('publica una sesión por semana y muestra todas en la agenda', async () => {
    const { datos, estado } = await publicar({ semanas: 4, titulo: 'Taller semanal' });
    expect(estado).toBe(201);
    expect(datos.ids).toHaveLength(4);
    const { tutorias } = (await (await persona(app)).pedir<{ tutorias: { titulo: string; inicio: string }[] }>('GET', `/tutorias?materia=${calculo}`)).datos;
    const fechas = tutorias.filter((t) => t.titulo === 'Taller semanal').map((t) => Date.parse(t.inicio));
    expect(fechas[1]! - fechas[0]!).toBe(7 * 86_400_000);
  });

  it('impide que un tutor publique dos sesiones a la misma hora', async () => {
    const inicio = new Date(Date.now() + 40 * 86_400_000).toISOString();
    expect((await publicar({ inicio })).estado).toBe(201);
    const r = await publicar({ inicio: new Date(Date.parse(inicio) + 30 * 60_000).toISOString() });
    expect(r.estado).toBe(409);
    expect(r.datos.error!.mensaje).toBe('Ya tienes otra tutoría publicada a esa hora.');
  });

  it('exige lugar en las presenciales y limita el cupo en línea', async () => {
    expect((await publicar({ lugar: '' })).estado).toBe(400);
    expect((await publicar({ modalidad: 'en_linea', lugar: null, cupo: 20 })).datos.error!.mensaje).toContain('hasta 8 estudiantes');
    expect((await publicar({ inicio: new Date(Date.now() - 86_400_000).toISOString() })).estado).toBe(400);
  });
});

describe('inscripción y lista de espera', () => {
  it('no da más cupos de los que hay, aunque se inscriban a la vez', async () => {
    const { id } = await publicar({ cupo: 3 });
    const estudiantes = await Promise.all(Array.from({ length: 8 }, () => persona(app)));
    const estados = await Promise.all(estudiantes.map((e) => inscribir(e, id)));
    expect(estados.filter((e) => e === 'inscrito')).toHaveLength(3);
    expect(estados.filter((e) => e === 'en_espera')).toHaveLength(5);
  });

  it('al cancelar, el cupo pasa a la primera persona en espera y se le avisa por correo', async () => {
    const { id } = await publicar({ cupo: 1 });
    const [a, b, c] = [await persona(app), await persona(app), await persona(app)];
    expect([await inscribir(a, id), await inscribir(b, id), await inscribir(c, id)]).toEqual(['inscrito', 'en_espera', 'en_espera']);
    expect((await a.pedir('DELETE', `/tutorias/${id}/inscripcion`)).estado).toBe(204);
    const estados = await bd.filas<{ estudiante_id: string; estado: string }>(sql`SELECT estudiante_id, estado FROM inscripciones WHERE tutoria_id = ${id}`);
    expect(Object.fromEntries(estados.map((e) => [e.estudiante_id, e.estado]))).toEqual({ [a.id]: 'cancelada', [b.id]: 'inscrito', [c.id]: 'en_espera' });
    expect((await avisosDe(b))[0]!.titulo).toBe('Se liberó un cupo: Límites');
    expect(cola.de('correo').some((m) => m.para === b.correo)).toBe(true);
    // Volver a inscribirse lo pone al final de la espera.
    expect(await inscribir(a, id)).toBe('en_espera');
  });

  it('avisa si el estudiante ya tiene otra tutoría a esa hora', async () => {
    const otroTutor = await persona(app, { materias: ['FING-02003'] });
    const inicio = new Date(Date.now() + 50 * 86_400_000).toISOString();
    const [una, dos] = [await publicar({ inicio, titulo: 'Primera' }), await publicar({ inicio, titulo: 'Segunda' }, otroTutor)];
    const e = await persona(app);
    await inscribir(e, una.id);
    const r = await e.pedir<{ error: { mensaje: string } }>('POST', `/tutorias/${dos.id}/inscripcion`);
    expect(r.datos.error.mensaje).toBe('A esa hora ya estás inscrito en "Primera".');
  });

  it('avisa a los inscritos si cambia la hora, y sube el cupo a quienes esperan', async () => {
    const { id } = await publicar({ cupo: 1 });
    const [a, b] = [await persona(app), await persona(app)];
    await inscribir(a, id);
    await inscribir(b, id);
    const cambio = { materia_id: calculo, titulo: 'Límites', inicio: new Date(Date.now() + 60 * 86_400_000).toISOString(), minutos: 90, cupo: 5, lugar: 'Aula 3' };
    expect((await b.pedir('PUT', `/tutorias/${id}`, cambio)).estado).toBe(403);
    expect((await tutor.pedir('PUT', `/tutorias/${id}`, cambio)).estado).toBe(204);
    expect((await avisosDe(a))[0]!).toMatchObject({ titulo: 'Cambió la tutoría "Límites"', cuerpo: expect.stringContaining('en Aula 3') });
    expect((await b.pedir('GET', `/tutorias/${id}`)).datos).toMatchObject({ mi_estado: 'inscrito', inscritos: 2 });
  });

  it('cancela la serie desde una sesión en adelante y dice el motivo', async () => {
    const { datos } = await publicar({ semanas: 3, inicio: new Date(Date.now() + 70 * 86_400_000).toISOString() });
    const e = await persona(app);
    await inscribir(e, datos.ids[2]!);
    expect((await tutor.pedir('POST', `/tutorias/${datos.ids[1]}/cancelacion`, { motivo: 'Tengo un viaje', siguientes: true })).estado).toBe(204);
    const estados = await bd.filas<{ estado: string }>(sql`SELECT estado FROM tutorias WHERE id = ANY(${datos.ids}::uuid[]) ORDER BY inicio`);
    expect(estados.map((x) => x.estado)).toEqual(['programada', 'cancelada', 'cancelada']);
    expect((await avisosDe(e))[0]!.cuerpo).toContain('Motivo: Tengo un viaje');
  });
});

it('una solicitud llega a los tutores de la materia y queda atendida al abrir la sesión', async () => {
  const e = await persona(app);
  const { datos } = await e.pedir<{ id: string; tutores: number }>('POST', '/solicitudes-tutoria', { materia_id: calculo, detalle: 'No entiendo los límites laterales', disponibilidad: 'martes en la tarde' });
  expect(datos.tutores).toBeGreaterThan(0);
  const { solicitudes } = (await tutor.pedir<{ solicitudes: { id: string }[] }>('GET', '/solicitudes-tutoria?vista=atender')).datos;
  expect(solicitudes.map((s) => s.id)).toContain(datos.id);
  const nueva = await publicar({ solicitud_id: datos.id, titulo: 'Límites laterales', inicio: new Date(Date.now() + 90 * 86_400_000).toISOString() });
  expect((await e.pedir<{ solicitudes: object[] }>('GET', '/solicitudes-tutoria')).datos.solicitudes[0]).toMatchObject({ estado: 'atendida', tutoria_id: nueva.id });
  expect((await avisosDe(e))[0]!.titulo).toBe('Tomás Prueba abrió la tutoría que pediste');
});

describe('asistencia presencial con código o QR', () => {
  const secreto = async (id: string) => (await bd.fila<{ s: string }>(sql`SELECT secreto_asistencia AS s FROM tutorias WHERE id = ${id}`))!.s;

  it('el tutor proyecta un código que el estudiante escribe o escanea', async () => {
    const tutor = await tutorNuevo();
    const { id } = await publicar({ cupo: 5 }, tutor);
    const [a, b, sinInscribir] = [await persona(app), await persona(app), await persona(app)];
    await inscribir(a, id);
    await inscribir(b, id);
    expect((await tutor.pedir('GET', `/tutorias/${id}/codigo`)).datos).toMatchObject({ disponible: false });
    await comenzoHace(id, 5);
    const { codigo, url } = (await tutor.pedir<{ codigo: string; url: string }>('GET', `/tutorias/${id}/codigo`)).datos;
    expect(url).toBe(`http://localhost:3100/asistencia/${id}?c=${codigo}`);
    expect((await a.pedir('GET', `/tutorias/${id}/codigo`)).estado).toBe(403);

    expect((await a.pedir('POST', '/asistencias', { codigo, tutoria_id: id })).datos).toMatchObject({ titulo: 'Límites', ya_registrada: false });
    expect((await a.pedir('POST', '/asistencias', { codigo, tutoria_id: id })).datos).toMatchObject({ ya_registrada: true });
    expect((await b.pedir('POST', '/asistencias', { codigo })).datos).toMatchObject({ tutoria_id: id });
    // Quien llega sin inscribirse queda inscrito si hay cupo.
    expect((await sinInscribir.pedir('POST', '/asistencias', { codigo })).estado).toBe(200);
    const metodos = await bd.filas<{ metodo: string }>(sql`SELECT metodo FROM inscripciones WHERE tutoria_id = ${id} ORDER BY metodo`);
    expect(metodos.map((m) => m.metodo)).toEqual(['qr', 'codigo', 'codigo']);
  });

  it('rechaza un código inventado, vencido o fuera de horario', async () => {
    const { id } = await publicar({}, await tutorNuevo());
    const e = await persona(app);
    await inscribir(e, id);
    await comenzoHace(id, 10);
    const vencido = codigoActual(await secreto(id), Date.now() - 5 * 60_000).codigo;
    expect((await e.pedir<{ error: { codigo: string } }>('POST', '/asistencias', { codigo: vencido, tutoria_id: id })).datos.error.codigo).toBe('codigo_incorrecto');
    await comenzoHace(id, 180);
    const vigente = codigoActual(await secreto(id)).codigo;
    expect((await e.pedir<{ error: { codigo: string } }>('POST', '/asistencias', { codigo: vigente, tutoria_id: id })).datos.error.codigo).toBe('fuera_de_horario');
  });

  it('el tutor corrige a mano, también por correo', async () => {
    const tutor = await tutorNuevo();
    const { id } = await publicar({}, tutor);
    const e = await persona(app);
    expect((await tutor.pedir('PUT', `/tutorias/${id}/asistencias`, { correo: e.correo, asistio: true })).estado).toBe(409);
    await comenzoHace(id, 30);
    expect((await tutor.pedir('PUT', `/tutorias/${id}/asistencias`, { correo: e.correo, asistio: true })).estado).toBe(200);
    expect((await e.pedir<{ mi_asistencia: string }>('GET', `/tutorias/${id}`)).datos.mi_asistencia).toBeTruthy();
    await tutor.pedir('PUT', `/tutorias/${id}/asistencias`, { usuario_id: e.id, asistio: false });
    expect((await e.pedir<{ mi_asistencia: null }>('GET', `/tutorias/${id}`)).datos.mi_asistencia).toBeNull();
  });
});

describe('al terminar', () => {
  it('cierra las sesiones pasadas, pide valoración a quien fue y ofrece alternativas a quien faltó', async () => {
    const tutor = await tutorNuevo();
    const { id } = await publicar({ titulo: 'Derivadas' }, tutor);
    const [fue, falto] = [await persona(app), await persona(app)];
    await inscribir(fue, id);
    await inscribir(falto, id);
    expect((await fue.pedir('PUT', `/tutorias/${id}/valoracion`, { puntaje: 5 })).estado).toBe(409);
    await comenzoHace(id, 45);
    await tutor.pedir('PUT', `/tutorias/${id}/asistencias`, { usuario_id: fue.id, asistio: true });
    await comenzoHace(id, 100);
    await mantener();
    expect((await fue.pedir<{ estado: string }>('GET', `/tutorias/${id}`)).datos.estado).toBe('finalizada');
    expect((await avisosDe(fue))[0]!.titulo).toBe('¿Cómo te fue en "Derivadas"?');
    expect((await avisosDe(falto))[0]!.titulo).toBe('Te perdiste "Derivadas"');
    expect((await fue.pedir('PUT', `/tutorias/${id}/valoracion`, { puntaje: 5 })).estado).toBe(204);
    expect((await falto.pedir('PUT', `/tutorias/${id}/valoracion`, { puntaje: 1 })).estado).toBe(409);

    const video = await videoListo(tutor, { codigo: 'FING-02003', titulo: 'Qué es la derivada' });
    const { datos } = await falto.pedir<{ videos: { id: string }[]; tutorias: unknown[] }>('GET', `/tutorias/${id}/alternativas`);
    expect(datos.videos.map((v) => v.id)).toContain(video);
    expect(datos.tutorias.length).toBeGreaterThan(0);
  });

  it('si no se pudo dar por un corte de luz, el tutor lo explica después y no cuenta como falta', async () => {
    const tutor = await tutorNuevo();
    const [perdida, dada] = [(await publicar({ titulo: 'Sin luz' }, tutor)).id, (await publicar({ titulo: 'Con luz' }, await tutorNuevo())).id];
    const e = await persona(app);
    await inscribir(e, perdida);
    await comenzoHace(perdida, 100);
    await mantener();
    expect((await e.pedir<{ estado: string }>('GET', `/tutorias/${perdida}`)).datos.estado).toBe('finalizada');
    expect((await tutor.pedir('POST', `/tutorias/${perdida}/cancelacion`, { motivo: 'Se fue la luz en todo el sector' })).estado).toBe(204);
    expect((await e.pedir('GET', `/tutorias/${perdida}`)).datos).toMatchObject({ estado: 'cancelada', motivo_cancelacion: 'Se fue la luz en todo el sector' });
    expect((await avisosDe(e))[0]!.titulo).toBe('Se canceló "Sin luz"');

    // Si alguien asistió, la sesión se dio y ya no se puede cancelar.
    const admin = await persona(app, { rol: 'administrador' });
    await inscribir(e, dada);
    await comenzoHace(dada, 45);
    await admin.pedir('PUT', `/tutorias/${dada}/asistencias`, { usuario_id: e.id, asistio: true });
    await comenzoHace(dada, 100);
    await mantener();
    expect((await admin.pedir('POST', `/tutorias/${dada}/cancelacion`, { motivo: 'Se fue la luz' })).estado).toBe(409);
  });

  it('recuerda la tutoría una hora antes, una sola vez', async () => {
    const { id } = await publicar({ titulo: 'Continuidad' }, await tutorNuevo());
    const e = await persona(app);
    await inscribir(e, id);
    await comenzoHace(id, -40);
    await mantener();
    await mantener();
    expect((await avisosDe(e)).filter((a) => a.titulo === 'Tu tutoría empieza pronto: Continuidad')).toHaveLength(1);
  });
});

describe('reportes', () => {
  it('cuenta asistencia y demanda por materia y horario, y señala quién dejó de asistir', async () => {
    const admin = await persona(app, { rol: 'administrador' });
    const t = await persona(app, { materias: ['FING-02009'], nombre: 'Lía' });
    const logica = await materia('FING-02009');
    const [constante, deserta] = [await persona(app, { nombre: 'Constante' }), await persona(app, { nombre: 'Deserta' })];
    // Tres miércoles a las 14:00 de Caracas. "Deserta" solo va al primero.
    for (const [i, dia] of ['2026-11-04', '2026-11-11', '2026-11-18'].entries()) {
      const { id } = (await bd.fila<{ id: string }>(sql`
        INSERT INTO tutorias (tutor_id, materia_id, modalidad, titulo, inicio, fin, cupo, lugar, estado, secreto_asistencia)
        VALUES (${t.id}, ${logica}, 'presencial', 'Lógica', ${`${dia}T14:00:00-04:00`}, ${`${dia}T15:00:00-04:00`}, 10, 'A1', 'finalizada', 's') RETURNING id`))!;
      await bd.ejecutar(sql`INSERT INTO inscripciones (tutoria_id, estudiante_id, asistencia_en, metodo) VALUES (${id}, ${constante.id}, now(), 'qr')`);
      await bd.ejecutar(sql`
        INSERT INTO inscripciones (tutoria_id, estudiante_id, asistencia_en, metodo) VALUES (${id}, ${deserta.id}, ${i === 0 ? new Date() : null}, ${i === 0 ? 'qr' : null})`);
    }
    const consulta = '?desde=2026-11-01&hasta=2026-11-30';
    type Reporte = { por_materia: object[]; por_horario: object[]; dejaron_de_asistir: { nombre: string; faltas: number }[] };
    const { datos } = await admin.pedir<Reporte>('GET', `/reportes/asistencia${consulta}`);
    expect(datos.por_materia).toEqual([expect.objectContaining({ materia: 'Lógica', sesiones: 3, inscritos: 6, esperados: 6, asistentes: 4 })]);
    expect(datos.por_horario).toEqual([expect.objectContaining({ dia: 3, hora: 14, sesiones: 3, demanda: 6, asistentes: 4 })]);
    expect(datos.dejaron_de_asistir).toEqual([expect.objectContaining({ nombre: 'Deserta', faltas: 2, asistencias: 1 })]);

    // Cada tutor ve solo sus sesiones, y un estudiante ninguna.
    expect((await tutor.pedir<Reporte>('GET', `/reportes/asistencia${consulta}`)).datos.por_materia).toEqual([]);
    expect((await constante.pedir('GET', `/reportes/asistencia${consulta}`)).estado).toBe(403);
    const csv = await admin.pedir('GET', `/reportes/asistencia.csv${consulta}`);
    expect(csv.texto.split('\r\n')).toHaveLength(8);
    expect(csv.texto).toContain('2026-11-04;14:00;FING-02009;Lógica');
  });

  it('cuenta una tutoría en cuanto el tutor la cierra, aunque sea antes de la hora', async () => {
    const t = await tutorNuevo();
    const { id } = await publicar({ titulo: 'Sesión corta' }, t);
    const [fue, falto] = [await persona(app), await persona(app)];
    for (const e of [fue, falto]) await inscribir(e, id);
    await comenzoHace(id, 10);
    await bd.ejecutar(sql`UPDATE inscripciones SET asistencia_en = now(), metodo = 'qr' WHERE tutoria_id = ${id} AND estudiante_id = ${fue.id}`);
    const esperados = async () => (await t.pedir<{ por_materia: { esperados: number; asistentes: number }[] }>('GET', '/reportes/asistencia?desde=2020-01-01&hasta=2099-12-31')).datos.por_materia[0];
    expect(await esperados()).toMatchObject({ esperados: 0 });
    expect((await t.pedir('POST', `/tutorias/${id}/finalizacion`)).estado).toBe(204);
    expect(await esperados()).toMatchObject({ esperados: 2, asistentes: 1 });
  });
});
