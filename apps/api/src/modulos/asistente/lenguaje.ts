import Anthropic from '@anthropic-ai/sdk';
import { config } from '../../config.js';

export interface Turno {
  rol: 'estudiante' | 'asistente';
  contenido: string;
}

export interface Uso {
  modelo: string;
  entrada: number;
  salida: number;
  costo_usd: number;
}

export interface Peticion {
  instrucciones: string;
  turnos: Turno[];
  alEscribir?: ((trozo: string) => void) | undefined;
  senal?: AbortSignal | undefined;
}

/** Modelo de lenguaje que redacta las respuestas. Hay dos: la API de Claude y cualquier modelo abierto. */
export interface ProveedorLenguaje {
  readonly nombre: NombreProveedor;
  readonly modelo: string;
  generar(peticion: Peticion): Promise<{ texto: string; uso: Uso }>;
}

export type NombreProveedor = 'anthropic' | 'abierto';

/** El modelo no pudo responder: sin conexión, sin clave o con el límite agotado. */
export class ProveedorNoDisponible extends Error {}
/** El modelo se negó a responder por sus políticas de seguridad. */
export class RespuestaRechazada extends Error {}

const TOKENS_MAXIMOS = 8000;

/** USD por millón de tokens de entrada y de salida. Fuente: precios publicados por Anthropic, diciembre de 2026. */
const PRECIOS: Record<string, [entrada: number, salida: number]> = {
  'claude-fable-5-2': [8, 40],
  'claude-opus-5-6': [4, 20],
  'claude-opus-5-5': [4, 20],
  'claude-opus-5': [5, 25],
  'claude-opus-4-8': [5, 25],
  'claude-sonnet-5-6': [2, 10],
  'claude-sonnet-5-5': [2, 10],
  'claude-sonnet-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};

export function calcularCosto(modelo: string, entrada: number, salida: number): number {
  const [precioEntrada, precioSalida] = PRECIOS[modelo] ?? [config.PRECIO_ENTRADA_USD ?? 0, config.PRECIO_SALIDA_USD ?? 0];
  return (entrada * precioEntrada + salida * precioSalida) / 1_000_000;
}

const aMensajes = (turnos: Turno[]) =>
  turnos.map((t) => ({ role: t.rol === 'estudiante' ? ('user' as const) : ('assistant' as const), content: t.contenido }));

/** API comercial. Toma la credencial de ANTHROPIC_API_KEY o de la sesión abierta con `ant auth login`. */
export class ProveedorAnthropic implements ProveedorLenguaje {
  readonly nombre = 'anthropic';
  private readonly cliente = new Anthropic({ maxRetries: 2, timeout: 120_000 });

  constructor(readonly modelo = config.ANTHROPIC_MODELO) {}

  async generar({ instrucciones, turnos, alEscribir, senal }: Peticion) {
    try {
      const flujo = this.cliente.beta.messages.stream(
        {
          model: this.modelo,
          max_tokens: TOKENS_MAXIMOS,
          system: instrucciones,
          messages: aMensajes(turnos),
          output_config: { effort: config.ANTHROPIC_ESFUERZO },
          // Si un filtro de seguridad rechaza por error una pregunta legítima, la API la repite con otro modelo.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        },
        { signal: senal },
      );
      for await (const evento of flujo) {
        if (evento.type === 'content_block_delta' && evento.delta.type === 'text_delta') alEscribir?.(evento.delta.text);
      }
      const final = await flujo.finalMessage();
      if (final.stop_reason === 'refusal') throw new RespuestaRechazada();
      const texto = final.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
      const { input_tokens: entrada, output_tokens: salida } = final.usage;
      return { texto, uso: { modelo: final.model, entrada, salida, costo_usd: calcularCosto(final.model, entrada, salida) } };
    } catch (error) {
      if (error instanceof RespuestaRechazada || error instanceof Anthropic.APIUserAbortError) throw error;
      if (error instanceof Anthropic.AuthenticationError) throw new ProveedorNoDisponible('La credencial de la API de Claude no es válida.', { cause: error });
      if (error instanceof Anthropic.RateLimitError) throw new ProveedorNoDisponible('La API de Claude alcanzó su límite de uso.', { cause: error });
      if (error instanceof Anthropic.APIConnectionError) throw new ProveedorNoDisponible('No hay conexión con la API de Claude.', { cause: error });
      if (error instanceof Anthropic.APIError) throw new ProveedorNoDisponible(`La API de Claude respondió con un error: ${error.message}`, { cause: error });
      throw new ProveedorNoDisponible(`No se pudo usar la API de Claude: ${(error as Error).message}`, { cause: error });
    }
  }
}

/** Algunos modelos abiertos escriben su razonamiento entre <think> y </think>. No se le muestra al estudiante. */
export class FiltroDeRazonamiento {
  private pendiente = '';
  private dentro = false;

  pasar(trozo: string): string {
    this.pendiente += trozo;
    let salida = '';
    for (;;) {
      const marca = this.dentro ? '</think>' : '<think>';
      const i = this.pendiente.indexOf(marca);
      if (i >= 0) {
        if (!this.dentro) salida += this.pendiente.slice(0, i);
        this.pendiente = this.pendiente.slice(i + marca.length);
        this.dentro = !this.dentro;
        continue;
      }
      // La marca puede llegar partida entre dos trozos: se retiene lo que podría ser su comienzo.
      let cola = Math.min(marca.length - 1, this.pendiente.length);
      while (cola > 0 && !marca.startsWith(this.pendiente.slice(-cola))) cola--;
      if (!this.dentro) salida += this.pendiente.slice(0, this.pendiente.length - cola);
      this.pendiente = this.pendiente.slice(this.pendiente.length - cola);
      return salida;
    }
  }

  terminar(): string {
    return this.dentro ? '' : this.pendiente;
  }
}

/** Modelo abierto detrás de un servidor con /v1/chat/completions, como Ollama o vLLM. */
export class ProveedorAbierto implements ProveedorLenguaje {
  readonly nombre = 'abierto';

  constructor(readonly modelo = config.ABIERTO_MODELO) {}

  async generar({ instrucciones, turnos, alEscribir, senal }: Peticion) {
    let respuesta: Response;
    try {
      respuesta = await fetch(`${config.ABIERTO_URL}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(config.ABIERTO_CLAVE ? { authorization: `Bearer ${config.ABIERTO_CLAVE}` } : {}) },
        body: JSON.stringify({
          model: this.modelo,
          messages: [{ role: 'system', content: instrucciones }, ...aMensajes(turnos)],
          stream: true,
          stream_options: { include_usage: true },
          temperature: 0.2,
          max_tokens: 1500,
          ...(config.ABIERTO_ESFUERZO ? { reasoning_effort: config.ABIERTO_ESFUERZO } : {}),
        }),
        signal: AbortSignal.any([AbortSignal.timeout(300_000), ...(senal ? [senal] : [])]),
      });
    } catch (error) {
      if (senal?.aborted) throw error;
      throw new ProveedorNoDisponible(`No hay conexión con el modelo abierto en ${config.ABIERTO_URL}.`, { cause: error });
    }
    if (!respuesta.ok || !respuesta.body) {
      throw new ProveedorNoDisponible(`El modelo abierto respondió ${respuesta.status}: ${(await respuesta.text()).slice(0, 300)}`);
    }

    const filtro = new FiltroDeRazonamiento();
    let texto = '';
    let uso = { prompt_tokens: 0, completion_tokens: 0 };
    const agregar = (trozo: string) => {
      const limpio = texto ? trozo : trozo.trimStart();
      if (!limpio) return;
      texto += limpio;
      alEscribir?.(limpio);
    };
    let resto = '';
    for await (const trozo of respuesta.body.pipeThrough(new TextDecoderStream())) {
      const lineas = (resto + trozo).split('\n');
      resto = lineas.pop()!;
      for (const linea of lineas) {
        if (!linea.startsWith('data:') || linea.includes('[DONE]')) continue;
        const dato = JSON.parse(linea.slice(5)) as { choices?: { delta?: { content?: string } }[]; usage?: typeof uso };
        if (dato.usage) uso = dato.usage;
        agregar(filtro.pasar(dato.choices?.[0]?.delta?.content ?? ''));
      }
    }
    agregar(filtro.terminar());
    const { prompt_tokens: entrada, completion_tokens: salida } = uso;
    return { texto, uso: { modelo: this.modelo, entrada, salida, costo_usd: calcularCosto(this.modelo, entrada, salida) } };
  }
}

export function crearProveedor(nombre: NombreProveedor | 'ninguno'): ProveedorLenguaje | null {
  if (nombre === 'anthropic') return new ProveedorAnthropic();
  if (nombre === 'abierto') return new ProveedorAbierto();
  return null;
}
