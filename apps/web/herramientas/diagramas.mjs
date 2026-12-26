import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium } from '@playwright/test';

/** Convierte los diagramas de la documentación en imágenes, para insertarlos en otros documentos: npm run diagramas */
const DOCS = path.join(import.meta.dirname, '../../../docs');
const DESTINO = path.join(DOCS, 'diagramas');

const navegador = await chromium.launch({ channel: process.env.NAVEGADOR || 'chrome' });
const pagina = await navegador.newPage({ deviceScaleFactor: 3 });
await pagina.setContent('<body style="margin: 0"><div id="lienzo" style="display: inline-block; padding: 12px; background: #fff"></div></body>');
await pagina.addScriptTag({ path: createRequire(import.meta.url).resolve('mermaid/dist/mermaid.min.js') });
await pagina.evaluate(() => {
  const natural = { useMaxWidth: false };
  window.mermaid.initialize({ startOnLoad: false, theme: 'neutral', fontFamily: 'Arial, sans-serif', flowchart: natural, sequence: natural, state: natural, er: natural });
});

const enArchivo = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');

await mkdir(DESTINO, { recursive: true });
for (const documento of ['arquitectura', 'modelo-de-datos']) {
  const texto = await readFile(path.join(DOCS, `${documento}.md`), 'utf8');
  let titulo = '';
  for (const [, encabezado, codigo] of texto.matchAll(/^#+ (.+)$|^```mermaid\r?\n([\s\S]*?)^```/gm)) {
    if (encabezado) {
      titulo = enArchivo(encabezado);
      continue;
    }
    await pagina.evaluate(async (c) => {
      document.getElementById('lienzo').innerHTML = (await window.mermaid.render('diagrama', c)).svg;
    }, codigo);
    await pagina.locator('#lienzo').screenshot({ path: path.join(DESTINO, `${documento}-${titulo}.png`) });
    console.log(`${documento}-${titulo}: listo`);
  }
}
await navegador.close();
