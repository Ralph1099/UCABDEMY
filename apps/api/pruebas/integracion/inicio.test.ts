import { beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../../src/app.js';
import { bd, sql } from '../../src/comun/bd.js';
import { materiasDelMomento } from '../../src/modulos/planificacion/cursando.js';
import { iniciar, materia, persona, type Persona, videoListo } from '../apoyo.js';

let app: App;
let autor: Persona;
beforeAll(async () => {
  app = await iniciar();
  autor = await persona(app);
});
const DICIEMBRE = new Date(2026, 11, 24);
const AGOSTO = new Date(2027, 7, 15);
const momento = async (p: Persona, semestre: number | null, hoy = DICIEMBRE) => {
  const { id } = (await bd.fila<{ id: number }>(sql`SELECT id FROM carreras WHERE plan = 'Plan 2023'`))!;
  return materiasDelMomento({ id: p.id, carrera_id: id, semestre }, hoy);
};
const nombres = (m: { materias: { nombre: string }[] }) => m.materias.map((x) => x.nombre);
const aprobarSemestre = async (p: Persona, semestre: number, menos = '') => {
  const ids = await bd.filas<{ id: number }>(sql`SELECT m.id FROM carrera_materias c JOIN materias m ON m.id = c.materia_id JOIN carreras k ON k.id = c.carrera_id WHERE k.plan = 'Plan 2023' AND c.semestre = ${semestre} AND m.codigo <> ${menos}`);
  expect((await p.pedir('PUT', '/perfil/materias-aprobadas', { materias: ids.map((x) => x.id) })).estado).toBe(200);
};

describe('avance de semestre', () => {
  const semestreDe = async (p: Persona) => (await p.pedir<{ usuario: { semestre: number } }>('GET', '/sesion')).datos.usuario.semestre;

  it('pasa solo al siguiente al aprobar todas las del suyo, y no antes', async () => {
    const p = await persona(app);
    await aprobarSemestre(p, 2, 'FING-02003');
    expect(await semestreDe(p)).toBe(2);
    await aprobarSemestre(p, 2);
    expect(await semestreDe(p)).toBe(3);
  });

  it('vuelve al semestre que deja de estar completo', async () => {
    const p = await persona(app);
    await aprobarSemestre(p, 2);
    expect(await semestreDe(p)).toBe(3);
    await aprobarSemestre(p, 2, 'FING-02003');
    expect(await semestreDe(p)).toBe(2);
  });

  it('no baja a quien avanzó con una pendiente ni a quien no registró las anteriores', async () => {
    const p = await persona(app);
    await aprobarSemestre(p, 2, 'FING-02003');
    await p.pedir('PATCH', '/perfil', { semestre: 5 });
    await aprobarSemestre(p, 4, 'FING-02005');
    expect(await semestreDe(p)).toBe(5);
    await p.pedir('PUT', '/perfil/materias-aprobadas', { materias: [] });
    expect(await semestreDe(p)).toBe(5);
  });

  it('salta los que ya tiene completos y al terminar la malla se queda en el último', async () => {
    const p = await persona(app);
    const de = (hasta: number) => bd.filas<{ id: number }>(sql`SELECT c.materia_id AS id FROM carrera_materias c JOIN carreras k ON k.id = c.carrera_id WHERE k.plan = 'Plan 2023' AND c.semestre <= ${hasta}`);
    const aprobar = async (hasta: number) => (await p.pedir('PUT', '/perfil/materias-aprobadas', { materias: (await de(hasta)).map((x) => x.id) })).datos;
    expect(await aprobar(4)).toEqual({ semestre: 5 });
    expect(await aprobar(8)).toEqual({ semestre: 5 });
    await p.pedir('PATCH', '/perfil', { semestre: 8 });
    expect(await aprobar(8)).toEqual({ semestre: 8 });
  });
});

describe('materias del inicio', () => {
  it('son las del semestre que cursa, sin las que ya aprobó', async () => {
    const p = await persona(app);
    await aprobarSemestre(p, 2, 'FING-02003');
    expect(await momento(p, 2)).toMatchObject({ momento: 'cursando', semestre: 2, periodo: 'octubre 2026-febrero 2027', materias: [{ nombre: 'Cálculo Diferencial' }] });
  });

  it('pasan a ser las del siguiente al aprobar todo el semestre', async () => {
    const p = await persona(app);
    await aprobarSemestre(p, 2);
    const m = await momento(p, 2);
    expect(m).toMatchObject({ momento: 'siguiente', semestre: 3, periodo: 'marzo-julio 2027' });
    expect(nombres(m)).toContain('Cálculo Integral');
    expect(nombres(m)).toHaveLength(7);
  });

  it('en vacaciones son las de su semestre o las que planificó para el período que viene', async () => {
    const p = await persona(app);
    expect(await momento(p, 2, AGOSTO)).toMatchObject({ momento: 'cursando', semestre: 2 });
    await p.pedir('PUT', '/planificacion/2027-2', { materias: [await materia('FING-02004')] });
    expect(await momento(p, 2, AGOSTO)).toMatchObject({ momento: 'siguiente', semestre: null, periodo: 'octubre 2027-febrero 2028', materias: [{ nombre: 'Cálculo Integral' }] });
  });

  it('lo planificado para el período manda sobre la malla', async () => {
    const p = await persona(app);
    await p.pedir('PUT', '/planificacion/2026-2', { materias: [await materia('FING-02009')] });
    await p.pedir('PUT', '/planificacion/2027-1', { materias: [await materia('INFO-02000')] });
    expect(await momento(p, 2)).toMatchObject({ momento: 'cursando', semestre: null, materias: [{ nombre: 'Lógica' }] });
    await p.pedir('PUT', '/perfil/materias-aprobadas', { materias: [await materia('FING-02009')] });
    expect(await momento(p, 2)).toMatchObject({ momento: 'siguiente', semestre: null, materias: [{ nombre: 'Matemáticas Discretas' }] });
  });

  it('avisa cuando falta el semestre y cuando ya no queda ninguno', async () => {
    const p = await persona(app);
    expect(await momento(p, null)).toMatchObject({ momento: 'sin_semestre', materias: [] });
    await aprobarSemestre(p, 8);
    expect(await momento(p, 8)).toMatchObject({ momento: 'completo', materias: [] });
  });
});

it('los videos del inicio son solo de esas materias, alternados y con los vistos al final', async () => {
  const p = await persona(app);
  const calculo = await materia('FING-02003');
  await p.pedir('PUT', '/perfil/materias-aprobadas', { materias: [] });
  const v = {
    mejor: await videoListo(autor, { codigo: 'FING-02003', titulo: 'El mejor', votos: [5, 5, 5, 5, 5, 5] }),
    visto: await videoListo(autor, { codigo: 'FING-02003', titulo: 'Ya visto', votos: [5, 5, 5, 5, 5, 5, 5, 5] }),
    segundo: await videoListo(autor, { codigo: 'FING-02003', titulo: 'Segundo', votos: [4, 4, 4, 4, 4, 4] }),
    lineal: await videoListo(autor, { codigo: 'FING-02001', titulo: 'De otra materia', votos: [1] }),
    ajeno: await videoListo(autor, { codigo: 'FING-02004', titulo: 'De otro semestre', votos: [5, 5, 5] }),
  };
  await bd.ejecutar(sql`INSERT INTO visualizaciones (video_id, usuario_id, ultimo_segundo, completado) VALUES (${v.visto}, ${p.id}, 60, true)`);
  // El plan de los dos períodos fija las materias: la prueba da lo mismo en cualquier fecha.
  const { proximosPeriodos, periodoActual } = await import('../../src/modulos/planificacion/periodos.js');
  for (const periodo of [periodoActual()?.id, proximosPeriodos()[0]!.id]) if (periodo) await p.pedir('PUT', `/planificacion/${periodo}`, { materias: [calculo, await materia('FING-02001')] });
  const { datos } = await p.pedir<{ videos: { id: string }[] }>('GET', '/videos/mis-materias');
  expect(datos.videos.map((x) => x.id)).toEqual([v.mejor, v.lineal, v.segundo, v.visto]);
  expect(datos.videos.map((x) => x.id)).not.toContain(v.ajeno);
});
