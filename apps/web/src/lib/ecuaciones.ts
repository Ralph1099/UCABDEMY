import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import 'mathjax-full/js/input/tex/base/BaseConfiguration.js';
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import 'mathjax-full/js/input/tex/cancel/CancelConfiguration.js';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { SVG } from 'mathjax-full/js/output/svg.js';

const adaptador = liteAdaptor();
RegisterHTMLHandler(adaptador);
const documento = mathjax.document('', {
  InputJax: new TeX({ packages: ['base', 'ams', 'boldsymbol', 'cancel'] }),
  OutputJax: new SVG({ fontCache: 'none' }),
});

/** Tamaño de la letra en la pizarra, en píxeles. */
const LETRA = 32;

const ERRORES: [RegExp, string][] = [
  [/Undefined control sequence (.*)/, 'No existe el comando $1.'],
  [/Missing argument for (.*)/, 'A $1 le falta un argumento entre llaves.'],
  [/Missing (?:close|open) brace|Extra (?:close|open) brace/, 'Hay una llave { } sin su pareja.'],
  [/Missing \\end\{(.*)\}|Missing \\right/, 'Falta cerrar un \\begin o un \\left.'],
  [/Missing or unrecognized delimiter/, 'Falta el delimitador después de \\left o \\right.'],
];

export type Ecuacion = { svg: string; ancho: number; alto: number };

/** Convierte LaTeX en una imagen SVG que se puede poner en la pizarra y en el PDF. */
export function dibujarEcuacion(latex: string, color = '#1e1e1e'): Ecuacion | { error: string } {
  const html = adaptador.innerHTML(documento.convert(latex, { display: true }));
  const fallo = /data-mjx-error="([^"]*)"/.exec(html)?.[1]?.replaceAll('&quot;', '"').replaceAll('&amp;', '&');
  if (fallo) {
    const conocido = ERRORES.find(([patron]) => patron.test(fallo));
    return { error: conocido ? fallo.replace(new RegExp(`^.*?${conocido[0].source}.*$`), conocido[1]) : 'Hay algo mal escrito en la ecuación.' };
  }
  // El navegador necesita el tamaño en píxeles para dibujar el SVG como imagen. viewBox usa mil unidades por letra.
  const [, , ancho, alto] = /viewBox="([^"]*)"/.exec(html)![1]!.split(' ').map(Number) as [number, number, number, number];
  const medidas = { ancho: Math.ceil((ancho * LETRA) / 1000) + 2, alto: Math.ceil((alto * LETRA) / 1000) + 2 };
  const svg = html
    .slice(html.indexOf('<svg'), html.lastIndexOf('</svg>') + 6)
    .replace(/<svg[^>]*?viewBox="([^"]*)"[^>]*>/, (_, vista) => `<svg xmlns="http://www.w3.org/2000/svg" width="${medidas.ancho}" height="${medidas.alto}" viewBox="${vista}">`)
    .replaceAll('currentColor', color);
  return { svg, ...medidas };
}
