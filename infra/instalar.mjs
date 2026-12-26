import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statfsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Deja UCABDEMY listo en esta máquina, para desarrollo o para probarlo:
 *   npm run instalar              instala todo con la base de datos vacía
 *   npm run instalar -- --demo    además carga personas, videos y tutorías de ejemplo
 * Se puede repetir sin riesgo: lo que ya está hecho se conserva. Para un servidor, ver docs/manual-del-sistema.md
 */
const RAIZ = path.join(import.meta.dirname, '..');
const demo = process.argv.includes('--demo');

const detener = (texto) => {
  console.error(`\n${texto}\n`);
  process.exit(1);
};

let paso = 0;
/** Ejecuta un programa a la vista. En Windows npm es un archivo .cmd y necesita la consola. */
function correr(titulo, programa, argumentos, siFalla) {
  console.log(`\n[${++paso}] ${titulo}`);
  const { status } = spawnSync(programa, argumentos, { cwd: RAIZ, stdio: 'inherit', shell: process.platform === 'win32' });
  if (status !== 0) detener(siFalla);
}

const [mayor, menor] = process.versions.node.split('.').map(Number);
if (mayor < 22 || (mayor === 22 && menor < 12)) detener(`Hace falta Node.js 22.12 o más reciente y esta máquina tiene ${process.versions.node}. Descárgalo de https://nodejs.org`);

const docker = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' });
if (docker.error) detener('Falta Docker. Instálalo desde https://docs.docker.com/get-started/get-docker/ y repite este comando.');
if (docker.status !== 0) detener('Docker está instalado pero no responde. Abre Docker Desktop, espera a que termine de encender y repite este comando.');

const { bavail, bsize } = statfsSync(RAIZ);
const libres = (bavail * bsize) / 1e9;
if (libres < 5) console.warn(`\nAviso: quedan ${libres.toFixed(1)} GB libres en el disco. La instalación ocupa unos 4 GB, más los videos que se suban.`);

const env = path.join(RAIZ, '.env');
if (!existsSync(env)) {
  const ejemplo = readFileSync(path.join(RAIZ, '.env.example'), 'utf8');
  writeFileSync(env, ejemplo.replace(/^TURN_SECRETO=.*$/m, `TURN_SECRETO=${randomBytes(24).toString('hex')}`));
  console.log('\nSe creó el archivo .env con la configuración inicial.');
}

correr('Dependencias', 'npm', ['install', '--no-audit', '--no-fund'], 'No se pudieron instalar las dependencias. Revisa la conexión a internet y repite el comando.');
correr('PostgreSQL, almacenamiento, correo de prueba y TURN', 'docker', ['compose', 'up', '-d', '--wait'], 'Docker no pudo encender los servicios. Si el mensaje dice «port is already allocated», otro programa usa ese puerto: ciérralo o cambia el puerto en docker-compose.yml y en .env.');
correr('Modelos de transcripción y búsqueda (unos 400 MB, solo la primera vez)', 'npm', ['run', 'modelos', '--silent'], 'No se pudieron descargar los modelos. Revisa la conexión y repite el comando: continúa donde quedó.');
correr('Tablas y pensum', 'npm', ['run', 'bd:semilla', '--silent'], 'No se pudo preparar la base de datos.');
if (demo) correr('Datos de demostración', 'npm', ['run', 'bd:demo', '--silent'], 'No se pudieron cargar los datos de demostración.');

console.log(`
UCABDEMY está listo.

  npm run dev            enciende el sistema. Se abre en http://localhost:3100
  http://localhost:8025  muestra los correos que envía, como los códigos de registro
${demo ? '' : '  npm run crear-admin    crea tu cuenta de administración\n'}`);
