import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { bd, sql } from '../src/comun/bd.js';
import { migrar } from '../src/comun/migraciones.js';
import { cifrarClave } from '../src/comun/secretos.js';

/**
 * Crea una cuenta de administración, o convierte en administradora una que ya existe.
 *   npm run crear-admin      pregunta lo que haga falta
 *   npm run crear-admin -- --correo ana@ucab.edu.ve --nombre Ana --apellido Pérez --clave "una frase larga"
 */
const { values: dados } = parseArgs({ options: { correo: { type: 'string' }, nombre: { type: 'string' }, apellido: { type: 'string' }, clave: { type: 'string' } } });

const consola = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const salida = consola as unknown as { _writeToOutput: (texto: string) => void };
const escribir = salida._writeToOutput.bind(consola);

function preguntar(texto: string, oculto = false): Promise<string> {
  if (!process.stdin.isTTY) throw new Error('Faltan datos. Indica --correo, --nombre, --apellido y --clave.');
  return new Promise((listo, fallo) => {
    // Ctrl+C cierra la consola sin dar una respuesta.
    const cancelar = () => fallo(new Error('\nCancelado. No se guardó nada.'));
    consola.once('close', cancelar);
    consola.question(`${texto}: `, (respuesta) => {
      consola.off('close', cancelar);
      salida._writeToOutput = escribir;
      if (oculto) process.stdout.write('\n');
      listo(respuesta.trim());
    });
    // Mientras se escribe la contraseña no se muestra nada en la pantalla.
    if (oculto) salida._writeToOutput = () => {};
  });
}

try {
  await migrar();
  const correo = z.email('El correo no es válido.').parse((dados.correo ?? (await preguntar('Correo'))).toLowerCase());
  const existe = await bd.fila<{ id: string; nombre: string }>(sql`SELECT id, nombre FROM usuarios WHERE correo = ${correo}`);
  if (existe) {
    const hash = dados.clave ? await cifrarClave(dados.clave) : null;
    await bd.ejecutar(sql`UPDATE usuarios SET rol = 'administrador', estado = 'activo', clave_hash = coalesce(${hash}, clave_hash) WHERE id = ${existe.id}`);
    console.log(`La cuenta de ${existe.nombre} ahora administra la plataforma.${hash ? ' También se cambió su contraseña.' : ''}`);
  } else {
    const nombre = dados.nombre ?? (await preguntar('Nombre'));
    const apellido = dados.apellido ?? (await preguntar('Apellido'));
    const clave = dados.clave ?? (await preguntar('Contraseña, de 8 caracteres o más', true));
    if (!nombre || !apellido) throw new Error('El nombre y el apellido son obligatorios.');
    if (clave.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
    await bd.ejecutar(sql`
      INSERT INTO usuarios (nombre, apellido, correo, clave_hash, rol, estado) VALUES (${nombre}, ${apellido}, ${correo}, ${await cifrarClave(clave)}, 'administrador', 'activo')`);
    console.log(`Cuenta creada. Ya puedes entrar con ${correo}.`);
  }
} catch (error) {
  console.error(error instanceof z.ZodError ? error.issues[0]!.message : (error as Error).message);
  process.exitCode = 1;
} finally {
  consola.close();
  await bd.cerrar();
}
