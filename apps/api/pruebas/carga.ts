import { mkdir, writeFile } from 'node:fs/promises';
import { cpus, totalmem } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import autocannon, { type Cliente, type Pedido } from 'autocannon';
import { WebSocket } from 'ws';
import { bd, sql } from '../src/comun/bd.js';
import { cifrarClave, crearToken, hashDe } from '../src/comun/secretos.js';
import { COOKIE } from '../src/comun/sesion.js';
import { config, enProduccion, RAIZ } from '../src/config.js';
import { codigoActual } from '../src/modulos/tutorias-presenciales/codigo.js';

/**
 * Prueba de carga: mide la API que está en marcha con muchas personas a la vez.
 *   npm run prueba:carga                      100 personas, el triple del piloto
 *   npm run prueba:carga -- --personas 200
 *   npm run prueba:carga -- --guardar         además deja el informe en docs/resultados
 * Crea sus propias cuentas y tutorías en la base de datos de .env y las borra al terminar.
 */
const { values: opciones } = parseArgs({
  options: { personas: { type: 'string', default: '100' }, url: { type: 'string', default: `http://127.0.0.1:${config.PUERTO_API}` }, guardar: { type: 'boolean', default: false }, forzar: { type: 'boolean', default: false } },
});
const URL_API = opciones.url;
const CORREOS = 'carga.%@demo.test';
const CLAVE = 'carga-2026';
const CUPO = 40;
const SALAS = 5;
const POR_SALA = 8;
/** Las primeras cuentas llenan las salas y la siguiente dicta la presencial. Las demás se la disputan: hay más personas que cupos. */
const OCUPADAS = SALAS * POR_SALA + 1;
const PERSONAS = Math.max(OCUPADAS + CUPO + 10, Number(opciones.personas));

/** Lo que se considera aceptable, en milisegundos para el 95 % de las peticiones. */
const META = { paginas: 1000, pizarra: 200 };

if (enProduccion && !opciones.forzar) {
  console.error('Esta prueba satura el servidor y crea cuentas. Si de verdad es el momento, agrega --forzar.');
  process.exit(1);
}

interface Fila {
  etapa: string;
  peticiones: number;
  porSegundo: number;
  p50: number;
  p95: number;
  p99: number;
  errores: number;
  /** null: se informa, pero no tiene una meta. */
  cumple: boolean | null;
}
const filas: Fila[] = [];
const avisar = (texto: string) => process.stdout.write(`${texto}\n`);
const cabeceras = (token: string) => ({ cookie: `${COOKIE}=${token}`, 'content-type': 'application/json' });

async function preparar() {
  await limpiar();
  const hash = await cifrarClave(CLAVE);
  const personas = await bd.filas<{ id: string; correo: string }>(sql`
    INSERT INTO usuarios (nombre, apellido, correo, clave_hash, rol, estado)
    SELECT 'Persona', n::text, 'carga.' || n || '@demo.test', ${hash}, 'estudiante', 'activo' FROM generate_series(1, ${PERSONAS}) AS n RETURNING id, correo`);
  const tokens = personas.map(() => crearToken());
  await bd.ejecutar(sql`
    INSERT INTO sesiones (token_hash, usuario_id, expira_en)
    SELECT hash, usuario, now() + interval '1 hour' FROM unnest(${tokens.map(hashDe)}::text[], ${personas.map((p) => p.id)}::uuid[]) AS s (hash, usuario)`);

  const { materia_id: materia } = (await bd.fila<{ materia_id: number }>(sql`SELECT materia_id FROM videos WHERE estado = 'publicado' GROUP BY materia_id ORDER BY count(*) DESC LIMIT 1`)) ?? {};
  if (!materia) throw new Error('No hay videos publicados. Carga los datos de demostración con: npm run bd:demo');
  const secreto = crearToken();
  const crear = async (tutor: string, modalidad: string, cupo: number) =>
    (await bd.fila<{ id: string }>(sql`
      INSERT INTO tutorias (tutor_id, materia_id, modalidad, titulo, inicio, fin, cupo, lugar, secreto_asistencia)
      VALUES (${tutor}, ${materia}, ${modalidad}, 'Prueba de carga', now() + interval '10 minutes', now() + interval '70 minutes', ${cupo}, 'Aula de prueba', ${secreto}) RETURNING id`))!.id;
  // Cada sala tiene su tutor y siete estudiantes.
  const presencial = await crear(personas[OCUPADAS - 1]!.id, 'presencial', CUPO);
  const salas: { id: string; tokens: string[] }[] = [];
  for (let s = 0; s < SALAS; s++) {
    const id = await crear(personas[s]!.id, 'en_linea', POR_SALA);
    const suyos = Array.from({ length: POR_SALA - 1 }, (_, i) => SALAS + s * (POR_SALA - 1) + i);
    await bd.ejecutar(sql`INSERT INTO inscripciones (tutoria_id, estudiante_id) SELECT ${id}, e FROM unnest(${suyos.map((i) => personas[i]!.id)}::uuid[]) AS e`);
    salas.push({ id, tokens: [tokens[s]!, ...suyos.map((i) => tokens[i]!)] });
  }
  const videos = (await bd.filas<{ id: string }>(sql`SELECT id FROM videos WHERE estado = 'publicado' ORDER BY vistas DESC LIMIT 8`)).map((v) => v.id);
  return { personas, tokens, presencial, salas, videos, secreto };
}

