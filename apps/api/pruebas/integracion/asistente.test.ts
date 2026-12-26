import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from '../../src/app.js';
import { bd, json, sql } from '../../src/comun/bd.js';
import { configurarServicios } from '../../src/comun/servicios.js';
import { evaluarAsistente, rondaFallida } from '../../src/modulos/asistente/evaluacion.js';
import { ProveedorNoDisponible, type ProveedorLenguaje, RespuestaRechazada } from '../../src/modulos/asistente/lenguaje.js';
import { indexarVideo } from '../../src/modulos/videos/proceso.js';
import { cola, iniciar, lenguaje, materia, persona, type Persona, videoListo } from '../apoyo.js';

let app: App;
let tutor: Persona;
let video: string;
let calculo: number;

// Con los vectores de prueba, repetir casi las mismas palabras del video garantiza una similitud alta.
const PREGUNTA = 'derivar función compuesta: derivar función externa, multiplicar derivada interna';
const TEXTO = 'Derivar función compuesta: derivar función externa, multiplicar derivada interna.';

beforeAll(async () => {
  app = await iniciar();
  calculo = await materia('FING-02003');
  tutor = await persona(app, { materias: ['FING-02003'], nombre: 'Marta' });
  video = await videoListo(tutor, { codigo: 'FING-02003', titulo: 'Función compuesta' });
  await bd.ejecutar(sql`INSERT INTO transcripciones (video_id, modelo, segmentos) VALUES (${video}, 'prueba', ${json([{ inicio: 125, fin: 170, texto: TEXTO }])}::jsonb)`);
  await indexarVideo({ videoId: video });
});
beforeEach(() => {
  configurarServicios({ lenguaje });
  lenguaje.recibidas = [];
  lenguaje.respuesta = 'Fíjate en la función de afuera y en la de adentro [1].';
});

interface Fin {
  tipo: string;
  texto: string;
  fuentes: { n: number; contenido_id: string; inicio_s: number }[];
  conversacion_id: string | null;
  restantes: number;
}
async function preguntar(quien: Persona, cuerpo: object) {
  const r = await quien.pedir('POST', '/asistente/preguntas', { pregunta: PREGUNTA, ...cuerpo });
  const bloques = r.estado === 200 ? r.texto.split('\n\n').filter(Boolean) : []; // los errores llegan como JSON normal
  const eventos = bloques.map((b) => ({ evento: /event: (.*)/.exec(b)![1], datos: JSON.parse(/data: (.*)/.exec(b)![1]!) }));
  return { ...r, trozos: eventos.filter((e) => e.evento === 'texto').map((e) => e.datos.trozo).join(''), fin: eventos.find((e) => e.evento === 'fin')?.datos as Fin };
}

