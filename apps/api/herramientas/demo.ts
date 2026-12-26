import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AlmacenS3 } from '../src/comun/almacen.js';
import { bd, sql } from '../src/comun/bd.js';
import { ColaPostgres } from '../src/comun/cola.js';
import { migrar } from '../src/comun/migraciones.js';
import { configurarServicios } from '../src/comun/servicios.js';
import { cifrarClave, crearToken } from '../src/comun/secretos.js';
import { config, enProduccion } from '../src/config.js';
import { borrarCuentas } from '../src/modulos/perfiles/borrado.js';
import { proximosPeriodos } from '../src/modulos/planificacion/periodos.js';
import { sembrar } from './semilla.js';

/**
 * Datos de demostración para recorrer el sistema: personas, videos, tutorías y asistencia inventadas.
 *   npm run bd:demo                 carga los datos
 *   npm run bd:demo -- --rehacer    los borra y los vuelve a cargar
 *   npm run bd:demo -- --quitar     los borra (antes de empezar el piloto)
 *   npm run bd:demo -- --quitar-pruebas   borra las cuentas que dejaron las pruebas de extremo a extremo
 * Todas las cuentas usan @demo.test, un dominio reservado que nunca recibe correo.
 */
const CLAVE = 'demo-2026';
const DOMINIO = '@demo.test';
const CARPETA = path.join(path.dirname(fileURLToPath(import.meta.url)), '../semillas/demo');
const almacen = new AlmacenS3();
const cola = new ColaPostgres();

/** Números repetibles: la demostración queda igual cada vez que se carga. */
let semilla = 2026;
const azar = () => {
  semilla = (semilla * 1103515245 + 12345) % 2147483648;
  return semilla / 2147483648;
};
const elegir = <T>(lista: readonly T[]): T => lista[Math.floor(azar() * lista.length)]!;

async function quitarDemo() {
  await borrarCuentas(sql`correo LIKE ${`%${DOMINIO}`}`);
  await bd.ejecutar(sql`DELETE FROM preguntas_evaluacion WHERE respuesta_esperada LIKE '%[ejemplo]'`);
  // Las rondas que solo respondieron preguntas de ejemplo se quedan sin resultados.
  await bd.ejecutar(sql`DELETE FROM rondas_evaluacion c WHERE terminada_en IS NOT NULL AND NOT EXISTS (SELECT 1 FROM resultados_evaluacion WHERE ronda_id = c.id)`);
  // Las búsquedas sin resultados son anónimas. Las que hay antes de la primera persona real vienen de la demostración.
  await bd.ejecutar(sql`
    DELETE FROM eventos_uso WHERE usuario_id IS NULL AND creado_en < coalesce((SELECT min(creado_en) FROM usuarios WHERE rol <> 'administrador'), 'infinity')`);
}

const materiaDe = async (codigo: string) => (await bd.fila<{ id: number }>(sql`SELECT id FROM materias WHERE codigo = ${codigo}`))!.id;
const temaDe = async (codigo: string, nombre: string) =>
  (await bd.fila<{ id: number }>(sql`SELECT t.id FROM temas t JOIN materias m ON m.id = t.materia_id WHERE m.codigo = ${codigo} AND t.nombre = ${nombre}`))?.id ?? null;

/** Fecha en hora de Venezuela, contando días desde hoy. */
function alas(dias: number, hora: number): Date {
  const dia = new Date(Date.now() - 4 * 3_600_000 + dias * 86_400_000).toISOString().slice(0, 10);
  return new Date(`${dia}T${String(hora).padStart(2, '0')}:00:00-04:00`);
}
const diaDeLaSemana = (dias: number) => new Date(Date.now() - 4 * 3_600_000 + dias * 86_400_000).getUTCDay();

