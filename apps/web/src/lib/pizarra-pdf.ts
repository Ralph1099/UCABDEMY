import type { BinaryFiles } from '@excalidraw/excalidraw/types';
import { jsPDF } from 'jspdf';
import { ErrorApi, pedir } from './api';
import { cargarExcalidraw, type ExcalidrawElement, leerArchivoDePizarra, restaurar } from './excalidraw';
import { diaLargo } from './fechas';
import { ANCHO_HOJA, type Caja, repartirEnHojas } from './hojas';

const HOJA = { ancho: 297, alto: 210, margen: 12, pie: 8 };

/** Junta lo que no se debe separar: grupos, textos dentro de una figura y dibujos dentro de un marco. */
function juntar(elementos: readonly ExcalidrawElement[], medir: (e: ExcalidrawElement[]) => Caja) {
  const grupos = new Map<string, ExcalidrawElement[]>();
  for (const e of elementos) {
    const clave = e.frameId ?? e.groupIds.at(-1) ?? (e.type === 'text' ? e.containerId : null) ?? e.id;
    grupos.set(clave, [...(grupos.get(clave) ?? []), e]);
  }
  return [...grupos.values()].map((g) => ({ elementos: g, caja: medir(g) }));
}

/** Dibuja la pizarra en hojas A4 y descarga el PDF. */
export async function guardarPdf({ titulo, inicio, elementos, archivos }: { titulo: string; inicio: string; elementos: readonly ExcalidrawElement[]; archivos: BinaryFiles }) {
  const lib = await cargarExcalidraw();
  const { exportToCanvas, getCommonBounds } = lib;
  const visibles = restaurar(lib, elementos).filter((e) => !e.isDeleted);
  if (visibles.length === 0) throw new ErrorApi(0, 'vacia', 'La pizarra está vacía.');
  const orden = new Map(visibles.map((e, i) => [e.id, i]));
  const hojas = repartirEnHojas(juntar(visibles, (g) => getCommonBounds(g) as Caja));

  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  pdf.setProperties({ title: `Pizarra: ${titulo}` });
  const util = { ancho: HOJA.ancho - 2 * HOJA.margen, alto: HOJA.alto - 2 * HOJA.margen - HOJA.pie };
  for (const [i, hoja] of hojas.entries()) {
    let puntos = 2; // píxeles por cada unidad de la pizarra
    const lienzo: HTMLCanvasElement = await exportToCanvas({
      // Lo que se dibujó después va encima, igual que en la pizarra.
      elements: hoja.flatMap((p) => p.elementos).sort((a, b) => orden.get(a.id)! - orden.get(b.id)!),
      files: archivos,
      appState: { exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: false },
      exportPadding: 12,
      getDimensions: (ancho: number, alto: number) => {
        puntos = Math.min(2, 3400 / Math.max(ancho, alto));
        return { width: ancho * puntos, height: alto * puntos, scale: puntos };
      },
    });
    if (i > 0) pdf.addPage();
    // Un dibujo pequeño no se estira hasta llenar la hoja: a lo sumo crece un quinto.
    const escala = Math.min(util.ancho / lienzo.width, util.alto / lienzo.height, (1.2 * util.ancho) / ANCHO_HOJA / puntos);
    pdf.addImage(lienzo, 'PNG', HOJA.margen, HOJA.margen, lienzo.width * escala, lienzo.height * escala, undefined, 'FAST');
    pdf.setFontSize(9).setTextColor(83, 100, 91);
    pdf.text(`${titulo}. ${diaLargo(inicio)}`, HOJA.margen, HOJA.alto - HOJA.margen + 2, { maxWidth: util.ancho - 30 });
    pdf.text(`${i + 1} de ${hojas.length}`, HOJA.ancho - HOJA.margen, HOJA.alto - HOJA.margen + 2, { align: 'right' });
  }
  await pdf.save(`Pizarra - ${titulo.replace(/[\\/:*?"<>|]/g, ' ').trim()}.pdf`, { returnPromise: true });
}

/** Descarga la pizarra que quedó guardada de una tutoría. */
export async function descargarPizarra(tutoriaId: string, inicio: string) {
  const p = await pedir<{ titulo: string; elementos: ExcalidrawElement[]; archivos: string[] }>('GET', `/tutorias/${tutoriaId}/pizarra`);
  const usados = new Set(p.elementos.map((e) => (e.type === 'image' ? e.fileId : null)));
  const leidos = await Promise.all(p.archivos.filter((a) => (usados as Set<string | null>).has(a)).map((a) => leerArchivoDePizarra(tutoriaId, a).catch(() => null)));
  await guardarPdf({ titulo: p.titulo, inicio, elementos: p.elementos, archivos: Object.fromEntries(leidos.filter((a) => a !== null).map((a) => [a.id, a])) });
}
