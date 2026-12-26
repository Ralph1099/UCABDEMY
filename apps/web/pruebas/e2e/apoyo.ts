import path from 'node:path';
import { type Browser, type BrowserContext, expect, type Page } from '@playwright/test';

const CLAVE = 'prueba-e2e-2026';
const BUZON = process.env.URL_BUZON || 'http://127.0.0.1:8025';
export const VIDEO = path.join(import.meta.dirname, '../../../api/semillas/demo/tabla-de-la-condicional.mp4');

export interface Persona {
  id: string;
  nombre: string;
  correo: string;
  clave: string;
  contexto: BrowserContext;
  page: Page;
  api: <T = never>(metodo: string, ruta: string, cuerpo?: object) => Promise<T>;
}

/** Correo que la plataforma acepta y que «limpiar.ts» reconoce para borrar la cuenta al terminar. */
export const correoNuevo = (alias: string) => `e2e.${alias.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@est.ucab.edu.ve`;

/** Espera un mensaje en el buzón de prueba y devuelve su texto. */
export async function leerCorreo(para: string, asunto: string): Promise<string> {
  let texto = '';
  await expect(async () => {
    const lista = (await (await fetch(`${BUZON}/api/v1/search?query=${encodeURIComponent(`to:"${para}"`)}`)).json()) as { messages: { ID: string; Subject: string }[] };
    const mensaje = lista.messages.find((m) => m.Subject.includes(asunto));
    expect(mensaje, `correo a ${para} con asunto «${asunto}»`).toBeTruthy();
    texto = ((await (await fetch(`${BUZON}/api/v1/message/${mensaje!.ID}`)).json()) as { Text: string }).Text;
  }).toPass({ timeout: 20_000 });
  return texto;
}
export const codigoDe = async (para: string, asunto: string) => /\b\d{6}\b/.exec(await leerCorreo(para, asunto))![0];

const apiDe =
  (contexto: BrowserContext): Persona['api'] =>
  async (metodo, ruta, cuerpo) => {
    const r = await contexto.request.fetch(`/api${ruta}`, { method: metodo, ...(cuerpo && { data: cuerpo }) });
    const texto = await r.text();
    if (!r.ok()) throw new Error(`${metodo} ${ruta}: ${r.status()} ${texto}`);
    return texto ? JSON.parse(texto) : undefined;
  };

/** Cuenta nueva con la sesión abierta. */
export async function crearCuenta(browser: Browser, nombre: string, opciones: Parameters<Browser['newContext']>[0] = {}): Promise<Persona> {
  const contexto = await browser.newContext(opciones);
  const api = apiDe(contexto);
  const correo = correoNuevo(nombre);
  await api('POST', '/cuentas', { nombre, apellido: 'Prueba', correo, clave: CLAVE, semestre: 2 });
  await api('POST', '/cuentas/verificacion', { correo, codigo: await codigoDe(correo, 'Confirma tu correo') });
  const { usuario } = await api<{ usuario: { id: string } }>('GET', '/sesion');
  return { id: usuario.id, nombre, correo, clave: CLAVE, contexto, page: await contexto.newPage(), api };
}

/** Cada cuenta admite 10 entradas cada cinco minutos: las de demostración entran una vez y luego reutilizan la sesión. */
const sesiones = new Map<string, Awaited<ReturnType<BrowserContext['cookies']>>>();

/** Entra con una cuenta de demostración: admin, tutora, tutor, estudiante… */
export async function entrarComo(browser: Browser, alias: string, opciones: Parameters<Browser['newContext']>[0] = {}): Promise<Persona> {
  const contexto = await browser.newContext(opciones);
  const api = apiDe(contexto);
  const correo = `${alias}@demo.test`;
  const abierta = sesiones.get(alias);
  if (abierta) await contexto.addCookies(abierta);
  else {
    await api('POST', '/sesion', { correo, clave: 'demo-2026' });
    sesiones.set(alias, await contexto.cookies());
  }
  const { usuario } = await api<{ usuario: { id: string; nombre: string } }>('GET', '/sesion');
  return { id: usuario.id, nombre: usuario.nombre, correo, clave: 'demo-2026', contexto, page: await contexto.newPage(), api };
}

/** Respuestas correctas de la inducción: se responde una vez y la corrección las dice. */
export async function respuestasDeInduccion(persona: Persona): Promise<number[]> {
  const { preguntas } = await persona.api<{ preguntas: unknown[] }>('GET', '/ser-tutor/induccion');
  const { correccion } = await persona.api<{ correccion: { correcta: number }[] }>('POST', '/ser-tutor/induccion', { respuestas: preguntas.map(() => 0) });
  return correccion.map((c) => c.correcta);
}

export async function materiaPorNombre(persona: Persona, nombre: string): Promise<number> {
  const { materias } = await persona.api<{ materias: { id: number; nombre: string }[] }>('GET', '/catalogo');
  return materias.find((m) => m.nombre === nombre)!.id;
}

/** Cuenta nueva con la verificación de tutor aprobada para una materia. */
export async function crearTutor(browser: Browser, nombre: string, materia: string, opciones: Parameters<Browser['newContext']>[0] = {}): Promise<Persona> {
  const [persona, admin] = await Promise.all([crearCuenta(browser, nombre, opciones), entrarComo(browser, 'admin')]);
  await persona.api('POST', '/ser-tutor/induccion', { respuestas: await respuestasDeInduccion(persona) });
  await persona.api('POST', '/ser-tutor/solicitudes', {
    materia_id: await materiaPorNombre(persona, materia),
    nota: 19,
    motivacion: 'Prueba automática',
    profesor_nombre: 'Prof. de Prueba',
    profesor_correo: correoNuevo('profesor').replace('est.', ''),
  });
  const { solicitudes } = await admin.api<{ solicitudes: { id: string; correo: string }[] }>('GET', '/admin/solicitudes-tutor?estado=pendiente');
  const { id } = solicitudes.find((s) => s.correo === persona.correo)!;
  await admin.api('POST', `/admin/solicitudes-tutor/${id}/recomendacion`, { comentario: 'Confirmada en persona' });
  await admin.api('POST', `/admin/solicitudes-tutor/${id}/resolucion`, { decision: 'aprobada', motivo: '' });
  await admin.contexto.close();
  return persona;
}

/** Publica por la API una tutoría que empieza ahora mismo. */
export async function publicarTutoria(tutor: Persona, materia: string, datos: { titulo: string; modalidad: 'en_linea' | 'presencial'; cupo?: number }): Promise<string> {
  const { id } = await tutor.api<{ id: string }>('POST', '/tutorias', {
    modalidad: datos.modalidad,
    materia_id: await materiaPorNombre(tutor, materia),
    tema_id: null,
    titulo: datos.titulo,
    descripcion: '',
    inicio: new Date(Date.now() - 60_000).toISOString(),
    minutos: 60,
    cupo: datos.cupo ?? 5,
    lugar: datos.modalidad === 'presencial' ? 'Aula de prueba' : null,
    materiales: [],
    semanas: 1,
    solicitud_id: null,
  });
  return id;
}
