import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TextoRico } from '../../src/componentes/texto-rico';
import type { Fuente } from '../../src/lib/tipos';

const video: Fuente = { n: 1, tipo: 'video', contenido_id: 'abc', titulo: 'Regla de la cadena', materia: 'Cálculo', inicio_s: 41.6, pagina: null, extracto: '' };
const html = (texto: string, fuentes = [video]) => renderToStaticMarkup(<TextoRico texto={texto} fuentes={fuentes} />);

describe('texto del asistente', () => {
  it('muestra las fórmulas del renglón, escritas con $ o con \\(', () => {
    for (const texto of ['Si $x^2 = 4$ entonces', 'Si \\(x^2 = 4\\) entonces']) {
      expect(html(texto)).toContain('class="katex"');
      expect(html(texto)).not.toContain('katex-display');
    }
  });
  it('centra las que ocupan un renglón entero, escritas con $$ o con \\[', () => {
    for (const texto of ['Queda:\n\n$$\\frac{a}{b}$$\n\ny ya.', 'Queda:\n$$\n\\frac{a}{b}\n$$', '\\[\\frac{a}{b}\\]', '\\[\n\\frac{a}{b}\n\\]']) expect(html(texto)).toContain('katex-display');
    // Dentro de una lista, la fórmula sigue siendo parte del paso.
    expect(html('1. Deriva:\n\n   $$2x$$\n\n2. Sustituye.')).toMatch(/<ol>\s*<li>.*katex-display.*<\/li>\s*<li>/s);
  });
  it('convierte la cita en un enlace al minuto del video', () => {
    expect(html('Se multiplica por la derivada de adentro [1].')).toContain('href="/videos/abc?t=41"');
  });
  it('no toca los corchetes que están en código o en una fórmula', () => {
    const r = html('Con `a[1]` y $a[1]$ se lee el segundo.');
    expect(r).toContain('<code>a[1]</code>');
    expect(r).not.toContain('/videos/abc');
  });
  it('una cita sin fuente se ve, pero no enlaza a nada', () => {
    expect(html('Lo dice el video [3].')).not.toContain('<a ');
  });
  it('no carga imágenes ni deja pasar HTML', () => {
    const r = html('![x](https://otro.sitio/espia.png) <script>alert(1)</script> [malo](javascript:alert(1))');
    expect(r).not.toMatch(/<img|<script|javascript:/);
  });
});
