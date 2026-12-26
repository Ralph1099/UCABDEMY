import { describe, expect, it } from 'vitest';
import { ALTO_HOJA, ANCHO_HOJA, type Caja, limites, repartirEnHojas } from '../../src/lib/hojas';

const parte = (nombre: string, ...caja: [number, number, number, number]) => ({ nombre, caja: caja as Caja });
const nombres = (hojas: { nombre: string }[][]) => hojas.map((h) => h.map((p) => p.nombre).join(''));

describe('reparto de la pizarra en hojas', () => {
  it('deja en una sola hoja lo que cabe', () => {
    expect(nombres(repartirEnHojas([parte('a', 0, 0, 300, 200), parte('b', 400, 300, 900, 700)]))).toEqual(['ab']);
    expect(repartirEnHojas([])).toEqual([]);
  });

  it('parte por el espacio en blanco más ancho, sin cortar dibujos', () => {
    // Tres bloques hacia abajo: entre b y c hay más aire que entre a y b.
    const hojas = repartirEnHojas([parte('a', 0, 0, 500, 500), parte('b', 0, 520, 500, 900), parte('c', 0, 1100, 500, 1500)]);
    expect(nombres(hojas)).toEqual(['ab', 'c']);
  });

  it('sigue el orden de lectura cuando se escribió hacia la derecha y hacia abajo', () => {
    const [w, h] = [ANCHO_HOJA, ALTO_HOJA];
    const hojas = repartirEnHojas([parte('d', w + 50, h + 50, w + 900, 2 * h), parte('c', 0, h + 50, 900, 2 * h), parte('b', w + 50, 0, w + 900, h), parte('a', 0, 0, 900, h)]);
    expect(nombres(hojas).join('')).toHaveLength(4);
    expect(nombres(hojas)[0]).toBe('a');
    expect(nombres(hojas).at(-1)).toBe('d');
  });

  it('no separa lo que se toca, aunque quede reducido', () => {
    const flecha = parte('f', 100, 100, 5000, 5000);
    expect(nombres(repartirEnHojas([parte('a', 0, 0, 200, 200), flecha, parte('b', 4900, 4900, 5200, 5200)]))).toEqual(['afb']);
  });

  it('no pierde ni repite nada con muchos trazos sueltos', () => {
    const trazos = Array.from({ length: 400 }, (_, i) => parte(`${i},`, (i % 20) * 160, Math.floor(i / 20) * 130, (i % 20) * 160 + 90, Math.floor(i / 20) * 130 + 60));
    const hojas = repartirEnHojas(trazos);
    expect(hojas.flat()).toHaveLength(400);
    expect(new Set(hojas.flat()).size).toBe(400);
    for (const h of hojas) {
      const [x1, y1, x2, y2] = limites(h.map((p) => p.caja));
      expect(x2 - x1).toBeLessThanOrEqual(ANCHO_HOJA);
      expect(y2 - y1).toBeLessThanOrEqual(ALTO_HOJA);
    }
  });
});