describe('respuestas con respaldo', () => {
  it('responde por partes y enlaza el video en el minuto exacto', async () => {
    const e = await persona(app);
    const { fin, trozos, encabezados } = await preguntar(e, {});
    expect(encabezados['content-type']).toContain('text/event-stream');
    expect(trozos).toBe(lenguaje.respuesta);
    expect(fin).toMatchObject({ tipo: 'respuesta', restantes: 29, conversacion_id: null });
    expect(fin.fuentes).toEqual([expect.objectContaining({ n: 1, contenido_id: video, inicio_s: 125 })]);
    const enviado = lenguaje.recibidas[0]!;
    expect(enviado.instrucciones).toContain('no des la solución ni el resultado final');
    expect(enviado.turnos.at(-1)!.contenido).toContain('<modo>pista</modo>');
  });

  it('empieza con una pista y amplía solo si se le pide', async () => {
    const e = await persona(app);
    await preguntar(e, { modo: 'ampliar', historial: [{ rol: 'estudiante', contenido: PREGUNTA }, { rol: 'asistente', contenido: 'Una pista' }] });
    expect(lenguaje.recibidas[0]!.turnos).toHaveLength(3);
    expect(lenguaje.recibidas[0]!.turnos.at(-1)!.contenido).toContain('<modo>ampliar</modo>');
  });

  it('si no hay contenido relacionado lo dice, sin consultar al modelo', async () => {
    const { fin } = await preguntar(await persona(app), { pregunta: 'historia medieval europea siglo catorce' });
    expect(fin).toMatchObject({ tipo: 'sin_resultados', fuentes: [] });
    expect(fin.texto).toContain('prefiero no inventar');
    expect(lenguaje.recibidas).toEqual([]);
  });

  it('si el modelo no encuentra respaldo en los fragmentos, no muestra la marca interna', async () => {
    lenguaje.respuesta = 'SIN_RESPALDO';
    const { fin, trozos } = await preguntar(await persona(app), {});
    expect(trozos).toBe('');
    expect(fin.tipo).toBe('sin_resultados');
  });

  it('busca solo en la materia elegida', async () => {
    const { fin } = await preguntar(await persona(app), { materia_id: await materia('FING-02008') });
    expect(fin.tipo).toBe('sin_resultados');
  });

  it('si el modelo falla o no está configurado, muestra los pasajes encontrados', async () => {
    lenguaje.respuesta = new ProveedorNoDisponible('sin conexión');
    const sinConexion = await preguntar(await persona(app), {});
    expect(sinConexion.fin).toMatchObject({ tipo: 'fragmentos', fuentes: [{ contenido_id: video }] });
    lenguaje.respuesta = new RespuestaRechazada();
    expect((await preguntar(await persona(app), {})).fin.texto).toContain('No puedo ayudarte con esa pregunta');
    configurarServicios({ lenguaje: null });
    expect((await preguntar(await persona(app), {})).fin.tipo).toBe('fragmentos');
  });
});

describe('preguntas de seguimiento', () => {
  const historial = [{ rol: 'estudiante', contenido: PREGUNTA }, { rol: 'asistente', contenido: 'Usa la regla de la cadena.' }];

  it('una que no se entiende sola se busca junto con la anterior', async () => {
    const { fin } = await preguntar(await persona(app), { pregunta: '¿y si es negativa?', historial });
    expect(fin).toMatchObject({ tipo: 'respuesta', fuentes: [{ contenido_id: video }] });
  });

  it('sin modelo, una pregunta de otro tema no arrastra los pasajes de la anterior', async () => {
    configurarServicios({ lenguaje: null });
    const { fin } = await preguntar(await persona(app), { pregunta: '¿Cómo se prepara una torta?', historial });
    expect(fin).toMatchObject({ tipo: 'sin_resultados', fuentes: [] });
  });
});