async function cargar() {
  const hash = await cifrarClave(CLAVE);
  const { id: carrera } = (await bd.fila<{ id: number }>(sql`SELECT id FROM carreras WHERE plan = 'Plan 2023' ORDER BY id LIMIT 1`))!;
  const crear = async (alias: string, nombre: string, apellido: string, rol = 'estudiante', semestre: number | null = 2, biografia = '') =>
    (await bd.fila<{ id: string }>(sql`
      INSERT INTO usuarios (nombre, apellido, correo, clave_hash, rol, estado, carrera_id, semestre, biografia, creado_en)
      VALUES (${nombre}, ${apellido}, ${alias + DOMINIO}, ${hash}, ${rol}, 'activo', ${rol === 'administrador' ? null : carrera}, ${semestre}, ${biografia}, now() - interval '60 days') RETURNING id`))!.id;

  const admin = await crear('admin', 'Elena', 'Rivas', 'administrador', null);
  const marta = await crear('tutora', 'Marta', 'Salazar', 'tutor', 7, 'Me gusta explicar cálculo con dibujos. Pregunta sin pena: casi todas las dudas se repiten.');
  const luis = await crear('tutor', 'Luis', 'Herrera', 'tutor', 8, 'Programo desde el liceo. En mis sesiones escribimos código juntos, no copiamos de la pizarra.');
  const andrea = await crear('estudiante', 'Andrea', 'Pinto', 'estudiante', 2, 'Segundo semestre. Mi reto de este período es Cálculo Diferencial.');
  const aspirante = await crear('aspirante', 'Diego', 'Bravo', 'estudiante', 6, 'Quiero ayudar con Álgebra Lineal.');
  const nombres = 'Valeria Rojas,Carlos Medina,Sofía Lugo,Miguel Torres,Daniela Paz,José Marcano,Camila Suárez,Andrés Guzmán,Lucía Farías,Gabriel Peña,Mariana Ortiz,Samuel Briceño,Paola Nieves,Tomás Aguilar'.split(',');
  const grupo = [andrea];
  for (const [i, completo] of nombres.entries()) {
    const [nombre, apellido] = completo.split(' ') as [string, string];
    grupo.push(await crear(`estudiante${i + 2}`, nombre, apellido, 'estudiante', 1 + (i % 3)));
  }

  for (const [tutor, codigos] of [[marta, ['FING-02003', 'FING-02002']], [luis, ['FING-02008', 'INFO-02001', 'FING-02009']]] as const) {
    for (const codigo of codigos) {
      await bd.ejecutar(sql`INSERT INTO tutor_materias (usuario_id, materia_id, verificado_por, verificado_en) VALUES (${tutor}, ${await materiaDe(codigo)}, ${admin}, now() - interval '55 days')`);
    }
  }

  // Contenido: se sube y se procesa igual que el de cualquier usuario.
  type Ficha = { archivo: string; codigo: string; tema: string; titulo: string; descripcion: string; introductorio?: boolean };
  const leer = async (nombre: string) => JSON.parse(await readFile(path.join(CARPETA, nombre), 'utf8')) as Ficha[];
  const videos = new Map<string, string>();
  for (const [i, f] of (await leer('videos.json')).entries()) {
    const clave = `subidas/${randomUUID()}`;
    await almacen.guardarArchivo(clave, path.join(CARPETA, f.archivo), 'video/mp4');
    const autor = ['FING-02003', 'FING-02002', 'FING-02004'].includes(f.codigo) ? marta : i === 6 ? andrea : luis;
    const { id } = (await bd.fila<{ id: string }>(sql`
      INSERT INTO videos (autor_id, materia_id, tema_id, titulo, descripcion, introductorio, clave_original, vistas, creado_en, publicado_en)
      VALUES (${autor}, ${await materiaDe(f.codigo)}, ${await temaDe(f.codigo, f.tema)}, ${f.titulo}, ${f.descripcion}, ${f.introductorio ?? false}, ${clave}, ${Math.floor(20 + azar() * 90)},
              now() - make_interval(days => ${Math.max(1, 40 - i * 5)}), now() - make_interval(days => ${Math.max(1, 40 - i * 5)})) RETURNING id`))!;
    videos.set(f.archivo, id);
    for (const votante of grupo.slice(1, 4 + Math.floor(azar() * 9))) {
      await bd.ejecutar(sql`INSERT INTO valoraciones (video_id, usuario_id, puntaje) VALUES (${id}, ${votante}, ${elegir([5, 5, 5, 4, 4, 3])})`);
    }
    await cola.encolar('convertir-video', { videoId: id });
  }
  const documentos: string[] = [];
  for (const f of await leer('documentos.json')) {
    const clave = `subidas/${randomUUID()}`;
    const tamano = await almacen.guardarArchivo(clave, path.join(CARPETA, f.archivo), 'application/pdf');
    const { id } = (await bd.fila<{ id: string }>(sql`
      INSERT INTO materiales (autor_id, materia_id, tema_id, titulo, descripcion, clave, nombre_archivo, tamano)
      VALUES (${f.codigo === 'FING-02003' ? marta : luis}, ${await materiaDe(f.codigo)}, ${await temaDe(f.codigo, f.tema)}, ${f.titulo}, ${f.descripcion}, ${clave}, ${f.archivo}, ${tamano}) RETURNING id`))!;
    documentos.push(id);
    await cola.encolar('indexar-material', { materialId: id });
  }

  const curso = async (autor: string, codigo: string, titulo: string, descripcion: string, archivos: string[]) => {
    const { id } = (await bd.fila<{ id: string }>(sql`
      INSERT INTO cursos (autor_id, materia_id, titulo, descripcion) VALUES (${autor}, ${await materiaDe(codigo)}, ${titulo}, ${descripcion}) RETURNING id`))!;
    for (const [i, a] of archivos.entries()) await bd.ejecutar(sql`INSERT INTO curso_videos (curso_id, video_id, orden) VALUES (${id}, ${videos.get(`${a}.mp4`)}, ${i + 1})`);
  };
  await curso(marta, 'FING-02003', 'Derivadas desde cero', 'De los límites a la regla de la cadena, en el orden en que conviene verlos.', ['limites-cero-sobre-cero', 'derivada-por-definicion', 'regla-de-la-cadena']);
  await curso(luis, 'FING-02008', 'Primeros pasos en programación', 'Repetir, recorrer y pensar en pasos.', ['ciclos-for-y-while', 'mayor-de-un-arreglo']);

  const cadena = videos.get('regla-de-la-cadena.mp4')!;
  const { id: duda } = (await bd.fila<{ id: number }>(sql`
    INSERT INTO comentarios (video_id, usuario_id, texto, segundo, creado_en) VALUES (${cadena}, ${grupo[2]}, '¿Por qué lo de adentro queda igual cuando derivas la de afuera?', 31, now() - interval '3 days') RETURNING id`))!;
  await bd.ejecutar(sql`
    INSERT INTO comentarios (video_id, usuario_id, texto, respuesta_a, creado_en)
    VALUES (${cadena}, ${marta}, 'Porque la derivada de afuera se evalúa en lo de adentro. Lo de adentro cambia recién en el segundo factor.', ${duda}, now() - interval '2 days'),
           (${cadena}, ${grupo[5]}, 'El ejemplo del seno me aclaró todo. ¡Gracias!', NULL, now() - interval '1 day')`);
  await bd.ejecutar(sql`INSERT INTO visualizaciones (video_id, usuario_id, ultimo_segundo) VALUES (${videos.get('limites-cero-sobre-cero.mp4')}, ${andrea}, 34)`);

  // Un caso por revisar para la administración y otro para los tutores.
  const { id: anuncio } = (await bd.fila<{ id: number }>(sql`
    INSERT INTO comentarios (video_id, usuario_id, texto, creado_en) VALUES (${videos.get('ciclos-for-y-while.mp4')}, ${grupo[12]}, 'Vendo el parcial resuelto de esta sección, escríbanme.', now() - interval '1 day') RETURNING id`))!;
  await bd.ejecutar(sql`
    INSERT INTO denuncias (usuario_id, tipo, contenido_id, motivo, detalle, creada_en)
    VALUES (${grupo[4]}, 'comentario', ${String(anuncio)}, 'evaluacion_vigente', 'Ese parcial todavía se está aplicando en otra sección.', now() - interval '20 hours')`);
  const fuente = {
    n: 1, tipo: 'video', contenido_id: cadena, titulo: 'Regla de la cadena paso a paso', materia: 'Cálculo Diferencial', inicio_s: 40, pagina: null,
    extracto: 'Ahora multiplicamos por la derivada de adentro, que es 6x.',
  };
  await bd.ejecutar(sql`
    INSERT INTO respuestas_reportadas (usuario_id, materia_id, pregunta, respuesta, fuentes, motivo, creada_en)
    VALUES (${grupo[2]}, ${await materiaDe('FING-02003')}, '¿Cómo derivo (3x + 1)² con la regla de la cadena?',
            ${'Primero deriva la función de afuera y deja igual lo de adentro [1]:\n\n$$h\'(x) = 2(3x + 1)$$\n\nEse es el resultado.'}, ${JSON.stringify([fuente])}::jsonb,
            'Falta multiplicar por 3, la derivada de lo de adentro.', now() - interval '5 hours')`);

  // Una conversación guardada con permiso, para que los tutores tengan qué revisar.
  const programacion = await materiaDe('FING-02008');
  await bd.ejecutar(sql`UPDATE usuarios SET guarda_conversaciones = true WHERE id = ${grupo[5]}`);
  const { id: conversacion } = (await bd.fila<{ id: string }>(sql`
    INSERT INTO conversaciones (usuario_id, titulo, creada_en) VALUES (${grupo[5]}, '¿Por qué está mal empezar con mayor = 0?', now() - interval '2 days') RETURNING id`))!;
  const mayor = {
    n: 1, tipo: 'video', contenido_id: videos.get('mayor-de-un-arreglo.mp4'), titulo: 'Encontrar el mayor elemento de un arreglo', materia: 'Fundamentos de Programación', inicio_s: 43, pagina: null,
    extracto: 'No empieces con mayor igual a cero. Si todos los números fueran negativos, el programa respondería cero, que ni siquiera está en el arreglo.',
  };
  await bd.ejecutar(sql`
    INSERT INTO mensajes_asistente (conversacion_id, rol, contenido, fuentes, tipo, materia_id, creado_en) VALUES
      (${conversacion}, 'estudiante', '¿Por qué está mal empezar con mayor = 0?', '[]', 'respuesta', ${programacion}, now() - interval '2 days'),
      (${conversacion}, 'asistente', ${'Prueba tu algoritmo con un arreglo donde todos los números sean negativos, por ejemplo −4, −9 y −2 [1].\n\n¿Alguno supera el cero con el que empezaste? ¿Qué valor del propio arreglo te serviría para empezar?'},
       ${JSON.stringify([mayor])}::jsonb, 'respuesta', ${programacion}, now() - interval '2 days')`);

  // Tutorías: siete semanas de historia para los reportes y dos semanas por delante.
  interface Plan { tutor: string; codigo: string; temas: string[]; dia: number; hora: number; modalidad: 'presencial' | 'en_linea'; interes: number }
  const planes: Plan[] = [
    { tutor: marta, codigo: 'FING-02003', temas: ['Límites', 'Concepto de derivada', 'Reglas de derivación', 'Regla de la cadena', 'Aplicaciones de la derivada'], dia: 2, hora: 14, modalidad: 'presencial', interes: 0.75 },
    { tutor: marta, codigo: 'FING-02003', temas: ['Límites', 'Continuidad', 'Reglas de derivación', 'Regla de la cadena', 'Optimización'], dia: 4, hora: 10, modalidad: 'presencial', interes: 0.55 },
    { tutor: marta, codigo: 'FING-02002', temas: ['Productos notables y factorización', 'Funciones', 'Razones trigonométricas'], dia: 5, hora: 17, modalidad: 'en_linea', interes: 0.4 },
    { tutor: luis, codigo: 'FING-02008', temas: ['Condicionales', 'Ciclos', 'Funciones', 'Arreglos'], dia: 1, hora: 16, modalidad: 'presencial', interes: 0.7 },
    { tutor: luis, codigo: 'FING-02008', temas: ['Variables y tipos de datos', 'Ciclos', 'Arreglos'], dia: 3, hora: 14, modalidad: 'presencial', interes: 0.45 },
    { tutor: luis, codigo: 'INFO-02001', temas: ['Subprogramas y paso de parámetros', 'Recursividad'], dia: 6, hora: 10, modalidad: 'en_linea', interes: 0.3 },
  ];
  const lugares = ['Aula 1-05', 'Aula 2-12', 'Biblioteca, sala 3'];
  // Dos personas asisten al principio y luego dejan de ir: así se ve la alerta del reporte.
  const abandonan = new Set([grupo[6], grupo[11]]);
  for (let d = -49; d <= 14; d++) {
    if (d === 0) continue;
    for (const p of planes.filter((x) => x.dia === diaDeLaSemana(d))) {
      const inicio = alas(d, p.hora);
      const pasada = d < 0;
      const tema = p.temas[Math.floor((d + 49) / 7) % p.temas.length]!;
      const cupo = p.modalidad === 'en_linea' ? 8 : 15;
      const { id } = (await bd.fila<{ id: string }>(sql`
        INSERT INTO tutorias (tutor_id, materia_id, tema_id, modalidad, titulo, descripcion, inicio, fin, cupo, lugar, estado, secreto_asistencia, iniciada_en, finalizada_en, recordatorio_en, creada_en)
        VALUES (${p.tutor}, ${await materiaDe(p.codigo)}, ${await temaDe(p.codigo, tema)}, ${p.modalidad}, ${`Práctica: ${tema}`}, 'Trae los ejercicios que no te hayan salido.',
                ${inicio}, ${new Date(inicio.getTime() + 90 * 60_000)}, ${cupo}, ${p.modalidad === 'presencial' ? elegir(lugares) : null}, ${pasada ? 'finalizada' : 'programada'}, ${crearToken()},
                ${pasada ? inicio : null}, ${pasada ? new Date(inicio.getTime() + 90 * 60_000) : null}, ${pasada ? inicio : null}, ${new Date(inicio.getTime() - 9 * 86_400_000)}) RETURNING id`))!;
      let inscritos = 0;
      for (const [i, estudiante] of grupo.entries()) {
        const abandono = abandonan.has(estudiante) && p.tutor === marta && p.codigo === 'FING-02003' && p.dia === 2;
        if (inscritos >= cupo || (!abandono && azar() > p.interes * (pasada ? 1 : 0.6))) continue;
        inscritos++;
        const asistio = pasada && (abandono ? d < -28 : azar() < 0.62 + p.interes * 0.3);
        const llegada = new Date(inicio.getTime() + (i % 4) * 90_000);
        const puntaje = asistio && azar() < 0.5 ? elegir([5, 5, 4, 4, 5, 3]) : null;
        await bd.ejecutar(sql`
          INSERT INTO inscripciones (tutoria_id, estudiante_id, creada_en, asistencia_en, metodo, puntaje)
          VALUES (${id}, ${estudiante}, ${new Date(Math.min(Date.now(), inicio.getTime()) - 2 * 86_400_000)}, ${asistio ? llegada : null},
                  ${asistio ? (p.modalidad === 'en_linea' ? 'sala' : elegir(['qr', 'qr', 'codigo', 'manual'])) : null}, ${puntaje})`);
      }
      if (!pasada && p.codigo === 'FING-02003') await bd.ejecutar(sql`INSERT INTO tutoria_materiales (tutoria_id, material_id) VALUES (${id}, ${documentos[0]})`);
    }
  }

  // Una sala abierta en este momento, para probar la videollamada y la pizarra sin esperar.
  const ahora = new Date(Math.floor(Date.now() / 300_000) * 300_000);
  const { id: sala } = (await bd.fila<{ id: string }>(sql`
    INSERT INTO tutorias (tutor_id, materia_id, tema_id, modalidad, titulo, descripcion, inicio, fin, cupo, secreto_asistencia, recordatorio_en)
    VALUES (${marta}, ${await materiaDe('FING-02003')}, ${await temaDe('FING-02003', 'Regla de la cadena')}, 'en_linea', 'Dudas de la regla de la cadena',
            'Sala abierta para probar la videollamada y la pizarra.', ${ahora}, ${new Date(ahora.getTime() + 3 * 3_600_000)}, 8, ${crearToken()}, now()) RETURNING id`))!;
  for (const e of grupo.slice(0, 3)) await bd.ejecutar(sql`INSERT INTO inscripciones (tutoria_id, estudiante_id) VALUES (${sala}, ${e})`);

  // Y una presencial en curso, para probar el código de asistencia.
  const { id: taller } = (await bd.fila<{ id: string }>(sql`
    INSERT INTO tutorias (tutor_id, materia_id, tema_id, modalidad, titulo, descripcion, inicio, fin, cupo, lugar, secreto_asistencia, recordatorio_en)
    VALUES (${luis}, ${await materiaDe('FING-02008')}, ${await temaDe('FING-02008', 'Arreglos')}, 'presencial', 'Taller de arreglos',
            'Traigan el ejercicio del promedio.', ${ahora}, ${new Date(ahora.getTime() + 3 * 3_600_000)}, 15, 'Aula 1-05', ${crearToken()}, now()) RETURNING id`))!;
  for (const [i, e] of grupo.slice(0, 9).entries()) {
    await bd.ejecutar(sql`
      INSERT INTO inscripciones (tutoria_id, estudiante_id, asistencia_en, metodo)
      VALUES (${taller}, ${e}, ${i > 2 ? new Date() : null}, ${i > 2 ? elegir(['qr', 'codigo']) : null})`);
  }

  for (const [quien, codigo, tema, detalle, disponibilidad] of [
    [andrea, 'FING-02003', 'Optimización', 'No sé cómo plantear la función cuando el problema es de áreas.', 'Lunes y miércoles después de las 3 p. m.'],
    [grupo[3], 'FING-02001', 'Determinantes', 'Me pierdo con el desarrollo por cofactores.', 'Cualquier tarde'],
    [grupo[7], 'FING-02001', 'Matrices', 'Quisiera repasar matrices inversas antes del parcial.', 'Viernes en la mañana'],
  ] as const) {
    await bd.ejecutar(sql`
      INSERT INTO solicitudes_tutoria (estudiante_id, materia_id, tema_id, detalle, disponibilidad)
      VALUES (${quien}, ${await materiaDe(codigo)}, ${await temaDe(codigo, tema)}, ${detalle}, ${disponibilidad})`);
  }

  await bd.ejecutar(sql`INSERT INTO inducciones (usuario_id, aciertos) VALUES (${aspirante}, 5), (${marta}, 5), (${luis}, 4)`);
  await bd.ejecutar(sql`
    INSERT INTO solicitudes_tutor (usuario_id, materia_id, nota, motivacion, profesor_nombre, profesor_correo, recomendacion, recomendacion_comentario, recomendacion_en)
    VALUES (${aspirante}, ${await materiaDe('FING-02001')}, 18, 'Fui preparador el semestre pasado y veo que muchos llegan sin saber operar matrices.', 'Prof. Rosa Méndez', ${`profesora${DOMINIO}`},
            'confirmada', 'Buen dominio de la materia y paciencia para explicar.', now() - interval '1 day')`);

  for (const codigo of ['FING-02002', 'FING-02009', 'FING-02008']) {
    await bd.ejecutar(sql`INSERT INTO materias_aprobadas (usuario_id, materia_id) VALUES (${andrea}, ${await materiaDe(codigo)})`);
  }
  const { id: plan } = (await bd.fila<{ id: string }>(sql`INSERT INTO planes (usuario_id, periodo) VALUES (${andrea}, ${proximosPeriodos()[0]!.id}) RETURNING id`))!;
  for (const codigo of ['FING-02003', 'INFO-02001']) await bd.ejecutar(sql`INSERT INTO plan_materias (plan_id, materia_id) VALUES (${plan}, ${await materiaDe(codigo)})`);
  await bd.ejecutar(sql`INSERT INTO plan_temas (plan_id, tema_id) VALUES (${plan}, ${await temaDe('INFO-02001', 'Recursividad')})`);

  await bd.ejecutar(sql`
    INSERT INTO notificaciones (usuario_id, titulo, cuerpo, enlace) VALUES
      (${andrea}, 'La sala de tu tutoría está abierta', 'Dudas de la regla de la cadena', ${`/tutorias/${sala}`}),
      (${admin}, 'Nueva solicitud para ser tutor', 'Diego Bravo, Álgebra Lineal', '/admin/tutores')`);

  // Ejemplos de preguntas para la evaluación. Las 50 definitivas las redactan y revisan los tutores del piloto.
  for (const [codigo, pregunta, respuesta] of [
    ['FING-02003', '¿Cómo se deriva una función compuesta?', 'Se deriva la función de afuera sin tocar lo de adentro y se multiplica por la derivada de la función de adentro.'],
    ['FING-02003', '¿Qué hago si un límite me da cero sobre cero?', 'Es una forma indeterminada: hay que factorizar, cancelar el factor común y volver a sustituir. Con raíces se usa la conjugada.'],
    ['FING-02003', '¿Qué significa la derivada en un punto?', 'Es la pendiente de la recta tangente a la curva en ese punto, o la rapidez de cambio de la función.'],
    ['FING-02008', '¿Cuándo conviene usar while en lugar de for?', 'Cuando no se sabe cuántas veces hay que repetir y lo que se conoce es la condición para seguir.'],
    ['FING-02008', '¿Por qué no se debe iniciar la variable mayor en cero al buscar el máximo?', 'Porque si todos los valores son negativos el resultado sería cero, que no está en el arreglo. Se empieza con el primer elemento.'],
  ] as const) {
    await bd.ejecutar(sql`INSERT INTO preguntas_evaluacion (materia_id, pregunta, respuesta_esperada) VALUES (${await materiaDe(codigo)}, ${pregunta}, ${`${respuesta} [ejemplo]`})`);
  }

  // Historia de uso, para que el resumen de la administración no aparezca vacío.
  await bd.ejecutar(sql`
    INSERT INTO eventos_uso (usuario_id, tipo, entidad_id, datos, creado_en)
    SELECT i.estudiante_id, 'asistencia', i.tutoria_id::text, jsonb_build_object('metodo', i.metodo), i.asistencia_en
    FROM inscripciones i JOIN usuarios u ON u.id = i.estudiante_id WHERE i.asistencia_en IS NOT NULL AND u.correo LIKE ${`%${DOMINIO}`}`);
  for (let d = 0; d < 56; d++) {
    const actividad = Math.round((diaDeLaSemana(-d) % 6 === 0 ? 2 : 6) * (1.3 - d / 90));
    for (let i = 0; i < actividad; i++) {
      const tipo = elegir(['video_visto', 'video_visto', 'video_visto', 'busqueda', 'visita', 'pregunta_asistente']);
      // Las preguntas de hoy no se inventan: contarían para el límite diario de esa cuenta.
      if (tipo === 'pregunta_asistente' && d === 0) continue;
      const persona = elegir(grupo);
      const cuando = new Date(Date.now() - d * 86_400_000 - Math.floor(azar() * 600) * 60_000);
      await bd.ejecutar(sql`INSERT INTO eventos_uso (usuario_id, tipo, creado_en) VALUES (${persona}, ${tipo}, ${cuando})`);
      if (tipo === 'pregunta_asistente') {
        await bd.ejecutar(sql`
          INSERT INTO uso_asistente (usuario_id, proveedor, modelo, tipo, creado_en) VALUES (${persona}, 'ninguno', 'ninguno', ${elegir(['fragmentos', 'fragmentos', 'fragmentos', 'sin_resultados'])}, ${cuando})`);
      }
    }
  }
  await bd.ejecutar(sql`
    UPDATE usuarios u SET ultimo_acceso_en = (SELECT max(creado_en) FROM eventos_uso WHERE usuario_id = u.id AND creado_en <= now()) WHERE correo LIKE ${`%${DOMINIO}`}`);
  for (const [texto, d] of [['serie de Fourier', 12], ['regla de L\'Hôpital', 9], ['regla de L\'Hôpital', 4], ['matriz inversa', 2]] as const) {
    await bd.ejecutar(sql`
      INSERT INTO eventos_uso (usuario_id, tipo, datos, creado_en) VALUES (NULL, 'busqueda_sin_resultados', jsonb_build_object('texto', ${texto}::text), now() - make_interval(days => ${d}))`);
  }
  return { sala, taller };
}

