import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { App } from '../../src/app.js';
import { bd, sql } from '../../src/comun/bd.js';
import { iniciar, materia, persona, type Persona, tema, videoListo } from '../apoyo.js';

let app: App;
let autor: Persona;
beforeAll(async () => {
  app = await iniciar();
  autor = await persona(app);
});
type Lista = { contenido: { id: string; titulo: string; nivel: number; razon: string }[]; tutorias: { titulo: string }[] };

describe('recomendaciones por reglas', () => {
  it('ordena por tema y materia, después prelaciones, valoración y fecha', async () => {
    const integral = 'FING-02004'; // prelación: Cálculo Diferencial (FING-02003)
    const v = {
      viejoBueno: await videoListo(autor, { codigo: integral, titulo: 'Bueno y viejo', hace: 300, votos: [5, 5, 5, 5, 5, 5] }),
      sinVotosNuevo: await videoListo(autor, { codigo: integral, titulo: 'Sin votos, nuevo', hace: 1 }),
      sinVotosViejo: await videoListo(autor, { codigo: integral, titulo: 'Sin votos, viejo', hace: 200 }),
      delTema: await videoListo(autor, { codigo: integral, tema: 'Integración por partes', titulo: 'Del tema', hace: 400, votos: [1] }),
      previo: await videoListo(autor, { codigo: 'FING-02003', titulo: 'Previo', hace: 2, votos: [5, 5, 5, 5, 5, 5, 5, 5] }),
      ajeno: await videoListo(autor, { codigo: 'FING-02008', titulo: 'Ajeno' }),
    };
    const e = await persona(app);
    const plan = { materias: [await materia(integral)], temas: [await tema(integral, 'Integración por partes'), await tema('FING-02008', 'Ciclos')] };
    expect((await e.pedir('PUT', '/planificacion/2027-1', plan)).estado).toBe(204);
    // El tema de otra materia se descarta.
    expect((await e.pedir('GET', '/planificacion/2027-1')).datos).toMatchObject({ materias: plan.materias, temas: [plan.temas[0]] });

    const leer = async () => (await e.pedir<Lista>('GET', '/planificacion/2027-1/recomendaciones')).datos.contenido;
    let lista = await leer();
    expect(lista.map((x) => x.id)).toEqual([v.delTema, v.viejoBueno, v.sinVotosNuevo, v.sinVotosViejo, v.previo]);
    expect(lista.map((x) => x.nivel)).toEqual([1, 2, 2, 2, 3]);
    expect(lista[0]!.razon).toBe('Trata el tema Integración por partes, que elegiste');
    expect(lista[4]!.razon).toBe('Cálculo Diferencial es prelación de Cálculo Integral y no la tienes aprobada');
    expect(lista.map((x) => x.id)).not.toContain(v.ajeno);

    await e.pedir('PUT', '/perfil/materias-aprobadas', { materias: [await materia('FING-02003')] });
    lista = await leer();
    expect(lista[4]).toMatchObject({ nivel: 4, razon: 'Repaso de Cálculo Diferencial, prelación de Cálculo Integral' });
  });

  it('un solo voto de 5 no supera a muchos votos altos', async () => {
    const uno = await videoListo(autor, { codigo: 'FING-02015', titulo: 'Un voto', hace: 1, votos: [5] });
    const muchos = await videoListo(autor, { codigo: 'FING-02015', titulo: 'Muchos votos', hace: 9, votos: Array(20).fill(5).concat([4, 4]) });
    const e = await persona(app);
    await e.pedir('PUT', '/planificacion/2027-1', { materias: [await materia('FING-02015')] });
    const { contenido } = (await e.pedir<Lista>('GET', '/planificacion/2027-1/recomendaciones')).datos;
    expect(contenido.filter((x) => x.nivel === 2).map((x) => x.id)).toEqual([muchos, uno]);
  });

  it('incluye las tutorías próximas de las materias elegidas', async () => {
    const tutor = await persona(app, { materias: ['FING-02009'] });
    const logica = await materia('FING-02009');
    await tutor.pedir('POST', '/tutorias', { modalidad: 'en_linea', materia_id: logica, titulo: 'Tablas de verdad', inicio: new Date(Date.now() + 9e7).toISOString(), minutos: 60, cupo: 5 });
    const e = await persona(app);
    await e.pedir('PUT', '/planificacion/2027-1', { materias: [logica] });
    expect((await e.pedir<Lista>('GET', '/planificacion/2027-1/recomendaciones')).datos.tutorias.map((t) => t.titulo)).toEqual(['Tablas de verdad']);
  });

  it('sin materias elegidas no recomienda nada', async () => {
    expect((await (await persona(app)).pedir<Lista>('GET', '/planificacion/2027-2/recomendaciones')).datos).toEqual({ antes: { semestre: null, materias: [] }, contenido: [], tutorias: [] });
  });

  it('lo que ya aprobó sale como repaso, aunque siga en el plan', async () => {
    const video = await videoListo(autor, { codigo: 'INFO-02000', titulo: 'Grafos' });
    const e = await persona(app);
    const discretas = await materia('INFO-02000');
    await e.pedir('PUT', '/planificacion/2027-1', { materias: [discretas] });
    await e.pedir('PUT', '/perfil/materias-aprobadas', { materias: [discretas] });
    expect((await e.pedir<Lista>('GET', '/planificacion/2027-1/recomendaciones')).datos.contenido).toMatchObject([{ id: video, nivel: 4, razon: 'Repaso de Matemáticas Discretas, que ya aprobaste' }]);
  });
});