describe('privacidad y límites', () => {
  it('guarda la conversación solo con permiso, y cada quien ve las suyas', async () => {
    const [e, curioso] = [await persona(app), await persona(app)];
    expect((await preguntar(e, {})).fin.conversacion_id).toBeNull();
    await e.pedir('PUT', '/perfil/consentimiento', { guardar: true });
    const { conversacion_id } = (await preguntar(e, {})).fin;
    await preguntar(e, { conversacion_id, modo: 'ampliar' });
    const { datos } = await e.pedir<{ mensajes: { rol: string; contenido: string }[] }>('GET', `/asistente/conversaciones/${conversacion_id}`);
    expect(datos.mensajes.map((m) => m.rol)).toEqual(['estudiante', 'asistente', 'estudiante', 'asistente']);
    expect(datos.mensajes[2]!.contenido).toBe('Explícame más');
    expect((await curioso.pedir('GET', `/asistente/conversaciones/${conversacion_id}`)).estado).toBe(404);
    // Aunque mande el id de otra persona, no escribe en su conversación.
    await curioso.pedir('PUT', '/perfil/consentimiento', { guardar: true });
    expect((await preguntar(curioso, { conversacion_id })).fin.conversacion_id).not.toBe(conversacion_id);
  });

  it('aplica el límite diario que fija la administración', async () => {
    const [admin, e] = [await persona(app, { rol: 'administrador' }), await persona(app)];
    await admin.pedir('PATCH', '/admin/parametros', { preguntas_diarias: 2 });
    expect((await preguntar(e, {})).fin.restantes).toBe(1);
    expect((await preguntar(e, {})).fin.restantes).toBe(0);
    expect((await preguntar(e, {})).estado).toBe(429);
    await admin.pedir('PATCH', '/admin/parametros', { preguntas_diarias: 30 });
  });

  it('detener una respuesta a la mitad también cuenta para el límite', async () => {
    const e = await persona(app);
    const escribiendo: ProveedorLenguaje = {
      nombre: 'anthropic',
      modelo: 'prueba',
      generar: ({ alEscribir, senal }) =>
        new Promise((_, fallar) => {
          alEscribir?.('Primero fíjate en');
          senal!.addEventListener('abort', () => fallar(new Error('detenida')));
        }),
    };
    configurarServicios({ lenguaje: escribiendo });
    const url = await app.listen({ port: 0, host: '127.0.0.1' });
    const control = new AbortController();
    const r = await fetch(`${url}/api/asistente/preguntas`, { method: 'POST', headers: { cookie: e.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ pregunta: PREGUNTA }), signal: control.signal });
    await r.body!.getReader().read();
    control.abort();
    await vi.waitFor(async () => expect(await bd.filas(sql`SELECT tipo FROM uso_asistente WHERE usuario_id = ${e.id}`)).toEqual([{ tipo: 'interrumpida' }]));
    expect((await e.pedir<{ restantes: number }>('GET', '/asistente')).datos.restantes).toBe(29);
  });

  it('el registro de uso guarda tiempo y costo, pero no el texto', async () => {
    const e = await persona(app);
    await preguntar(e, { materia_id: calculo });
    const [fila] = await bd.filas<Record<string, unknown>>(sql`SELECT * FROM uso_asistente WHERE usuario_id = ${e.id}`);
    expect(fila).toMatchObject({ modelo: 'claude-opus-5-6', tokens_entrada: 1000, costo_usd: 0.006, tipo: 'respuesta' });
    expect(JSON.stringify(fila)).not.toContain('compuesta');
  });
});

it('un estudiante reporta una respuesta y un tutor de la materia la corrige', async () => {
  const [e, ajeno] = [await persona(app), await persona(app, { materias: ['FING-02001'] })];
  const { fin } = await preguntar(e, {});
  const { datos } = await e.pedir<{ id: number }>('POST', '/asistente/reportes', { pregunta: PREGUNTA, respuesta: fin.texto, fuentes: fin.fuentes, motivo: 'Falta un paso' });
  type Reportes = { reportes: { id: number; motivo: string }[] };
  expect((await ajeno.pedir<Reportes>('GET', '/asistente/reportes')).datos.reportes).toEqual([]);
  expect((await tutor.pedir<Reportes>('GET', '/asistente/reportes')).datos.reportes[0]).toMatchObject({ id: datos.id, motivo: 'Falta un paso' });
  const dictaminar = (quien: Persona, cuerpo: object) => quien.pedir('POST', `/asistente/reportes/${datos.id}/dictamen`, cuerpo);
  expect((await dictaminar(ajeno, { dictamen: 'correcta' })).estado).toBe(409);
  expect((await dictaminar(tutor, { dictamen: 'incompleta' })).estado).toBe(400);
  expect((await dictaminar(tutor, { dictamen: 'incompleta', correccion: 'Falta multiplicar por la derivada interna.' })).estado).toBe(204);
  const avisos = (await e.pedir<{ notificaciones: { titulo: string; cuerpo: string }[] }>('GET', '/notificaciones')).datos.notificaciones;
  expect(avisos[0]).toMatchObject({ titulo: 'Un tutor revisó tu reporte: la respuesta estaba incompleta', cuerpo: expect.stringContaining('Falta multiplicar') });
});

