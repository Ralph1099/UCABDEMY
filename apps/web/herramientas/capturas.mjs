import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

/**
 * Hace las capturas del manual de usuario. Necesita el sistema encendido y los datos de ejemplo recién cargados:
 *   npm run bd:demo -- --rehacer       y esperar a que los videos queden transcritos
 *   npm run capturas                   todas
 *   npm run capturas -- sala inicio    solo esas
 */
const BASE = process.env.URL_WEB || 'http://localhost:3100';
const DESTINO = path.join(import.meta.dirname, '../../../docs/imagenes');
const TELEFONO = { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

const navegador = await chromium.launch({
  channel: process.env.NAVEGADOR || 'chrome',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});

/** Cada cuenta entra una sola vez, porque el sistema limita los intentos seguidos. */
const sesiones = new Map();
async function contextoDe(cuenta, opciones) {
  const contexto = await navegador.newContext({ viewport: { width: 1280, height: 800 }, locale: 'es-VE', timezoneId: 'America/Caracas', permissions: ['camera', 'microphone'], reducedMotion: 'reduce', ...opciones });
  if (!cuenta) return contexto;
  if (!sesiones.has(cuenta)) {
    sesiones.set(cuenta, (async () => {
      const r = await contexto.request.post(`${BASE}/api/sesion`, { data: { correo: `${cuenta}@demo.test`, clave: 'demo-2026' } });
      if (!r.ok()) throw new Error(`No se pudo entrar como ${cuenta}: ${await r.text()}`);
      return contexto.cookies();
    })());
  }
  await contexto.addCookies(await sesiones.get(cuenta));
  return contexto;
}

/** Abre una página con la sesión de esa cuenta de ejemplo. Con `alto` cambia el alto de la ventana. */
async function abrir(cuenta, ruta, { alto, telefono = false } = {}) {
  const contexto = await contextoDe(cuenta, telefono ? TELEFONO : alto ? { viewport: { width: 1280, height: alto } } : {});
  const pagina = await contexto.newPage();
  await pagina.goto(BASE + ruta, { waitUntil: 'networkidle' });
  return pagina;
}
const datos = async (pagina, ruta) => (await pagina.request.get(`${BASE}/api${ruta}`)).json();

async function buscarVideo(pagina, titulo) {
  return (await datos(pagina, '/videos')).videos.find((v) => v.titulo.startsWith(titulo)).id;
}
async function buscarTutoria(pagina, titulo) {
  return (await datos(pagina, '/tutorias')).tutorias.find((t) => t.titulo === titulo).id;
}

/** Entra a la sala de ejemplo sin cámara. */
async function entrarALaSala(cuenta, opciones) {
  const pagina = await abrir(cuenta, '/tutorias', opciones);
  await pagina.goto(`${BASE}/sala/${await buscarTutoria(pagina, 'Dudas de la regla de la cadena')}`);
  await pagina.getByRole('button', { name: 'Entrar a la sala' }).click();
  await pagina.locator('canvas.excalidraw__canvas.interactive').waitFor({ timeout: 40_000 });
  await pagina.waitForTimeout(1500);
  return pagina;
}

const CAPTURAS = {
  'crear-cuenta': () => abrir(null, '/registro'),
  inicio: () => abrir('estudiante', '/inicio'),
  'menu-telefono': async () => {
    const p = await abrir('estudiante', '/inicio', { telefono: true });
    await p.getByRole('button', { name: 'Más' }).click();
    return p;
  },
  biblioteca: () => abrir('estudiante', '/biblioteca?buscar=regla+de+la+cadena'),
  video: async () => {
    const p = await abrir('estudiante', '/tutorias', { alto: 900 });
    await p.goto(`${BASE}/videos/${await buscarVideo(p, 'Regla de la cadena')}`, { waitUntil: 'networkidle' });
    await p.waitForFunction(() => document.querySelector('video').readyState === 4);
    await p.waitForTimeout(1000);
    return p;
  },
  subir: async () => {
    const p = await abrir('estudiante2', '/subir', { alto: 940 });
    await p.locator('input[type=file]').setInputFiles(path.join(import.meta.dirname, '../../api/semillas/demo/derivada-por-definicion.mp4'));
    await p.getByText('Archivo recibido').waitFor();
    await p.getByLabel('Título').fill('La derivada por definición, con un ejemplo');
    await p.getByLabel('Materia').selectOption({ label: 'Cálculo Diferencial' });
    return p;
  },
  tutorias: () => abrir('estudiante', '/tutorias', { alto: 900 }),
  tutoria: async () => {
    const p = await abrir('estudiante', '/tutorias', { alto: 560 });
    const { tutorias } = await datos(p, '/tutorias');
    const libre = tutorias.find((t) => t.modalidad === 'presencial' && t.materia === 'Cálculo Diferencial' && !t.mi_estado);
    await p.goto(`${BASE}/tutorias/${libre.id}`, { waitUntil: 'networkidle' });
    return p;
  },
  'pedir-tutoria': () => abrir('estudiante', '/tutorias/pedir', { alto: 900 }),
  sala: async () => {
    const [tutora, estudiante] = await Promise.all([entrarALaSala('tutora'), entrarALaSala('estudiante')]);
    // La sala conserva lo que dejó la vez anterior.
    if (await tutora.getByText('¿De dónde sale el 6x?').count()) return tutora;
    await tutora.getByRole('button', { name: 'Ecuación' }).click();
    await tutora.getByLabel('Ecuación en LaTeX').fill(String.raw`\begin{aligned} h(x) &= (3x^2 + 1)^5 \\ h'(x) &= 5(3x^2 + 1)^4 \cdot 6x \end{aligned}`);
    await tutora.getByRole('button', { name: 'Poner en la pizarra' }).click();
    await tutora.waitForTimeout(1000);
    const teclado = tutora.keyboard;
    const lienzo = await tutora.locator('canvas.excalidraw__canvas.interactive').boundingBox();
    const en = (x, y) => [lienzo.x + x, lienzo.y + y];
    // Un clic en un lugar vacío: suelta la ecuación y deja los atajos del teclado en la pizarra.
    await tutora.mouse.click(...en(300, 620));
    for (const [texto, x, y] of [['la de afuera', 330, 500], ['por la de adentro', 610, 500]]) {
      await teclado.press('t');
      await tutora.mouse.click(...en(x, y));
      await tutora.locator('textarea.excalidraw-wysiwyg').waitFor();
      await teclado.type(texto);
      await teclado.press('Escape');
      await teclado.press('Escape');
    }
    for (const [desde, hasta] of [[[395, 490], [475, 405]], [[690, 490], [615, 405]]]) {
      await teclado.press('a');
      await tutora.mouse.move(...en(...desde));
      await tutora.mouse.down();
      await tutora.mouse.move(...en(...hasta), { steps: 10 });
      await tutora.mouse.up();
      await teclado.press('Escape');
    }
    await tutora.mouse.click(...en(300, 620));
    for (const [quien, mensaje] of [[estudiante, '¿De dónde sale el 6x?'], [tutora, 'Es la derivada de 3x² + 1. Búscala en la pizarra.']]) {
      await quien.getByPlaceholder('Escribe un mensaje').fill(mensaje);
      await quien.getByRole('button', { name: 'Enviar' }).click();
      await tutora.getByText(mensaje).waitFor();
    }
    return tutora;
  },
  codigo: async () => {
    const p = await abrir('tutor', '/tutorias');
    await p.goto(`${BASE}/codigo/${await buscarTutoria(p, 'Taller de arreglos')}`, { waitUntil: 'networkidle' });
    await p.getByAltText('Código QR para registrar la asistencia').waitFor();
    return p;
  },
  'asistencia-telefono': async () => {
    const tutor = await abrir('tutor', '/tutorias');
    const id = await buscarTutoria(tutor, 'Taller de arreglos');
    const { codigo } = await datos(tutor, `/tutorias/${id}/codigo`);
    return abrir('estudiante', `/asistencia/${id}?c=${codigo}`, { telefono: true });
  },
  planificacion: () => abrir('estudiante', '/planificacion', { alto: 900 }),
  asistente: async () => {
    const p = await abrir('estudiante', '/asistente');
    await p.getByRole('button', { name: 'No guardarlas' }).click().catch(() => {});
    await p.getByLabel('Tu pregunta').fill('¿Cómo se deriva una función compuesta?');
    await p.getByRole('button', { name: 'Preguntar' }).click();
    await p.getByText('De dónde salió').waitFor({ timeout: 60_000 });
    return p;
  },
  'publicar-tutoria': async () => {
    const p = await abrir('tutora', '/tutorias/nueva', { alto: 1000 });
    await p.getByText('Presencial', { exact: true }).click();
    await p.getByLabel('Materia').selectOption({ label: 'Cálculo Diferencial' });
    await p.getByLabel('Tema').selectOption({ label: 'Regla de la cadena' });
    await p.getByLabel('Título').fill('Ejercicios de la regla de la cadena');
    await p.getByLabel('Descripción').fill('Resolvemos ocho ejercicios, del más corto al del parcial pasado. Repasa antes las reglas de derivación.');
    await p.getByLabel('Salón o lugar').fill('Aula 1-05');
    await p.getByLabel('Cupos').fill('15');
    return p;
  },
  'tutoria-tutor': async () => {
    const p = await abrir('tutor', '/tutorias', { alto: 900 });
    await p.goto(`${BASE}/tutorias/${await buscarTutoria(p, 'Taller de arreglos')}`, { waitUntil: 'networkidle' });
    return p;
  },
  revision: () => abrir('tutora', '/revision'),
  reportes: () => abrir('tutora', '/reportes', { alto: 1000 }),
  'ser-tutor': () => abrir('estudiante2', '/ser-tutor', { alto: 1000 }),
  recomendacion: async () => {
    // El enlace verdadero solo llega al correo del profesor. Aquí se responde con datos de ejemplo.
    const contexto = await contextoDe(null, { viewport: { width: 1280, height: 720 } });
    const p = await contexto.newPage();
    const motivacion = 'Fui preparador el semestre pasado y veo que muchos llegan sin saber operar matrices.';
    const pedido = { estudiante: 'Diego Bravo', materia: 'Álgebra Lineal', nota: 18, motivacion, profesor_nombre: 'Rosa Méndez', recomendacion: 'pendiente', estado: 'pendiente' };
    await p.route('**/api/recomendaciones/*', (ruta) => ruta.fulfill({ json: pedido }));
    await p.goto(`${BASE}/recomendacion/ejemplo`, { waitUntil: 'networkidle' });
    return p;
  },
  administracion: () => abrir('admin', '/admin', { alto: 900 }),
  'admin-tutores': () => abrir('admin', '/admin/tutores'),
  'admin-contenido': () => abrir('admin', '/admin/contenido'),
  validacion: () => abrir('admin', '/admin/validacion', { alto: 900 }),
};

const pedidas = process.argv.slice(2);
const desconocidas = pedidas.filter((n) => !CAPTURAS[n]);
if (desconocidas.length) throw new Error(`No existe ${desconocidas.join(', ')}. Hay: ${Object.keys(CAPTURAS).join(', ')}`);
await mkdir(DESTINO, { recursive: true });
let fallas = 0;
for (const nombre of pedidas.length ? pedidas : Object.keys(CAPTURAS)) {
  try {
    const pagina = await CAPTURAS[nombre]();
    await pagina.waitForTimeout(400);
    await pagina.screenshot({ path: path.join(DESTINO, `${nombre}.png`) });
    console.log(`${nombre}: lista`);
  } catch (error) {
    fallas++;
    console.error(`${nombre}: ${error.message.split('\n')[0]}`);
  }
  await Promise.all(navegador.contexts().map((c) => c.close()));
}
await navegador.close();
process.exit(fallas ? 1 : 0);
