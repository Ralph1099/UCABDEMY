/** Períodos académicos de la UCAB: "2027-1" va de marzo a julio y "2027-2" de octubre a febrero. */

export interface Periodo {
  id: string;
  nombre: string;
}

export const nombrar = (id: string): Periodo => {
  const [anio, numero] = id.split('-').map(Number) as [number, number];
  return { id, nombre: numero === 1 ? `marzo-julio ${anio}` : `octubre ${anio}-febrero ${anio + 1}` };
};

/** El período en que hay clases en esa fecha. En agosto y septiembre no hay ninguno. */
export function periodoActual(hoy = new Date()): Periodo | null {
  const anio = hoy.getFullYear();
  const mes = hoy.getMonth() + 1;
  if (mes >= 3 && mes <= 7) return nombrar(`${anio}-1`);
  if (mes >= 10) return nombrar(`${anio}-2`);
  return mes <= 2 ? nombrar(`${anio - 1}-2`) : null;
}

/** El próximo período y el siguiente, según la fecha. */
export function proximosPeriodos(hoy = new Date()): Periodo[] {
  const anio = hoy.getFullYear();
  const mes = hoy.getMonth() + 1;
  // De marzo a septiembre el próximo es el de octubre; el resto del año, el de marzo.
  const ids = mes >= 3 && mes <= 9 ? [`${anio}-2`, `${anio + 1}-1`] : mes >= 10 ? [`${anio + 1}-1`, `${anio + 1}-2`] : [`${anio}-1`, `${anio}-2`];
  return ids.map(nombrar);
}