it('los tutores califican las conversaciones guardadas de su materia sin saber de quién son', async () => {
  type Guardadas = { respuestas: { id: number; pregunta: string; materia: string }[]; totales: { calificadas: number; correctas: number } };
  const [conPermiso, sinPermiso, ajeno] = [await persona(app, { nombre: 'Zoraida' }), await persona(app), await persona(app, { materias: ['FING-02001'] })];
  const revisor = await persona(app, { materias: ['FING-02003'] });
  const antes = (await revisor.pedir<Guardadas>('GET', '/asistente/guardadas')).datos.respuestas.length;
  await preguntar(sinPermiso, {});
  await conPermiso.pedir('PUT', '/perfil/consentimiento', { guardar: true });
  const { conversacion_id } = (await preguntar(conPermiso, {})).fin;
  await preguntar(conPermiso, { conversacion_id, modo: 'ampliar' });

  const lista = await revisor.pedir<Guardadas>('GET', '/asistente/guardadas');
  expect(lista.datos.respuestas).toHaveLength(antes + 2);
  // Al ampliar se muestra la pregunta original, no «Explícame más».
  expect(lista.datos.respuestas.slice(0, 2).map((r) => r.pregunta)).toEqual([PREGUNTA, PREGUNTA]);
  expect(lista.datos.respuestas[0]!.materia).toBe('Cálculo Diferencial');
  expect(lista.texto).not.toContain('Zoraida');
  expect(lista.texto).not.toContain(conPermiso.id);
  expect((await ajeno.pedir<Guardadas>('GET', '/asistente/guardadas')).datos.respuestas).toEqual([]);

  const { id } = lista.datos.respuestas[0]!;
  expect((await ajeno.pedir('PUT', `/asistente/guardadas/${id}`, { calificacion: 'correcta' })).estado).toBe(404);
  expect((await conPermiso.pedir('GET', '/asistente/guardadas')).estado).toBe(403);
  const { totales } = lista.datos;
  expect((await revisor.pedir('PUT', `/asistente/guardadas/${id}`, { calificacion: 'correcta' })).estado).toBe(204);
  const despues = (await revisor.pedir<Guardadas>('GET', '/asistente/guardadas?estado=revisadas')).datos;
  expect(despues.respuestas[0]!.id).toBe(id);
  expect(despues.totales).toMatchObject({ calificadas: totales.calificadas + 1, correctas: totales.correctas + 1 });

  // Al retirar el permiso se borran, también para quien revisa.
  await conPermiso.pedir('PUT', '/perfil/consentimiento', { guardar: false });
  expect((await revisor.pedir<Guardadas>('GET', '/asistente/guardadas')).datos.respuestas).toHaveLength(antes);
});

