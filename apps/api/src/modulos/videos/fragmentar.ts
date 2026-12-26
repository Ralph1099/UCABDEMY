/** División de transcripciones y documentos en fragmentos que caben en una búsqueda y se entienden solos. */

export interface Segmento {
  inicio: number;
  fin: number;
  texto: string;
}

export interface Fragmento {
  texto: string;
  inicio_s?: number;
  fin_s?: number;
  pagina?: number;
}

const SEGUNDOS_MINIMOS = 35;
const SEGUNDOS_MAXIMOS = 60;
const CARACTERES_MAXIMOS = 900;
const terminaFrase = (texto: string) => /[.?!…]["»)]?\s*$/.test(texto);

/**
 * Agrupa los segmentos en fragmentos de 35 a 60 segundos que terminan, si se puede, al final de una frase.
 * El último segmento se repite al inicio del fragmento siguiente para no cortar la idea.
 */
export function fragmentarTranscripcion(segmentos: Segmento[]): Fragmento[] {
  const fragmentos: Fragmento[] = [];
  let grupo: Segmento[] = [];

  const cerrar = (repetirUltimo: boolean) => {
    if (grupo.length === 0) return;
    const ultimo = grupo.at(-1)!;
    fragmentos.push({
      texto: grupo.map((s) => s.texto.trim()).join(' '),
      inicio_s: grupo[0]!.inicio,
      fin_s: ultimo.fin,
    });
    grupo = repetirUltimo && grupo.length > 1 && ultimo.fin - ultimo.inicio < 12 ? [ultimo] : [];
  };

  segmentos.forEach((segmento, i) => {
    const anterior = grupo.at(-1);
    if (anterior && segmento.inicio - anterior.fin > 10) cerrar(false); // un silencio largo suele ser cambio de tema
    grupo.push(segmento);
    const duracion = segmento.fin - grupo[0]!.inicio;
    const largo = grupo.reduce((n, s) => n + s.texto.length, 0);
    const quedaPoco = segmentos.length - i <= 2;
    if (duracion >= SEGUNDOS_MAXIMOS || largo >= CARACTERES_MAXIMOS || (duracion >= SEGUNDOS_MINIMOS && terminaFrase(segmento.texto) && !quedaPoco)) {
      cerrar(i < segmentos.length - 1);
    }
  });
  // Si lo que queda es solo el segmento repetido, ya está en el fragmento anterior.
  const ultimoFin = fragmentos.at(-1)?.fin_s ?? -1;
  if (grupo.length > 0 && grupo.at(-1)!.fin > ultimoFin) cerrar(false);
  return fragmentos;
}

/** Quita cortes de palabra, espacios repetidos y los encabezados que se repiten en casi todas las páginas. */
export function limpiarPaginas(paginas: string[]): string[] {
  const lineas = paginas.map((p) => p.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean));
  const apariciones = new Map<string, number>();
  const normal = (l: string) => l.replace(/\d+/g, '#').toLowerCase();
  if (paginas.length >= 4) {
    for (const pagina of lineas) {
      for (const linea of new Set([...pagina.slice(0, 2), ...pagina.slice(-2)].map(normal))) {
        apariciones.set(linea, (apariciones.get(linea) ?? 0) + 1);
      }
    }
  }
  const repetida = (l: string) => l.length < 120 && (apariciones.get(normal(l)) ?? 0) > paginas.length / 2;
  return lineas.map((pagina) =>
    pagina
      .filter((l) => !repetida(l) && !/^\d{1,4}$/.test(l))
      .join('\n')
      .replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2')
      .replace(/\n/g, ' ')
      .trim(),
  );
}

export function fragmentarPaginas(paginas: string[]): Fragmento[] {
  const fragmentos: Fragmento[] = [];
  limpiarPaginas(paginas).forEach((texto, i) => {
    let actual = '';
    let ultimaFrase = '';
    const guardar = () => {
      if (actual.trim().length >= 40) fragmentos.push({ texto: actual.trim(), pagina: i + 1 });
    };
    for (const frase of texto.match(/[^.?!…]+(?:[.?!…]+["»)]?|$)\s*/g) ?? []) {
      // Una "frase" sin puntuación puede ser una tabla o una lista muy larga.
      for (const trozo of frase.length > CARACTERES_MAXIMOS ? (frase.match(new RegExp(`.{1,${CARACTERES_MAXIMOS}}(?:\\s|$)`, 'gs')) ?? [frase]) : [frase]) {
        if (actual && actual.length + trozo.length > CARACTERES_MAXIMOS) {
          guardar();
          actual = ultimaFrase.length < 200 ? ultimaFrase : '';
        }
        actual += trozo;
        ultimaFrase = trozo;
      }
    }
    guardar();
  });
  return fragmentos;
}

const marca = (segundos: number) => {
  const ms = Math.round(segundos * 1000);
  const dos = (n: number) => String(Math.floor(n)).padStart(2, '0');
  return `${dos(ms / 3_600_000)}:${dos((ms / 60_000) % 60)}:${dos((ms / 1000) % 60)}.${String(ms % 1000).padStart(3, '0')}`;
};

/** Subtítulos en formato WebVTT, que el reproductor del navegador entiende. */
export function aVtt(segmentos: Segmento[]): string {
  const bloques = segmentos.map((s) => {
    const texto = s.texto.trim().replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('-->', '→');
    return `${marca(s.inicio)} --> ${marca(Math.max(s.fin, s.inicio + 0.5))}\n${texto}`;
  });
  return `WEBVTT\n\n${bloques.join('\n\n')}\n`;
}
