/** Rectángulo que ocupa algo en la pizarra: [izquierda, arriba, derecha, abajo]. */
export type Caja = readonly [number, number, number, number];

/** Lo que cabe en una hoja A4 apaisada con un tamaño de letra cómodo. */
export const ANCHO_HOJA = 1600;
export const ALTO_HOJA = 1050;

export function limites(cajas: readonly Caja[]): Caja {
  return cajas.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] as const);
}

/**
 * Busca dónde partir a lo largo de un eje (0 horizontal, 1 vertical) sin cortar ningún dibujo.
 * Prefiere el espacio en blanco más ancho que deje la primera parte bien aprovechada.
 */
function buscarCorte(cajas: readonly Caja[], eje: 0 | 1, maximo: number): number | null {
  const orden = [...cajas].sort((a, b) => a[eje] - b[eje]);
  const inicio = orden[0]![eje];
  let fin = orden[0]![eje + 2]!;
  const huecos: { corte: number; usado: number; ancho: number }[] = [];
  for (const c of orden.slice(1)) {
    if (c[eje] >= fin) huecos.push({ corte: c[eje], usado: fin - inicio, ancho: c[eje] - fin });
    fin = Math.max(fin, c[eje + 2]!);
  }
  const caben = huecos.filter((h) => h.usado <= maximo);
  const aprovechan = caben.filter((h) => h.usado >= maximo / 2);
  if (aprovechan.length) return aprovechan.reduce((a, b) => (b.ancho >= a.ancho ? b : a)).corte;
  return (caben.at(-1) ?? huecos[0])?.corte ?? null;
}

/**
 * La pizarra no tiene bordes, pero un PDF sí. Reparte lo dibujado en hojas legibles, en orden de lectura,
 * partiendo solo por los espacios en blanco. Lo que no se puede partir queda en una hoja, reducido.
 */
export function repartirEnHojas<T extends { caja: Caja }>(partes: T[]): T[][] {
  if (partes.length === 0) return [];
  const cajas = partes.map((p) => p.caja);
  const [x1, y1, x2, y2] = limites(cajas);
  const exceso = [(x2 - x1) / ANCHO_HOJA, (y2 - y1) / ALTO_HOJA] as const;
  const ejes = exceso[1] >= exceso[0] ? ([1, 0] as const) : ([0, 1] as const);
  for (const eje of ejes) {
    if (exceso[eje] <= 1) continue;
    const corte = buscarCorte(cajas, eje, eje === 0 ? ANCHO_HOJA : ALTO_HOJA);
    if (corte === null) continue;
    return [...repartirEnHojas(partes.filter((p) => p.caja[eje] < corte)), ...repartirEnHojas(partes.filter((p) => p.caja[eje] >= corte))];
  }
  return [partes];
}
