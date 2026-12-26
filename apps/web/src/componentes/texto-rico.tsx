'use client';
import 'katex/dist/katex.min.css';
import clsx from 'clsx';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { enlaceDeFuente } from '@/lib/asistente';
import type { Fuente } from '@/lib/tipos';
import { enlace } from './ui';

interface Nodo {
  type: string;
  value?: string;
  url?: string;
  children?: Nodo[];
}

/** Convierte cada cita [1] en un enlace a su fuente. Solo mira el texto corrido: no toca código ni fórmulas. */
function citas() {
  const recorrer = (nodo: Nodo) => {
    if (!nodo.children) return;
    nodo.children = nodo.children.flatMap((hijo) => {
      if (hijo.type === 'text') {
        return hijo.value!.split(/\[(\d{1,2})\]/).map((parte, i): Nodo => (i % 2 ? { type: 'link', url: `#fuente-${parte}`, children: [{ type: 'text', value: parte }] } : { type: 'text', value: parte }));
      }
      if (hijo.type !== 'link') recorrer(hijo);
      return [hijo];
    });
  };
  return recorrer;
}

/**
 * Cada modelo escribe las fórmulas a su manera. Aquí quedan como las espera remark-math: con $ las que van en el
 * renglón, y las que ocupan un renglón entero, con $$ encima y debajo, para que salgan centradas.
 */
const ordenarFormulas = (texto: string) =>
  texto
    .replace(/\\\(|\\\)/g, '$')
    .replace(/\\\[|\\\]/g, '$$$$')
    .replace(/^([ \t]*)\$\$(.+?)\$\$[ \t]*$/gms, (_, sangria: string, formula: string) => `${sangria}$$\n${sangria}${formula.trim()}\n${sangria}$$`);

/** Texto con formato que escribe el asistente: Markdown, fórmulas y citas. */
export function TextoRico({ texto, fuentes = [], className }: { texto: string; fuentes?: Fuente[]; className?: string }) {
  return (
    <div className={clsx('texto-rico', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath, citas]}
        rehypePlugins={[rehypeKatex]}
        // El modelo no debe insertar imágenes: solo haría pedidos a otros sitios.
        disallowedElements={['img']}
        components={{
          a({ href = '', children }) {
            const n = /^#fuente-(\d+)$/.exec(href)?.[1];
            if (!n) return <a href={href} target="_blank" rel="noreferrer nofollow" className={enlace}>{children}</a>;
            const fuente = fuentes.find((f) => f.n === Number(n));
            // Mientras se escribe la respuesta todavía no han llegado las fuentes.
            if (!fuente) return <span className="mx-0.5 rounded bg-verde-claro px-1.5 text-sm font-semibold text-verde">{n}</span>;
            return (
              <a href={enlaceDeFuente(fuente)} target="_blank" rel="noreferrer" title={fuente.titulo} aria-label={`Fuente ${n}: ${fuente.titulo}`} className="mx-0.5 rounded bg-verde-claro px-1.5 text-sm font-semibold text-verde hover:bg-verde hover:text-white">
                {n}
              </a>
            );
          },
        }}
      >
        {ordenarFormulas(texto)}
      </ReactMarkdown>
    </div>
  );
}
