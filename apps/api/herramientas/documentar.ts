import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { crearApp } from '../src/app.js';
import { bd, sql } from '../src/comun/bd.js';
import { RAIZ } from '../src/config.js';
import { accesoDe } from './acceso.js';

/**
 * Actualiza las partes de docs/ que salen del propio sistema, para que la documentación no se atrase:
 * las tablas y diagramas de docs/modelo-de-datos.md, las rutas de docs/api.md y docs/openapi.json.
 * Uso: npm run documentar (con la base de datos encendida y al día).
 */
const DOCS = path.join(RAIZ, 'docs');
const MIGRACIONES = path.join(RAIZ, 'apps/api/migraciones');

const NOMBRES: Record<string, string> = {
  catalogo: 'Catálogo',
  perfiles: 'Perfiles y roles',
  videos: 'Videos, cursos y documentos',
  tutorias: 'Tutorías',
  planificacion: 'Planificación',
  asistente: 'Asistente de IA',
  administracion: 'Administración',
};

interface Columna {
  tabla: string;
  nombre: string;
  tipo: string;
  obligatoria: boolean;
  es_clave: boolean;
  /** Columnas de la clave primaria o de la restricción de unicidad en la que participa. */
  clave: string[] | null;
  unica: string[] | null;
  /** Reglas CHECK que solo miran esta columna. */
  reglas: string[];
  referencia: string | null;
  nota: string | null;
}
interface Relacion {
  de: string;
  a: string;
  columna: string;
  opcional: boolean;
  una_sola: boolean;
}

/** Reemplaza en un documento lo que está entre <!-- generado:nombre --> y <!-- fin:nombre -->. */
async function escribir(archivo: string, nombre: string, contenido: string) {
  const ruta = path.join(DOCS, archivo);
  const texto = await readFile(ruta, 'utf8');
  const [inicio, fin] = [`<!-- generado:${nombre} -->`, `<!-- fin:${nombre} -->`];
  const [desde, hasta] = [texto.indexOf(inicio), texto.indexOf(fin)];
  if (desde < 0 || hasta < desde) throw new Error(`A ${archivo} le faltan las marcas ${inicio} y ${fin}`);
  await writeFile(ruta, `${texto.slice(0, desde + inicio.length)}\n\n${contenido.trim()}\n\n${texto.slice(hasta)}`);
}

const TIPOS: Record<string, string> = { 'timestamp with time zone': 'timestamptz' };

/** Columnas, en orden, de la restricción de ese tipo en la que participa cada columna. */
const columnasDe = (tipo: 'p' | 'u') => sql`
  (SELECT array_agg(o.attname::text ORDER BY o.attnum) FROM pg_constraint k JOIN pg_attribute o ON o.attrelid = k.conrelid AND o.attnum = ANY(k.conkey)
   WHERE k.conrelid = c.oid AND k.contype = ${tipo} AND a.attnum = ANY(k.conkey))`;

/** «Clave primaria», o «Clave primaria, junto con `x`» si la forman varias columnas. */
function conCompaneras(nombre: string, columna: string, todas: string[] | null) {
  if (!todas) return '';
  const otras = todas.filter((c) => c !== columna).map((c) => `\`${c}\``);
  return otras.length ? `${nombre}, junto con ${otras.join(' y ')}` : nombre;
}