async function limpiar() {
  const suyas = sql`SELECT id FROM usuarios WHERE correo LIKE ${CORREOS}`;
  await bd.transaccion(async (tx) => {
    await tx.ejecutar(sql`DELETE FROM eventos_uso WHERE usuario_id IN (${suyas})`);
    await tx.ejecutar(sql`DELETE FROM tutorias WHERE tutor_id IN (${suyas})`);
    await tx.ejecutar(sql`DELETE FROM usuarios WHERE correo LIKE ${CORREOS}`);
  });
}

/** Lanza una etapa: una conexión por persona, cada una con su sesión. */
async function etapa(nombre: string, pedidos: (persona: number) => Pedido[], tokens: string[], limites: { duration?: number; amount?: number; overallRate?: number }, meta: number | null) {
  let persona = 0;
  const tiempos: number[] = [];
  const prueba = autocannon({
    url: URL_API,
    connections: tokens.length,
    timeout: 30,
    ...limites,
    setupClient: (cliente: Cliente) => {
      const n = persona++ % tokens.length;
      cliente.setHeadersAndBody(cabeceras(tokens[n]!));
      cliente.setRequests(pedidos(n).map((p) => ({ ...p, headers: { ...cabeceras(tokens[n]!), ...p.headers } })));
    },
  });
  prueba.on('response', (_cliente, _estado, _bytes, tiempo) => tiempos.push(tiempo));
  const r = await prueba;
  anotar(nombre, { ...resumir(tiempos), peticiones: tiempos.length, porSegundo: tiempos.length / r.duration, errores: r.errors + r.timeouts + r.non2xx }, meta);
}

function anotar(etapa: string, datos: Omit<Fila, 'etapa' | 'cumple'>, meta: number | null) {
  const fila = { etapa, ...datos, cumple: meta === null ? null : datos.errores === 0 && datos.p95 <= meta };
  filas.push(fila);
  avisar(`  ${etapa}: ${Math.round(datos.porSegundo)} por segundo, mediana ${Math.round(datos.p50)} ms, p95 ${Math.round(datos.p95)} ms, ${datos.errores} errores`);
}

/** Mediana y percentiles de una lista de tiempos en milisegundos. */
function resumir(tiempos: number[]) {
  const orden = tiempos.toSorted((a, b) => a - b);
  const percentil = (p: number) => orden[Math.min(orden.length - 1, Math.floor(orden.length * p))] ?? 0;
  return { p50: percentil(0.5), p95: percentil(0.95), p99: percentil(0.99) };
}

/** Todas las personas hacen lo mismo en el mismo instante. */
async function aLaVez(nombre: string, cuantas: number, hacer: (persona: number) => Promise<Response>, meta: number | null) {
  const inicio = performance.now();
  const estados: number[] = [];
  const tiempos = await Promise.all(
    Array.from({ length: cuantas }, async (_, n) => {
      const desde = performance.now();
      const r = await hacer(n);
      await r.arrayBuffer();
      estados.push(r.status);
      return performance.now() - desde;
    }),
  );
  const segundos = (performance.now() - inicio) / 1000;
  anotar(nombre, { ...resumir(tiempos), peticiones: cuantas, porSegundo: cuantas / segundos, errores: estados.filter((e) => e >= 400).length }, meta);
}

const enviar = (ruta: string, token: string, cuerpo?: object, metodo = 'POST') =>
  fetch(`${URL_API}/api${ruta}`, { method: metodo, headers: cabeceras(token), body: cuerpo ? JSON.stringify(cuerpo) : '{}' });

