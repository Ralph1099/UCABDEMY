import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProveedorAnthropic, ProveedorNoDisponible, RespuestaRechazada, type Turno } from '../../src/modulos/asistente/lenguaje.js';

/** Un servidor local que imita la API de Claude: comprueba qué se le envía y cómo se lee lo que contesta, sin credencial ni costo. */
let recibido: { ruta: string; cabeceras: IncomingHttpHeaders; cuerpo: Record<string, unknown> };
let contestar: (respuesta: ServerResponse) => void;
const servidor = createServer(async (peticion, respuesta) => {
  let cuerpo = '';
  for await (const trozo of peticion) cuerpo += trozo;
  recibido = { ruta: peticion.url!, cabeceras: peticion.headers, cuerpo: JSON.parse(cuerpo) };
  contestar(respuesta);
});

const conTexto = (modelo: string, trozos: string[], cierre = 'end_turn') => (respuesta: ServerResponse) => {
  const eventos = [
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: modelo, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 2000, output_tokens: 1 } } },
    // Antes del texto llega el bloque de razonamiento, vacío.
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'firma' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    ...trozos.map((text) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } })),
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: cierre, stop_sequence: null }, usage: { output_tokens: 300 } },
    { type: 'message_stop' },
  ];
  respuesta.writeHead(200, { 'content-type': 'text/event-stream' });
  respuesta.end(eventos.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
};
const conError = (estado: number, type: string, message: string) => (respuesta: ServerResponse) => {
  respuesta.writeHead(estado, { 'content-type': 'application/json', 'x-should-retry': 'false' });
  respuesta.end(JSON.stringify({ type: 'error', error: { type, message } }));
};

beforeAll(async () => {
  await new Promise<void>((listo) => servidor.listen(0, '127.0.0.1', listo));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.ANTHROPIC_API_KEY = 'clave-de-prueba';
});
afterAll(() => {
  servidor.close();
});

const turnos: Turno[] = [
  { rol: 'estudiante', contenido: '¿Qué es un límite?' },
  { rol: 'asistente', contenido: 'Mira el video [1].' },
  { rol: 'estudiante', contenido: '¿Y si da 0/0?' },
];
const preguntar = (alEscribir?: (trozo: string) => void) => new ProveedorAnthropic('claude-opus-5-6').generar({ instrucciones: 'Guía por pasos.', turnos, alEscribir });

describe('API de Claude', () => {
  it('envía las instrucciones y la conversación, y entrega el texto a medida que llega', async () => {
    contestar = conTexto('claude-opus-5-6', ['Factoriza ', 'y cancela [1].']);
    const trozos: string[] = [];
    const { texto, uso } = await preguntar((t) => trozos.push(t));

    expect(recibido.ruta).toBe('/v1/messages');
    expect(recibido.cabeceras['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(recibido.cuerpo).toMatchObject({
      model: 'claude-opus-5-6',
      stream: true,
      system: 'Guía por pasos.',
      fallbacks: 'default',
      messages: [
        { role: 'user', content: '¿Qué es un límite?' },
        { role: 'assistant', content: 'Mira el video [1].' },
        { role: 'user', content: '¿Y si da 0/0?' },
      ],
    });
    expect(trozos).toEqual(['Factoriza ', 'y cancela [1].']);
    expect(texto).toBe('Factoriza y cancela [1].');
    expect(uso).toEqual({ modelo: 'claude-opus-5-6', entrada: 2000, salida: 300, costo_usd: 0.014 });
  });

  it('si respondió el modelo de respaldo, anota ese modelo y su precio', async () => {
    contestar = conTexto('claude-opus-4-8', ['Factoriza.']);
    expect((await preguntar()).uso).toMatchObject({ modelo: 'claude-opus-4-8', costo_usd: 0.0175 });
  });

  it('distingue un rechazo del modelo de una falla del servicio', async () => {
    contestar = conTexto('claude-opus-5-6', [], 'refusal');
    await expect(preguntar()).rejects.toBeInstanceOf(RespuestaRechazada);
  });

  it.each([
    ['credencial inválida', conError(401, 'authentication_error', 'invalid x-api-key'), 'La credencial de la API de Claude no es válida.'],
    ['límite de uso', conError(429, 'rate_limit_error', 'slow down'), 'La API de Claude alcanzó su límite de uso.'],
    ['sin saldo', conError(400, 'invalid_request_error', 'Your credit balance is too low'), 'Your credit balance is too low'],
    ['sin conexión', (respuesta: ServerResponse) => void respuesta.destroy(), 'No hay conexión con la API de Claude.'],
  ])('explica por qué no pudo usarse: %s', async (_caso, respuesta, motivo) => {
    contestar = respuesta;
    const error = await preguntar().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProveedorNoDisponible);
    expect((error as Error).message).toContain(motivo);
  });
});
