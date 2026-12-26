import { execSync } from 'node:child_process';
import path from 'node:path';

/** Borra las cuentas que crearon las pruebas, con todo lo que publicaron. */
export default function limpiar() {
  execSync('npm run bd:demo -- --quitar-pruebas', { cwd: path.join(import.meta.dirname, '../../../..'), stdio: 'inherit' });
}
