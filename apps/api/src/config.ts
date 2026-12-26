import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** Raíz del repositorio. */
export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const archivoEnv = path.join(RAIZ, '.env');
if (existsSync(archivoEnv)) process.loadEnvFile(archivoEnv);

const lista = z
  .string()
  .default('')
  .transform((texto) => texto.split(',').map((t) => t.trim()).filter(Boolean));

const opcional = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : undefined));

const esquema = z.object({
  ENTORNO: z.enum(['desarrollo', 'prueba', 'produccion']).default('desarrollo'),
  PUERTO_API: z.coerce.number().int().default(4000),
  URL_WEB: z.string().default('http://localhost:3100').transform((u) => u.replace(/\/+$/, '')),
  ORIGENES_PERMITIDOS: lista,
  DOMINIOS_CORREO: z
    .string()
    .default('est.ucab.edu.ve,ucab.edu.ve')
    .transform((t) => t.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean)),

  DATABASE_URL: z.string().default('postgres://ucabdemy:ucabdemy@127.0.0.1:5433/ucabdemy'),

  S3_URL: opcional,
  S3_REGION: z.string().default('us-east-1'),
  S3_CONTENEDOR: z.string().default('ucabdemy'),
  S3_CLAVE_ACCESO: z.string().default('ucabdemy'),
  S3_CLAVE_SECRETA: z.string().default('ucabdemy-local'),
  /** Si se activa, el navegador descarga los videos directo del almacenamiento con un enlace firmado. */
  S3_ENLACES_DIRECTOS: z.stringbool().default(false),

  CORREO_SERVIDOR: z.string().default('127.0.0.1'),
  CORREO_PUERTO: z.coerce.number().int().default(1025),
  CORREO_USUARIO: opcional,
  CORREO_CLAVE: opcional,
  CORREO_REMITENTE: z.string().default('UCABDEMY <no-responder@ucabdemy.local>'),

  TURN_URLS: lista,
  TURN_SECRETO: z.string().default('turn-secreto-local'),
  STUN_URLS: lista,

  ASISTENTE_PROVEEDOR: z.enum(['anthropic', 'abierto', 'ninguno']).default('ninguno'),
  ANTHROPIC_MODELO: z.string().default('claude-opus-5-6'),
  ANTHROPIC_ESFUERZO: z.enum(['low', 'medium', 'high']).default('low'),
  /** Servidor compatible con /v1/chat/completions: Ollama, vLLM, LM Studio u otro servicio de modelos abiertos. */
  ABIERTO_URL: z.string().default('http://127.0.0.1:11435/v1').transform((u) => u.replace(/\/+$/, '')),
  ABIERTO_MODELO: z.string().default('qwen3:4b'),
  ABIERTO_CLAVE: opcional,
  /** Los modelos que razonan antes de responder tardan mucho sin GPU. Vacío: no se envía este dato. */
  ABIERTO_ESFUERZO: z.string().default('none'),
  /** Precio en USD por millón de tokens, para calcular el costo de modelos que no están en la tabla de lenguaje.ts. */
  PRECIO_ENTRADA_USD: z.coerce.number().min(0).optional(),
  PRECIO_SALIDA_USD: z.coerce.number().min(0).optional(),

  MODELO_VECTORES: z.string().default('Xenova/multilingual-e5-small'),
  MODELO_WHISPER: z.string().default('onnx-community/whisper-small'),
  CARPETA_MODELOS: z.string().default(path.join(RAIZ, 'apps/api/modelos')),
  CARPETA_TEMPORAL: z.string().default(path.join(RAIZ, 'apps/api/temporal')),

  MAX_MB_VIDEO: z.coerce.number().default(1024),
  MAX_MINUTOS_VIDEO: z.coerce.number().default(90),
  MAX_MB_MATERIAL: z.coerce.number().default(30),
});

const resultado = esquema.safeParse(process.env);
if (!resultado.success) {
  const errores = resultado.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`La configuración del archivo .env no es válida:\n${errores}`);
}

export const config = resultado.data;
export const enProduccion = config.ENTORNO === 'produccion';
export const enPrueba = config.ENTORNO === 'prueba';

/** Venezuela no cambia de hora: todo el sistema trabaja con esta zona. */
export const ZONA_HORARIA = 'America/Caracas';
