import { describe, expect, it } from 'vitest';
import { aVtt, fragmentarPaginas, fragmentarTranscripcion, limpiarPaginas, type Segmento } from '../../src/modulos/videos/fragmentar.js';

const frases = (n: number, dura = 6, punto = true): Segmento[] =>
  Array.from({ length: n }, (_, i) => ({ inicio: i * dura, fin: (i + 1) * dura, texto: `Esta es la frase número ${i + 1} de la clase${punto ? '.' : ''}` }));

describe('fragmentos de una transcripción', () => {
  it('cierra entre 35 y 60 segundos, al final de una frase', () => {
    const f = fragmentarTranscripcion(frases(30));
    for (const x of f.slice(0, -1)) {
      expect(x.fin_s! - x.inicio_s!).toBeGreaterThanOrEqual(35);
      expect(x.fin_s! - x.inicio_s!).toBeLessThanOrEqual(60);
      expect(x.texto.endsWith('.')).toBe(true);
    }
  });
  it('no pierde ninguna frase y repite la última en el siguiente', () => {
    const segmentos = frases(30);
    const f = fragmentarTranscripcion(segmentos);
    for (const s of segmentos) expect(f.some((x) => x.texto.includes(s.texto))).toBe(true);
    expect(f[1]!.inicio_s).toBeLessThan(f[0]!.fin_s!);
  });
  it('corta aunque no haya puntuación', () => {
    const f = fragmentarTranscripcion(frases(40, 6, false));
    expect(Math.max(...f.map((x) => x.fin_s! - x.inicio_s!))).toBeLessThanOrEqual(66);
  });
  it('separa cuando hay un silencio largo', () => {
    const f = fragmentarTranscripcion([
      { inicio: 0, fin: 5, texto: 'Primera parte.' },
      { inicio: 40, fin: 45, texto: 'Segunda parte.' },
    ]);
    expect(f.map((x) => x.texto)).toEqual(['Primera parte.', 'Segunda parte.']);
  });
  it('un video muy corto queda en un solo fragmento', () => {
    expect(fragmentarTranscripcion(frases(3))).toHaveLength(1);
    expect(fragmentarTranscripcion([])).toEqual([]);
  });
});

describe('fragmentos de un documento', () => {
  it('une las palabras cortadas y quita encabezados repetidos y números de página', () => {
    const contenido = ['La deri-\nvada mide un cambio.', 'El límite existe\nsi coinciden los laterales.', 'Una función continua\nno da saltos.', 'La recta tangente\ntoca la curva.', 'El máximo aparece\ndonde cambia el signo.'];
    const limpias = limpiarPaginas(contenido.map((c, i) => `Guía de Cálculo\n${c}\nPágina ${i + 1} de 5\n${i + 1}`));
    expect(limpias).toEqual(['La derivada mide un cambio.', 'El límite existe si coinciden los laterales.', 'Una función continua no da saltos.', 'La recta tangente toca la curva.', 'El máximo aparece donde cambia el signo.']);
  });
  it('conserva la página y no pasa del tamaño máximo', () => {
    const f = fragmentarPaginas(['', 'Una frase con contenido sobre límites y continuidad. '.repeat(60)]);
    expect(f.length).toBeGreaterThan(2);
    expect(f.every((x) => x.pagina === 2 && x.texto.length <= 1100)).toBe(true);
  });
});

it('escribe subtítulos WebVTT válidos', () => {
  const vtt = aVtt([{ inicio: 3725.5, fin: 3728, texto: 'si a < b --> sigue' }]);
  expect(vtt).toBe('WEBVTT\n\n01:02:05.500 --> 01:02:08.000\nsi a &lt; b → sigue\n');
});
