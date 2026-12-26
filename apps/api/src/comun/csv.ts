/**
 * Arma un CSV que Excel abre bien en español: separado por punto y coma y con marca UTF-8.
 * Los textos que empiezan como una fórmula llevan un apóstrofo delante, para que Excel no los ejecute.
 */
export function aCsv(filas: Record<string, unknown>[], columnas: Record<string, string>): string {
  const celda = (valor: unknown) => {
    if (valor === null || valor === undefined) return '';
    let texto = valor instanceof Date ? valor.toISOString() : typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
    if (typeof valor === 'number') return texto.replace('.', ',');
    if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
    return /[";\r\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
  };
  const claves = Object.keys(columnas);
  const lineas = [claves.map((c) => celda(columnas[c])), ...filas.map((f) => claves.map((c) => celda(f[c])))];
  return `\uFEFF${lineas.map((l) => l.join(';')).join('\r\n')}\r\n`;
}
