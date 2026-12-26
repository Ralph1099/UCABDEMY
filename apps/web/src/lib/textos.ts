export const numero = (n: number, decimales = 0) => n.toLocaleString('es-VE', { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
export const porcentaje = (parte: number, total: number) => (total > 0 ? `${Math.round((100 * parte) / total)}\u00a0%` : '–');
export const plural = (n: number, uno: string, varios: string) => `${numero(n)} ${n === 1 ? uno : varios}`;
/** Tamaño de un archivo, en la unidad que se lea mejor. */
export function peso(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toLocaleString('es-VE', { maximumFractionDigits: 1 })}\u00a0GB`;
  if (bytes >= 1e6) return `${numero(bytes / 1e6, bytes < 1e7 ? 1 : 0)}\u00a0MB`;
  return `${Math.ceil(bytes / 1e3)}\u00a0KB`;
}
export const nombreCompleto = (p: { nombre: string; apellido: string }) => `${p.nombre} ${p.apellido}`;

/** Para comparar textos sin importar acentos ni mayúsculas. */
export const plano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Junta los elementos que comparten una clave, en el orden en que vienen. */
export function agrupar<T>(lista: T[], clave: (x: T) => string): [string, T[]][] {
  const grupos = new Map<string, T[]>();
  for (const x of lista) {
    const k = clave(x);
    grupos.set(k, [...(grupos.get(k) ?? []), x]);
  }
  return [...grupos];
}

export const ROLES = { estudiante: 'Estudiante', tutor: 'Tutor verificado', administrador: 'Administración' } as const;
export const MODALIDADES = { en_linea: 'En línea', presencial: 'Presencial' } as const;
