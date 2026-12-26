/**
 * System Usability Scale: diez afirmaciones que se responden de 1 (muy en desacuerdo) a 5 (muy de acuerdo).
 * Las impares son positivas y las pares negativas.
 */
export const AFIRMACIONES = [
  'Creo que me gustaría usar esta plataforma con frecuencia.',
  'La plataforma me pareció innecesariamente compleja.',
  'La plataforma me pareció fácil de usar.',
  'Creo que necesitaría el apoyo de una persona con conocimientos técnicos para poder usar la plataforma.',
  'Las funciones de la plataforma me parecieron bien integradas.',
  'Me pareció que había demasiadas inconsistencias en la plataforma.',
  'Imagino que la mayoría de las personas aprendería a usar esta plataforma muy rápido.',
  'La plataforma me pareció muy incómoda de usar.',
  'Me sentí con mucha confianza al usar la plataforma.',
  'Tuve que aprender muchas cosas antes de poder manejarme con la plataforma.',
];

/** Puntaje de 0 a 100. No es un porcentaje: 68 es el promedio histórico de la escala. */
export function puntajeSus(respuestas: number[]): number {
  if (respuestas.length !== 10 || respuestas.some((r) => !Number.isInteger(r) || r < 1 || r > 5)) throw new Error('La escala SUS lleva diez respuestas de 1 a 5');
  return respuestas.reduce((suma, r, i) => suma + (i % 2 === 0 ? r - 1 : 5 - r), 0) * 2.5;
}
