/** Inducción breve para tutores: seis ideas y cinco preguntas. Se aprueba con cuatro aciertos. */

export const ACIERTOS_MINIMOS = 4;

export const LECCIONES = [
  {
    titulo: 'Empieza por una pista',
    texto:
      'Antes de explicar, pregunta qué intentó y en qué paso se detuvo. Da una pista corta y deja que siga. Amplía la explicación solo si la necesita.',
  },
  {
    titulo: 'Que escriba la otra persona',
    texto:
      'Quien aprende debe escribir en la pizarra tanto como tú. Si tú resuelves todo, no vas a ver dónde está el error y la duda volverá en el examen.',
  },
  {
    titulo: 'Las evaluaciones las resuelve cada quien',
    texto:
      'No resuelvas tareas, parciales ni proyectos que se vayan a calificar. Trabaja un ejercicio parecido y deja que aplique el método por su cuenta.',
  },
  {
    titulo: 'Avisa antes de grabar',
    texto:
      'La grabación incluye la pizarra, el audio de todos y tu cámara. Avisa al empezar y no compartas grabaciones, notas ni datos de nadie fuera de la plataforma.',
  },
  {
    titulo: 'Si falla la conexión',
    texto:
      'Apaga el video y continúa con el audio y la pizarra. Si la sesión se pierde, reprográmala desde la agenda para que todos reciban el aviso.',
  },
  {
    titulo: 'La asistencia ayuda a decidir',
    texto:
      'En las sesiones presenciales muestra el código y espera a que todos confirmen. Con esos datos la coordinación decide dónde abrir más tutorías.',
  },
];

export const PREGUNTAS = [
  {
    pregunta: 'Un estudiante te muestra un ejercicio a medio resolver. ¿Qué haces primero?',
    opciones: [
      'Lo resuelves completo para que lo copie',
      'Le preguntas qué intentó y en qué paso se detuvo',
      'Le recomiendas un video y pasas al siguiente',
    ],
    correcta: 1,
    explicacion: 'Saber en qué paso se detuvo te permite dar una pista justa, sin repetir lo que ya entiende.',
  },
  {
    pregunta: '¿Quién debería escribir en la pizarra durante la tutoría?',
    opciones: ['Solo el tutor, para ir más rápido', 'Solo el estudiante', 'Ambos, y el estudiante tanto como el tutor'],
    correcta: 2,
    explicacion: 'Si el estudiante escribe, ves su razonamiento y puedes corregir el paso exacto.',
  },
  {
    pregunta: 'Te piden ayuda con una tarea que se entrega mañana y vale nota. ¿Qué corresponde?',
    opciones: [
      'Resolver un ejercicio parecido y dejar que haga el suyo',
      'Resolver la tarea juntos hasta terminarla',
      'Negarte a atenderlo',
    ],
    correcta: 0,
    explicacion: 'Puedes enseñar el método con otro ejercicio. La tarea calificable la resuelve quien la entrega.',
  },
  {
    pregunta: 'Vas a grabar la sesión. ¿Qué debes hacer?',
    opciones: [
      'Nada, la plataforma ya muestra un aviso',
      'Avisar al empezar y no compartir la grabación por fuera',
      'Grabar y luego enviarla por mensajería a quien la pida',
    ],
    correcta: 1,
    explicacion: 'La plataforma muestra un indicador, pero el aviso lo das tú, y la grabación se queda en la plataforma.',
  },
  {
    pregunta: 'La videollamada se corta a cada momento. ¿Cuál es la mejor salida?',
    opciones: [
      'Terminar la sesión y marcarla como dada',
      'Apagar el video y seguir con audio y pizarra',
      'Esperar a que mejore la conexión',
    ],
    correcta: 1,
    explicacion: 'El video es lo que más consume. Sin él, la tutoría casi siempre puede continuar.',
  },
];
