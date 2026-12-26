import { createServer } from 'node:http';
import { SIN_RESPALDO } from '../src/modulos/asistente/instrucciones.js';

/**
 * Imita a Ollama para probar el recorrido completo del asistente sin descargar un modelo:
 *   npm run modelo-de-prueba
 * y, en otra ventana, el sistema con ASISTENTE_PROVEEDOR=abierto. Sus respuestas están escritas aquí, así que no sirve para medir aciertos.
 */
const PUERTO = 11435;
const CONDICIONAL =
  'Una condicional $p \\to q$ solo es falsa cuando $p$ es verdadera y $q$ es falsa [1]. En los otros tres casos es verdadera:\n\n| $p$ | $q$ | $p \\to q$ |\n|---|---|---|\n| V | V | V |\n| V | F | F |\n| F | V | V |\n| F | F | V |';
const CADENA =
  "Primero identifica la función de afuera y la de adentro. Deriva la de afuera sin tocar la de adentro y multiplica por la derivada de la de adentro [1]:\n\n$$h'(x) = f'(g(x)) \\cdot g'(x)$$\n\n¿Cuál es la función de adentro en tu ejercicio?";

function responder(mensaje: string): string {
  const entre = (etiqueta: string) => new RegExp(`<${etiqueta}>(.*)</${etiqueta}>`, 's').exec(mensaje)?.[1]?.toLowerCase() ?? '';
  const palabras = entre('pregunta').match(/\p{L}{6,}/gu) ?? [];
  // Como pide la instrucción: si los fragmentos no tratan de lo que se pregunta, no responde.
  if (!palabras.some((p) => entre('fragmentos').includes(p.slice(0, 6)))) return SIN_RESPALDO;
  return /condicional|proposici|verdad/.test(entre('pregunta')) ? CONDICIONAL : CADENA;
}

createServer(async (peticion, respuesta) => {
  let cuerpo = '';
  for await (const trozo of peticion) cuerpo += trozo;
  const texto = responder((JSON.parse(cuerpo || '{}') as { messages?: { content: string }[] }).messages?.at(-1)?.content ?? '');
  respuesta.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const trozo of texto.match(/.{1,12}/gs)!) {
    respuesta.write(`data: ${JSON.stringify({ choices: [{ delta: { content: trozo } }] })}\n\n`);
    await new Promise((r) => setTimeout(r, 25));
  }
  respuesta.end(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1800, completion_tokens: 160 } })}\n\ndata: [DONE]\n\n`);
}).listen(PUERTO, '127.0.0.1', () => console.log(`Modelo de prueba en http://127.0.0.1:${PUERTO}/v1`));