it('evalúa el conjunto de preguntas y calcula la exactitud con las calificaciones de los tutores', async () => {
  const admin = await persona(app, { rol: 'administrador' });
  for (const pregunta of [PREGUNTA, 'derivar función externa y multiplicar derivada interna compuesta', 'capital de un país lejano desconocido']) {
    expect((await tutor.pedir('POST', '/evaluacion/preguntas', { materia_id: calculo, pregunta, respuesta_esperada: 'Regla de la cadena' })).estado).toBe(201);
  }
  expect((await (await persona(app)).pedir('GET', '/evaluacion/preguntas')).estado).toBe(403);
  expect((await tutor.pedir('POST', '/evaluacion/rondas', { proveedor: 'anthropic' })).estado).toBe(403);
  const { datos } = await admin.pedir<{ id: number }>('POST', '/evaluacion/rondas', { proveedor: 'anthropic' });
  expect(cola.de('evaluar-asistente')).toEqual([{ rondaId: datos.id }]);

  // La ronda se simula con resultados fijos: el modelo real no se llama desde las pruebas.
  const preguntas = await bd.filas<{ id: number }>(sql`SELECT id FROM preguntas_evaluacion ORDER BY id`);
  for (const [i, p] of preguntas.entries()) {
    await bd.ejecutar(sql`INSERT INTO resultados_evaluacion (ronda_id, pregunta_id, respuesta, tipo, milisegundos, costo_usd) VALUES (${datos.id}, ${p.id}, 'r', 'respuesta', ${1000 + i * 1000}, 0.01)`);
  }
  await bd.ejecutar(sql`UPDATE rondas_evaluacion SET terminada_en = now() WHERE id = ${datos.id}`);
  type Ronda = { resultados: { id: number }[] };
  const { resultados } = (await tutor.pedir<Ronda>('GET', `/evaluacion/rondas/${datos.id}`)).datos;
  for (const [i, c] of (['correcta', 'correcta', 'incorrecta'] as const).entries()) await tutor.pedir('PUT', `/evaluacion/resultados/${resultados[i]!.id}`, { calificacion: c });
  const { rondas } = (await admin.pedir<{ rondas: object[] }>('GET', '/evaluacion/rondas')).datos;
  expect(rondas[0]).toMatchObject({ total: 3, calificadas: 3, correctas: 2, incorrectas: 1, milisegundos: 2000, costo_usd: 0.03 });
});

it('una ronda sin modelo disponible termina con una explicación, no con datos falsos', async () => {
  const { id } = (await bd.fila<{ id: number }>(sql`INSERT INTO rondas_evaluacion (proveedor, modelo, total) VALUES ('abierto', 'x', 1) RETURNING id`))!;
  const leer = () =>
    bd.fila(sql`SELECT error, terminada_en IS NOT NULL AS terminada, (SELECT count(*) FROM resultados_evaluacion WHERE ronda_id = ${id}) AS n FROM rondas_evaluacion WHERE id = ${id}`);
  const error = 'El modelo no está disponible. Revisa la configuración del asistente en el servidor.';
  lenguaje.respuesta = new ProveedorNoDisponible('sin conexión');
  await expect(evaluarAsistente({ rondaId: id }, () => lenguaje)).rejects.toThrow(error); // la cola lo va a repetir
  expect(await leer()).toEqual({ error, terminada: false, n: 0 });
  await rondaFallida({ rondaId: id });
  expect(await leer()).toEqual({ error, terminada: true, n: 0 });
});

it('una ronda interrumpida sigue con las preguntas que faltan, sin repetir las que ya respondió', async () => {
  const preguntas = await bd.filas<{ id: number }>(sql`SELECT id FROM preguntas_evaluacion WHERE activa ORDER BY id`);
  const { id } = (await bd.fila<{ id: number }>(sql`INSERT INTO rondas_evaluacion (proveedor, modelo, total, error) VALUES ('abierto', 'x', ${preguntas.length}, 'Se cortó la conexión') RETURNING id`))!;
  await bd.ejecutar(sql`INSERT INTO resultados_evaluacion (ronda_id, pregunta_id, respuesta, tipo, milisegundos, costo_usd) VALUES (${id}, ${preguntas[0]!.id}, 'La de antes del corte', 'respuesta', 900, 0)`);
  await evaluarAsistente({ rondaId: id }, () => lenguaje);
  const respuestas = await bd.filas<{ respuesta: string }>(sql`SELECT respuesta FROM resultados_evaluacion WHERE ronda_id = ${id} ORDER BY pregunta_id`);
  expect(respuestas).toHaveLength(preguntas.length);
  expect(respuestas[0]!.respuesta).toBe('La de antes del corte');
  expect(await bd.fila(sql`SELECT error, terminada_en IS NOT NULL AS terminada FROM rondas_evaluacion WHERE id = ${id}`)).toEqual({ error: null, terminada: true });
});
