import { describe, expect, it } from 'vitest';
import { dibujarEcuacion } from '../../src/lib/ecuaciones';

describe('ecuaciones de la pizarra', () => {
  it('produce un SVG con tamaño en píxeles y el color del lápiz', () => {
    const e = dibujarEcuacion('\\frac{d}{dx} f(g(x)) = f\'(g(x)) \\cdot g\'(x)', '#1971c2');
    if ('error' in e) throw new Error(e.error);
    expect(e.svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="\d+" height="\d+" viewBox="[^"]+">/);
    expect(e.svg).toContain('#1971c2');
    expect(e.svg).not.toContain('currentColor');
    expect(e.ancho).toBeGreaterThan(e.alto);
  });

  it('dibuja matrices, sistemas y símbolos de lógica', () => {
    for (const latex of ['\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', '\\begin{cases} x + y = 1 \\\\ x - y = 0 \\end{cases}', 'p \\land \\neg q \\Rightarrow r', '\\int_{0}^{1} x^{2}\\,dx', '\\cancel{x}']) {
      expect(dibujarEcuacion(latex)).toHaveProperty('svg');
    }
  });

  it('explica los errores en español', () => {
    expect(dibujarEcuacion('\\raiz{2}')).toEqual({ error: 'No existe el comando \\raiz.' });
    expect(dibujarEcuacion('\\frac{1}')).toEqual({ error: 'A \\frac le falta un argumento entre llaves.' });
    expect(dibujarEcuacion('x^{2')).toEqual({ error: 'Hay una llave { } sin su pareja.' });
  });
});