if (enProduccion && !process.argv.includes('--forzar')) {
  console.error('Los datos de demostración no se cargan en producción. Si es un servidor de prueba, agrega --forzar.');
  process.exit(1);
}
try {
  await migrar();
  await sembrar();
  configurarServicios({ almacen, cola });
  await Promise.all([almacen.preparar(), cola.iniciar()]);
  const existe = await bd.fila(sql`SELECT 1 AS si FROM usuarios WHERE correo = ${`admin${DOMINIO}`}`);
  if (process.argv.includes('--quitar-pruebas')) {
    await borrarCuentas(sql`correo LIKE 'e2e.%@%ucab.edu.ve'`);
    console.log('Se borraron las cuentas de las pruebas.');
  } else if (process.argv.includes('--quitar')) {
    await quitarDemo();
    console.log('Se borraron los datos de demostración.');
  } else if (existe && !process.argv.includes('--rehacer')) {
    console.log('Los datos de demostración ya estaban cargados. Para empezar de nuevo: npm run bd:demo -- --rehacer');
  } else {
    if (existe) await quitarDemo();
    const { sala, taller } = await cargar();
    console.log(`Datos de demostración listos. La contraseña de todas las cuentas es ${CLAVE}

  admin@demo.test        administración
  tutora@demo.test       tutora de Cálculo Diferencial y Álgebra
  tutor@demo.test        tutor de Programación y Lógica
  estudiante@demo.test   estudiante
  aspirante@demo.test    estudiante que pidió ser tutor

Sala abierta para probar la videollamada: ${config.URL_WEB}/tutorias/${sala}
Presencial en curso para probar el código de asistencia: ${config.URL_WEB}/tutorias/${taller}
Los videos se convierten y se transcriben en segundo plano (unos minutos). Hace falta el trabajador: npm run dev`);
  }
} finally {
  await cola.detener();
  await bd.cerrar();
}