describe('qué ver antes de empezar', () => {
  type Antes = { antes: { semestre: number | null; materias: { nombre: string; videos: { titulo: string }[] }[] } };
  const antes = async (p: Persona) => {
    const { datos } = await p.pedir<Antes>('GET', '/planificacion/2027-1/recomendaciones');
    return { semestre: datos.antes.semestre, materias: datos.antes.materias.map((m) => [m.nombre, m.videos.map((v) => v.titulo)]) };
  };

  it('trae los introductorios de cada materia; si no hay, los de su primer tema', async () => {
    await videoListo(autor, { codigo: 'FING-02005', titulo: 'Bienvenida a Vectorial', introductorio: true });
    await videoListo(autor, { codigo: 'FING-02005', titulo: 'Un ejercicio', votos: [5, 5, 5] });
    await videoListo(autor, { codigo: 'FING-02001', tema: 'Sistemas de ecuaciones lineales', titulo: 'Primer tema' });
    await videoListo(autor, { codigo: 'FING-02001', tema: 'Determinantes', titulo: 'Tercer tema' });
    const p = await persona(app);
    await p.pedir('PUT', '/planificacion/2027-1', { materias: [await materia('FING-02005'), await materia('FING-02001'), await materia('INFO-02028')] });
    expect(await antes(p)).toEqual({ semestre: null, materias: [['Álgebra Lineal', ['Primer tema']], ['Cálculo Vectorial', ['Bienvenida a Vectorial']], ['Computación en la Nube', []]] });
  });

  it('si ya aprobó todo el plan, usa las materias de su semestre', async () => {
    const p = await persona(app, { semestre: 4 });
    const lineal = await materia('FING-02001');
    await p.pedir('PUT', '/planificacion/2027-1', { materias: [lineal] });
    await p.pedir('PUT', '/perfil/materias-aprobadas', { materias: [lineal] });
    const { semestre, materias } = await antes(p);
    expect(semestre).toBe(4);
    expect(materias).toHaveLength(7);
    expect(materias).toContainEqual(['Cálculo Vectorial', ['Bienvenida a Vectorial']]);
  });

  it('el autor marca y desmarca un video como introductorio', async () => {
    const id = await videoListo(autor, { codigo: 'INFO-02029', titulo: 'Arquitecturas' });
    const datos = { titulo: 'Arquitecturas', materia_id: await materia('INFO-02029') };
    const marcado = async () => (await autor.pedir<{ introductorio: boolean }>('GET', `/videos/${id}`)).datos.introductorio;
    await autor.pedir('PATCH', `/videos/${id}`, { ...datos, introductorio: true });
    expect(await marcado()).toBe(true);
    await autor.pedir('PATCH', `/videos/${id}`, datos); // sin decirlo, no cambia
    expect(await marcado()).toBe(true);
    await autor.pedir('PATCH', `/videos/${id}`, { ...datos, introductorio: false });
    expect(await marcado()).toBe(false);
  });
});