/** Salas llenas en las que todos dibujan a la vez. Mide cuánto tarda un trazo en llegar a los demás. */
async function pizarras(salas: { id: string; tokens: string[] }[], segundos: number) {
  const demoras: number[] = [];
  let enviados = 0;
  const conexiones = await Promise.all(
    salas.flatMap((sala) =>
      sala.tokens.map(
        (token) =>
          new Promise<WebSocket>((listo, fallo) => {
            const ws = new WebSocket(`${URL_API.replace(/^http/, 'ws')}/ws/sala/${sala.id}`, { headers: { cookie: `${COOKIE}=${token}`, origin: config.URL_WEB } });
            ws.on('message', (datos) => {
              const m = JSON.parse(String(datos)) as { tipo: string; elementos?: { enviado?: number }[] };
              if (m.tipo === 'bienvenida') listo(ws);
              if (m.tipo === 'pizarra') for (const e of m.elementos ?? []) if (e.enviado) demoras.push(performance.now() - e.enviado);
            });
            ws.on('close', (codigo) => fallo(new Error(`La sala cerró la conexión con el código ${codigo}`)));
            ws.on('error', fallo);
          }),
      ),
    ),
  );
  // Un trazo a mano de 60 puntos que crece diez veces por segundo, como lo envía el navegador.
  const trazos = conexiones.map((ws, i) => {
    let version = 0;
    return setInterval(() => {
      version++;
      const points = Array.from({ length: 60 }, (_, k) => [k * 3 + version, Math.sin(k / 5) * 40]);
      ws.send(JSON.stringify({ tipo: 'pizarra', elementos: [{ id: `trazo-${i}`, type: 'freedraw', version, versionNonce: i, x: i, y: i, points, enviado: performance.now() }] }));
      enviados++;
    }, 100);
  });
  await new Promise((r) => setTimeout(r, segundos * 1000));
  trazos.forEach(clearInterval);
  await new Promise((r) => setTimeout(r, 500));
  const perdidos = enviados * (POR_SALA - 1) - demoras.length;
  conexiones.forEach((ws) => ws.close());
  anotar(`Pizarra: ${salas.length} salas de ${POR_SALA} personas dibujando a la vez`, { ...resumir(demoras), peticiones: demoras.length, porSegundo: demoras.length / segundos, errores: perdidos }, META.pizarra);
}

function informe(comprobaciones: [string, boolean][]) {
  const n = (x: number) => Math.round(x).toLocaleString('es-VE');
  const [cpu] = cpus();
  return [
    `# Prueba de carga del ${new Date().toLocaleDateString('es-VE', { dateStyle: 'long', timeZone: 'America/Caracas' })}`,
    '',
    `${PERSONAS} personas simultáneas, cada una con su propia sesión. Equipo: ${cpu?.model.trim()} (${cpus().length} hilos), ${Math.round(totalmem() / 1024 ** 3)} GB de memoria. La base de datos, el almacenamiento y el generador de carga corrieron en el mismo equipo.`,
    '',
    '| Etapa | Peticiones | Por segundo | Mediana (ms) | p95 (ms) | p99 (ms) | Errores | Meta |',
    '|---|---:|---:|---:|---:|---:|---:|---|',
    ...filas.map((f) => `| ${f.etapa} | ${n(f.peticiones)} | ${n(f.porSegundo)} | ${n(f.p50)} | ${n(f.p95)} | ${n(f.p99)} | ${n(f.errores)} | ${f.cumple === null ? 'Informativa' : f.cumple ? 'Cumple' : 'No cumple'} |`),
    '',
    ...comprobaciones.map(([texto, bien]) => `- ${bien ? 'Correcto' : '**Falla**'}: ${texto}`),
    '',
  ].join('\n');
}

const salud = await fetch(`${URL_API}/api/salud`).catch(() => null);
if (!salud?.ok) {
  console.error(`La API no responde en ${URL_API}. Enciéndela primero.`);
  process.exit(1);
}