/** Pasa a palabras las reglas más comunes: una lista de valores o un intervalo. */
function explicarRegla(regla: string): string {
  const lista = /= ANY \(ARRAY\[(.+?)\]\)/.exec(regla);
  if (lista) return `Valores: ${[...lista[1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]).join(', ')}`;
  const largo = /length\(\w+\) >= (\d+)\) AND \(length\(\w+\) <= (\d+)/.exec(regla);
  if (largo) return `De ${largo[1]} a ${largo[2]} caracteres`;
  const intervalo = /\(\w+ >= \(?(\d+)\)?(?:::\w+)?\) AND \(\w+ <= \(?(\d+)/.exec(regla);
  return intervalo ? `De ${intervalo[1]} a ${intervalo[2]}` : '';
}

async function modeloDeDatos(): Promise<string> {
  const columnas = await bd.filas<Columna>(sql`
    SELECT c.relname AS tabla, a.attname AS nombre, format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS obligatoria,
           EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'p' AND a.attnum = ANY(k.conkey)) AS es_clave,
           ${columnasDe('p')} AS clave, ${columnasDe('u')} AS unica,
           ARRAY(SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'c' AND k.conkey = ARRAY[a.attnum]) AS reglas,
           (SELECT string_agg(DISTINCT k.confrelid::regclass::text, ', ') FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'f' AND a.attnum = ANY(k.conkey)) AS referencia,
           col_description(c.oid, a.attnum) AS nota
    FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' ORDER BY c.relname, a.attnum`);
  const relaciones = await bd.filas<Relacion>(sql`
    SELECT k.conrelid::regclass::text AS de, k.confrelid::regclass::text AS a,
           (SELECT string_agg(attname, ', ') FROM pg_attribute WHERE attrelid = k.conrelid AND attnum = ANY(k.conkey)) AS columna,
           NOT (SELECT bool_and(attnotnull) FROM pg_attribute WHERE attrelid = k.conrelid AND attnum = ANY(k.conkey)) AS opcional,
           EXISTS (SELECT 1 FROM pg_constraint u WHERE u.conrelid = k.conrelid AND u.contype IN ('p', 'u') AND u.conkey <@ k.conkey) AS una_sola
    FROM pg_constraint k WHERE k.contype = 'f' AND k.connamespace = 'public'::regnamespace ORDER BY 1, 2, 3`);
  const descripciones = new Map(
    (await bd.filas<{ tabla: string; texto: string | null }>(sql`
      SELECT relname AS tabla, obj_description(oid) AS texto FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'`)).map((t) => [t.tabla, t.texto]),
  );
  const enumerados = await bd.filas<{ nombre: string; valores: string }>(sql`
    SELECT t.typname AS nombre, string_agg(e.enumlabel, ', ' ORDER BY e.enumsortorder) AS valores FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE t.typnamespace = 'public'::regnamespace GROUP BY 1 ORDER BY 1`);

  const partes: string[] = [];
  for (const archivo of (await readdir(MIGRACIONES)).filter((a) => a.endsWith('.sql')).sort()) {
    const modulo = archivo.replace(/^\d+_|\.sql$/g, '');
    const tablas = [...(await readFile(path.join(MIGRACIONES, archivo), 'utf8')).matchAll(/^CREATE TABLE (\w+)/gm)].map((m) => m[1]!);
    if (tablas.length === 0) continue;

    const enElDiagrama = tablas.map((tabla) => {
      const suyas = columnas.filter((c) => c.tabla === tabla);
      // En el dibujo solo van las claves y los datos principales; el detalle completo está en las tablas de abajo.
      const principales = suyas.filter((c) => !c.es_clave && !c.referencia && c.obligatoria && !c.tipo.startsWith('timestamp')).slice(0, 4);
      const lineas = suyas
        .filter((c) => c.es_clave || c.referencia || principales.includes(c))
        .map((c) => `    ${(TIPOS[c.tipo] ?? c.tipo).replace(/\W+/g, '_').replace(/_$/, '')} ${c.nombre}${c.es_clave && c.referencia ? ' PK,FK' : c.es_clave ? ' PK' : c.referencia ? ' FK' : ''}`);
      return `  ${tabla} {\n${lineas.join('\n')}\n  }`;
    });
    const uniones = relaciones.filter((r) => tablas.includes(r.de)).map((r) => `  ${r.a} ${r.opcional ? '|o' : '||'}--${r.una_sola ? 'o|' : 'o{'} ${r.de} : ${r.columna.split(', ').at(-1)}`);
    partes.push(`## ${NOMBRES[modulo] ?? modulo}`, `\`\`\`mermaid\nerDiagram\n${[...enElDiagrama, ...uniones].join('\n')}\n\`\`\``);

    for (const tabla of tablas) {
      const filas = columnas
        .filter((c) => c.tabla === tabla)
        .map((c) => {
          const notas = [
            conCompaneras('Clave primaria', c.nombre, c.clave),
            conCompaneras('Única', c.nombre, c.unica),
            c.referencia && `Referencia a \`${c.referencia}\``,
            ...c.reglas.map(explicarRegla),
            c.nota?.replace(/\.$/, ''),
          ]
            .filter(Boolean)
            .join('. ');
          return `| \`${c.nombre}\` | ${TIPOS[c.tipo] ?? c.tipo} | ${c.obligatoria ? 'Sí' : 'No'} | ${notas} |`;
        });
      partes.push(`### ${tabla}`, descripciones.get(tabla) ?? '', ['| Columna | Tipo | Obligatoria | Notas |', '|---|---|---|---|', ...filas].join('\n'));
    }
  }
  partes.push('## Tipos enumerados', ['| Tipo | Valores |', '|---|---|', ...enumerados.map((e) => `| \`${e.nombre}\` | ${e.valores} |`)].join('\n'));
  return partes.filter(Boolean).join('\n\n');
}

async function rutas(): Promise<string> {
  const app = await crearApp();
  await app.ready();
  const documento = app.swagger() as { tags: { name: string; description: string }[]; paths: Record<string, Record<string, { summary?: string; tags?: string[] }>> };
  await app.close();
  await writeFile(path.join(DOCS, 'openapi.json'), `${JSON.stringify(documento, null, 2)}\n`);
  const todas = Object.entries(documento.paths).flatMap(([ruta, metodos]) => Object.entries(metodos).map(([metodo, r]) => ({ ruta, metodo: metodo.toUpperCase(), ...r })));
  return documento.tags
    .flatMap(({ name, description }) => [
      `### ${name}`,
      `${description}.`,
      [
        '| Ruta | Qué hace | Quién |',
        '|---|---|---|',
        ...todas.filter((r) => r.tags?.[0] === name).map((r) => `| \`${r.metodo} ${r.ruta.replace(/^\/api/, '')}\` | ${r.summary ?? ''} | ${accesoDe(r.metodo, r.ruta)} |`),
      ].join('\n'),
    ])
    .join('\n\n');
}

try {
  await escribir('modelo-de-datos.md', 'modelo', await modeloDeDatos());
  await escribir('api.md', 'rutas', await rutas());
  console.log('Documentación al día: docs/modelo-de-datos.md, docs/api.md y docs/openapi.json');
} finally {
  await bd.cerrar();
}
