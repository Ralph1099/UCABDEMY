'use client';
import { useEffect, useRef, useState } from 'react';
import type { dibujarEcuacion, Ecuacion } from '@/lib/ecuaciones';
import { Dialogo } from '../dialogo';
import { Boton } from '../ui';

/** Lo que se ve en el botón y lo que se escribe. El cursor queda dentro de las primeras llaves vacías. */
const PIEZAS: [string, string, string][] = [
  ['a⁄b', '\\frac{}{}', 'Fracción'], ['xⁿ', '^{}', 'Exponente'], ['xₙ', '_{}', 'Subíndice'], ['√', '\\sqrt{}', 'Raíz'], ['ⁿ√', '\\sqrt[n]{}', 'Raíz enésima'],
  ['∫', '\\int_{}^{} ', 'Integral'], ['Σ', '\\sum_{}^{} ', 'Sumatoria'], ['lím', '\\lim_{x \\to } ', 'Límite'], ["d/dx", '\\frac{d}{dx} ', 'Derivada'], ['∂', '\\partial ', 'Derivada parcial'],
  ['∞', '\\infty ', 'Infinito'], ['→', '\\to ', 'Tiende a'], ['·', '\\cdot ', 'Por'], ['±', '\\pm ', 'Más o menos'], ['≤', '\\le ', 'Menor o igual'], ['≥', '\\ge ', 'Mayor o igual'], ['≠', '\\neq ', 'Distinto'], ['≈', '\\approx ', 'Aproximadamente'],
  ['∈', '\\in ', 'Pertenece'], ['∪', '\\cup ', 'Unión'], ['∩', '\\cap ', 'Intersección'], ['ℝ', '\\mathbb{R} ', 'Reales'], ['∀', '\\forall ', 'Para todo'], ['∃', '\\exists ', 'Existe'], ['∧', '\\land ', 'Y'], ['∨', '\\lor ', 'O'], ['¬', '\\neg ', 'No'], ['⇒', '\\Rightarrow ', 'Implica'], ['⇔', '\\Leftrightarrow ', 'Si y solo si'],
  ['π', '\\pi ', 'Pi'], ['θ', '\\theta ', 'Theta'], ['α', '\\alpha ', 'Alfa'], ['λ', '\\lambda ', 'Lambda'], ['Δ', '\\Delta ', 'Delta'],
  ['Matriz', '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', 'Matriz'], ['Sistema', '\\begin{cases} x + y = 1 \\\\ x - y = 0 \\end{cases}', 'Sistema de ecuaciones'],
];

/** Escribe una ecuación en LaTeX, o armándola con los botones, y la ve dibujada antes de ponerla en la pizarra. */
export function EditorDeEcuacion({ inicial, color, alPoner, alCerrar }: { inicial: string; color: string; alPoner: (latex: string, e: Ecuacion) => void; alCerrar: () => void }) {
  const [latex, setLatex] = useState(inicial);
  const [dibujar, setDibujar] = useState<typeof dibujarEcuacion | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    import('@/lib/ecuaciones').then((m) => setDibujar(() => m.dibujarEcuacion));
  }, []);
  const vista = latex.trim() && dibujar ? dibujar(latex, color) : null;

  const insertar = (pieza: string) => {
    const c = campo.current!;
    const [desde, hasta] = [c.selectionStart, c.selectionEnd];
    const elegido = latex.slice(desde, hasta);
    const texto = elegido ? pieza.replace('{}', `{${elegido}}`) : pieza;
    const hueco = texto.indexOf('{}');
    setLatex(latex.slice(0, desde) + texto + latex.slice(hasta));
    requestAnimationFrame(() => {
      c.focus();
      const cursor = desde + (hueco >= 0 ? hueco + 1 : texto.length);
      c.setSelectionRange(cursor, cursor);
    });
  };

  return (
    <Dialogo titulo={inicial ? 'Editar la ecuación' : 'Escribir una ecuación'} alCerrar={alCerrar} ancho="max-w-2xl">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (vista && 'svg' in vista) alPoner(latex.trim(), vista);
        }}
      >
        <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
          {PIEZAS.map(([signo, pieza, nombre]) => (
            <button key={nombre} type="button" title={nombre} aria-label={nombre} onClick={() => insertar(pieza)} className="h-10 min-w-10 rounded border border-linea bg-white px-2 hover:border-verde hover:bg-verde-claro">
              {signo}
            </button>
          ))}
        </div>
        <label className="block">
          <span className="mb-1 block font-medium">Ecuación en LaTeX</span>
          <textarea
            ref={campo}
            value={latex}
            onChange={(e) => setLatex(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit();
            }}
            rows={3}
            autoFocus
            spellCheck={false}
            maxLength={2000}
            placeholder="\frac{-b \pm \sqrt{b^{2} - 4ac}}{2a}"
            className="w-full rounded-md border border-gris/50 px-3 py-2 font-mono"
          />
        </label>
        <div aria-live="polite" className="flex min-h-24 items-center justify-center overflow-auto rounded-md bg-fondo p-4">
          {vista === null ? (
            <span className="text-gris">Aquí se ve la ecuación mientras la escribes.</span>
          ) : 'error' in vista ? (
            <span className="text-rojo">{vista.error}</span>
          ) : (
            <img src={`data:image/svg+xml;utf8,${encodeURIComponent(vista.svg)}`} alt={latex} />
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>
            Volver
          </Boton>
          <Boton type="submit" disabled={!vista || 'error' in vista}>
            {inicial ? 'Guardar' : 'Poner en la pizarra'}
          </Boton>
        </div>
      </form>
    </Dialogo>
  );
}