try {
  avisar(`Preparando ${PERSONAS} cuentas…`);
  const { personas, tokens, presencial, salas, videos, secreto } = await preparar();
  const video = (n: number) => videos[n % videos.length]!;
  const BUSQUEDAS = ['regla de la cadena', 'cuándo es falsa una condicional', 'recorrer un arreglo', 'límite cero sobre cero', 'derivada por definición'];
  const get = (ruta: string, headers?: Record<string, string>): Pedido => ({ method: 'GET', path: `/api${ruta}`, ...(headers && { headers }) });
  // Lo que pide el navegador al recorrer la aplicación. Cada persona empieza en un punto distinto.
  const recorrido = (n: number) => {
    const pedidos = [
      get('/sesion'),
      get('/notificaciones'),
      get('/videos'),
      get(`/videos?buscar=${encodeURIComponent(BUSQUEDAS[n % BUSQUEDAS.length]!)}`),
      get(`/videos/${video(n)}`),
      get(`/videos/${video(n)}/transcripcion`),
      get(`/videos/${video(n)}/comentarios`),
      get(`/videos/${video(n)}/miniatura`),
      get('/tutorias'),
      get(`/tutorias/${presencial}`),
      get('/planificacion'),
      get('/asistente'),
    ];
    const desde = n % pedidos.length;
    return [...pedidos.slice(desde), ...pedidos.slice(0, desde)];
  };

  avisar('Midiendo:');
  await etapa(`Uso normal: ${PERSONAS} personas, una petición por segundo cada una`, recorrido, tokens, { duration: 15, overallRate: PERSONAS }, META.paginas);
  await etapa('Uso intenso: las mismas personas sin pausa entre peticiones', recorrido, tokens, { duration: 8 }, null);
  await etapa('Búsqueda por significado, sin pausa', (n) => [get(`/videos?buscar=${encodeURIComponent(BUSQUEDAS[n % BUSQUEDAS.length]!)}`)], tokens, { amount: PERSONAS * 5 }, null);
  await etapa('Ver videos: trozos de 1 MB', (n) => [get(`/videos/${video(n)}/medios/360p`, { range: 'bytes=0-1048575' })], tokens, { amount: PERSONAS * 5 }, null);

  const interesados = PERSONAS - OCUPADAS;
  await aLaVez(`Inscribirse: ${interesados} personas por ${CUPO} cupos en el mismo instante`, interesados, (n) => enviar(`/tutorias/${presencial}/inscripcion`, tokens[n + OCUPADAS]!), META.paginas);
  const { inscritos, espera } = (await bd.fila<{ inscritos: number; espera: number }>(sql`
    SELECT count(*) FILTER (WHERE estado = 'inscrito')::int AS inscritos, count(*) FILTER (WHERE estado = 'en_espera')::int AS espera FROM inscripciones WHERE tutoria_id = ${presencial}`))!;

  const dentro = (await bd.filas<{ estudiante_id: string }>(sql`SELECT estudiante_id FROM inscripciones WHERE tutoria_id = ${presencial} AND estado = 'inscrito'`)).map((i) => tokens[personas.findIndex((p) => p.id === i.estudiante_id)]!);
  const { codigo } = codigoActual(secreto);
  await aLaVez(`Registrar la asistencia: ${dentro.length} personas con el código en el mismo instante`, dentro.length, (n) => enviar('/asistencias', dentro[n]!, { codigo, tutoria_id: presencial }), META.paginas);
  const asistieron = (await bd.fila<{ n: number }>(sql`SELECT count(*)::int AS n FROM inscripciones WHERE tutoria_id = ${presencial} AND asistencia_en IS NOT NULL`))!.n;

  await pizarras(salas, 8);

  const { proveedor } = (await (await fetch(`${URL_API}/api/asistente`, { headers: cabeceras(tokens[0]!) })).json()) as { proveedor: string | null };
  if (proveedor) avisar('  Asistente: no se mide porque hay un modelo de lenguaje conectado y cada pregunta cuesta.');
  else await aLaVez(`Preguntar al asistente: ${PERSONAS} personas en el mismo instante, sin modelo de lenguaje`, PERSONAS, (n) => enviar('/asistente/preguntas', tokens[n]!, { pregunta: `¿Cómo es eso de ${BUSQUEDAS[n % BUSQUEDAS.length]}?` }), null);
  await aLaVez('Iniciar sesión: 40 personas en el mismo instante', 40, (n) => fetch(`${URL_API}/api/sesion`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ correo: `carga.${n + 1}@demo.test`, clave: CLAVE }) }), null);

  const comprobaciones: [string, boolean][] = [
    [`quedaron ${inscritos} inscritos y ${espera} en lista de espera para ${CUPO} cupos`, inscritos === CUPO && inscritos + espera === interesados],
    [`se registraron ${asistieron} de ${dentro.length} asistencias`, asistieron === dentro.length],
  ];
  const texto = informe(comprobaciones);
  avisar(`\n${texto}`);
  if (opciones.guardar) {
    const carpeta = path.join(RAIZ, 'docs/resultados');
    await mkdir(carpeta, { recursive: true });
    const archivo = path.join(carpeta, `carga-${new Date(Date.now() - 4 * 3_600_000).toISOString().slice(0, 10)}.md`);
    await writeFile(archivo, texto);
    avisar(`Informe guardado en ${archivo}`);
  }
  if (filas.some((f) => f.cumple === false) || comprobaciones.some(([, bien]) => !bien)) process.exitCode = 1;
} finally {
  await limpiar();
  await bd.cerrar();
}
