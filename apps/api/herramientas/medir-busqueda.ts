import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { bd } from '../src/comun/bd.js';
import { buscarFragmentos, puedeServir, seParece } from '../src/comun/fragmentos.js';
import { VectorizadorE5 } from '../src/comun/vectores.js';

/**
 * Mide si los umbrales de la búsqueda separan lo que la biblioteca responde de lo que no.
 *   npm run medir-busqueda                      con las preguntas escritas para los datos de ejemplo
 *   npm run medir-busqueda -- preguntas.json    con otras: { "con_respuesta": ["…"], "sin_respuesta": ["…"] }
 */
const archivo = process.argv[2] ? path.resolve(process.env.INIT_CWD ?? '.', process.argv[2]) : path.join(import.meta.dirname, '../semillas/demo/busquedas.json');
const preguntas = JSON.parse(await readFile(archivo, 'utf8')) as { con_respuesta: string[]; sin_respuesta: string[] };
const vectores = new VectorizadorE5();
const FILTROS = [['amplio', puedeServir], ['estricto', seParece]] as const;

for (const [titulo, lista, debeHallar] of [
  ['Preguntas que la biblioteca responde', preguntas.con_respuesta, true],
  ['Preguntas que no responde', preguntas.sin_respuesta, false],
] as const) {
  console.log(`\n${titulo}: ${lista.length}`);
  const hallazgos = await Promise.all(lista.map(async (texto) => ({ texto, fragmentos: await buscarFragmentos({ texto, vector: await vectores.pregunta(texto), limite: 12 }) })));
  for (const [nombre, filtro] of FILTROS) {
    const con = hallazgos.filter((h) => h.fragmentos.some(filtro));
    console.log(`  El filtro ${nombre} encuentra algo en ${con.length}`);
    for (const h of hallazgos.filter((h) => con.includes(h) !== debeHallar)) {
      const mejor = h.fragmentos.reduce((a, b) => (b.similitud > a.similitud ? b : a));
      console.log(`    ${debeHallar ? 'No halla' : 'Se equivoca en'} «${h.texto}» (lo más parecido: ${mejor.similitud.toFixed(3)}, «${mejor.titulo}»)`);
    }
  }
}
await bd.cerrar();
process.exit();