describe('administración', () => {
  it('la encuesta SUS se responde solo cuando está abierta y calcula el promedio', async () => {
    const [admin, a, b] = [await persona(app, { rol: 'administrador' }), await persona(app), await persona(app)];
    const responder = (p: Persona, respuestas: number[]) => p.pedir('PUT', '/encuesta', { respuestas, comentario: 'Bien' });
    expect((await responder(a, Array(10).fill(3))).estado).toBe(409);
    await admin.pedir('PATCH', '/admin/parametros', { encuesta_sus_abierta: true });
    await responder(a, [5, 1, 5, 1, 5, 1, 5, 1, 5, 1]);
    await responder(b, Array(10).fill(3));
    expect((await responder(admin, Array(10).fill(5))).estado).toBe(400);
    const { datos } = await admin.pedir<{ respuestas: number; promedio: number; afirmaciones: { promedio: number }[] }>('GET', '/admin/encuesta');
    expect(datos).toMatchObject({ respuestas: 2, promedio: 75 });
    expect(datos.afirmaciones.map((x) => x.promedio)).toEqual([4, 2, 4, 2, 4, 2, 4, 2, 4, 2]);
    expect((await admin.pedir('GET', '/admin/encuesta.csv')).texto.split('\r\n')[1]).toBe('1;estudiante;5;1;5;1;5;1;5;1;5;1;100;Bien');
  });

  it('deduce del uso qué tareas de la prueba piloto completó cada estudiante', async () => {
    const [admin, tutor, e] = [await persona(app, { rol: 'administrador' }), await persona(app, { materias: ['FING-02003'] }), await persona(app)];
    type Tareas = { estudiantes: Record<string, unknown>[] };
    const tareas = async () => (await admin.pedir<Tareas>('GET', '/admin/tareas')).datos.estudiantes.find((x) => x.id === e.id);
    expect(await tareas()).toMatchObject({ buscar_video: false, tutoria_en_linea: false, tutoria_presencial: false, asistente: false });

    await e.pedir('GET', '/videos?buscar=derivadas');
    const { datos } = await tutor.pedir<{ id: string }>('POST', '/tutorias', {
      modalidad: 'presencial', materia_id: await materia('FING-02003'), titulo: 'Práctica', inicio: new Date(Date.now() + 86_400_000).toISOString(), minutos: 60, cupo: 5, lugar: 'Aula 1',
    });
    await e.pedir('POST', `/tutorias/${datos.id}/inscripcion`);
    // El registro de uso se escribe sin hacer esperar la respuesta.
    await vi.waitFor(async () => expect(await tareas()).toMatchObject({ buscar_video: true, tutoria_en_linea: false, tutoria_presencial: true, asistente: false }));
    expect((await e.pedir('GET', '/admin/tareas')).estado).toBe(403);
  });

  it('cuenta una visita por persona y día, aunque la página pida varias cosas a la vez', async () => {
    const e = await persona(app);
    const visitas = async () => (await bd.fila<{ n: number }>(sql`SELECT count(*) AS n FROM eventos_uso WHERE usuario_id = ${e.id} AND tipo = 'visita'`))!.n;
    await Promise.all(['/videos', '/tutorias', '/notificaciones'].map((ruta) => e.pedir('GET', ruta)));
    await bd.ejecutar(sql`UPDATE usuarios SET ultimo_acceso_en = now() - interval '1 day' WHERE id = ${e.id}`);
    await e.pedir('GET', '/notificaciones');
    await vi.waitFor(async () => expect(await visitas()).toBeGreaterThan(1));
    expect(await visitas()).toBe(2);
  });

  it('el resumen y los registros de uso cuadran con lo que pasó', async () => {
    const admin = await persona(app, { rol: 'administrador' });
    const { datos } = await admin.pedir<{ cifras: { videos: number }; semanas: { videos_vistos: number }[] }>('GET', '/admin/resumen');
    const { n } = (await bd.fila<{ n: number }>(sql`SELECT count(*) AS n FROM videos WHERE estado = 'publicado'`))!;
    expect(datos.cifras.videos).toBe(n);
    expect(datos.semanas).toHaveLength(12);
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Caracas' });
    const uso = await admin.pedir<{ tipos: { tipo: string; eventos: number }[] }>('GET', `/admin/uso?desde=${hoy}&hasta=${hoy}`);
    expect(uso.datos.tipos.find((t) => t.tipo === 'encuesta_respondida')!.eventos).toBe(2);
    expect((await admin.pedir('GET', `/admin/uso.csv?desde=${hoy}&hasta=${hoy}`)).texto).toContain('plan_guardado');
  });
});
