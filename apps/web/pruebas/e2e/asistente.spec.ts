import { expect, type Page, test } from '@playwright/test';
import { crearCuenta, crearTutor, materiaPorNombre } from './apoyo';

const preguntar = async (page: Page, texto: string) => {
  await page.getByLabel('Tu pregunta').fill(texto);
  await page.getByRole('button', { name: 'Preguntar' }).click();
  await expect(page.getByRole('log')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
};

test('HU-12: pregunto y recibo la fuente con enlace al minuto del video; si no hay contenido, me lo dice y ofrece una tutoría', async ({ browser }) => {
  const { page, contexto } = await crearCuenta(browser, 'Lucía');
  await page.goto('/asistente');
  await page.getByRole('button', { name: 'No guardarlas' }).click();
  await expect(page.getByText('¿Guardamos tus conversaciones?')).toBeHidden();
  await expect(page.getByText('Puede equivocarse: compruébalo en el video o con un tutor.')).toBeVisible();

  await preguntar(page, '¿Cómo derivo una función compuesta con la regla de la cadena?');
  const fuente = page.getByRole('region', { name: 'Fuentes' }).getByRole('link', { name: /Regla de la cadena paso a paso.*minuto \d+:\d\d/ }).first();
  await expect(fuente).toBeVisible();
  const segundo = Number(/[?&]t=(\d+)/.exec((await fuente.getAttribute('href'))!)![1]);
  const [video] = await Promise.all([contexto.waitForEvent('page'), fuente.click()]);
  await expect(video.getByRole('heading', { name: 'Regla de la cadena paso a paso' })).toBeVisible();
  await expect.poll(() => video.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(segundo - 1);
  await video.close();

  await preguntar(page, '¿Cuál es la receta de las hallacas?');
  await expect(page.getByText(/No encontré nada sobre eso/)).toBeVisible();
  await page.getByRole('link', { name: 'Pedir una tutoría' }).last().click();
  await expect(page.getByLabel('¿Qué necesitas?')).toBeVisible();
});

test('HU-13: reporto una respuesta incorrecta y un tutor de la materia me envía la corrección', async ({ browser }) => {
  const [estudiante, tutor] = await Promise.all([crearCuenta(browser, 'Omar'), crearTutor(browser, 'Raúl', 'Lógica')]);
  const { proveedor } = await estudiante.api<{ proveedor: string | null }>('GET', '/asistente');
  const pregunta = `¿Cuándo es falsa una condicional? ${Date.now()}`;

  if (proveedor) {
    await estudiante.page.goto('/asistente');
    await estudiante.page.getByRole('button', { name: 'Guardarlas', exact: true }).click();
    await estudiante.page.getByLabel('Buscar en').selectOption(String(await materiaPorNombre(estudiante, 'Lógica')));
    await preguntar(estudiante.page, pregunta);
    await expect(estudiante.page.getByText('De dónde salió')).toBeVisible();
    await estudiante.page.getByRole('button', { name: 'Reportar respuesta incorrecta' }).click();
    await estudiante.page.getByLabel('¿Qué está mal?').fill('La tabla no coincide con la del video.');
    await estudiante.page.getByRole('button', { name: 'Enviar reporte' }).click();
    await expect(estudiante.page.getByText('Reportada. Te avisamos cuando un tutor la revise.')).toBeVisible();
  } else {
    // Sin un modelo configurado, el asistente solo muestra pasajes y no hay respuestas que reportar: el reporte se envía por la API.
    await estudiante.api('POST', '/asistente/reportes', {
      pregunta,
      respuesta: 'Una condicional es falsa cuando las dos proposiciones son falsas.',
      fuentes: [],
      motivo: 'La tabla no coincide con la del video.',
      materia_id: await materiaPorNombre(estudiante, 'Lógica'),
    });
  }

  await tutor.page.goto('/revision');
  const caso = tutor.page.getByRole('article').filter({ hasText: pregunta });
  await expect(caso).toContainText('La tabla no coincide con la del video.');
  await expect(caso).not.toContainText('Omar');
  await caso.getByText('Incorrecta', { exact: true }).click();
  await caso.getByLabel('Respuesta corregida').fill('Solo es falsa cuando $p$ es verdadera y $q$ es falsa.');
  await caso.getByRole('button', { name: 'Enviar revisión' }).click();
  await expect(tutor.page.getByText('Revisión enviada')).toBeVisible();

  await estudiante.page.goto('/notificaciones');
  const aviso = estudiante.page.getByRole('listitem').filter({ hasText: pregunta });
  await expect(aviso).toContainText('la respuesta era incorrecta');
  // La corrección se ve con sus fórmulas, no con los signos de LaTeX.
  await expect(aviso.locator('.katex')).toHaveCount(2);
  await expect(aviso).not.toContainText('$');
});

test('los tutores revisan, sin nombres, las conversaciones guardadas con permiso', async ({ browser }) => {
  const [estudiante, tutor] = await Promise.all([crearCuenta(browser, 'Omar'), crearTutor(browser, 'Raúl', 'Lógica')]);
  const { proveedor } = await estudiante.api<{ proveedor: string | null }>('GET', '/asistente');
  test.skip(!proveedor, 'Necesita un modelo de lenguaje. Para probarla sin uno: npm run modelo-de-prueba y ASISTENTE_PROVEEDOR=abierto.');
  const { page } = estudiante;
  const pregunta = `¿Qué dice la tabla de verdad de la condicional? ${Date.now()}`;

  await page.goto('/asistente');
  await page.getByRole('button', { name: 'Guardarlas', exact: true }).click();
  await page.getByLabel('Buscar en').selectOption(String(await materiaPorNombre(estudiante, 'Lógica')));
  await preguntar(page, pregunta);
  await page.getByRole('button', { name: 'Explícame más' }).click();
  await expect(page.getByRole('log')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
  await page.reload();
  await expect(page.getByText(pregunta).first()).toBeVisible();

  await tutor.page.goto('/revision?ver=conversaciones');
  const guardadas = tutor.page.getByRole('article').filter({ hasText: pregunta });
  await expect(guardadas).toHaveCount(2);
  await expect(guardadas.first()).not.toContainText('Omar');
  await guardadas.first().getByText('Correcta', { exact: true }).click();
  await expect(tutor.page.getByText('100 % correctas en 1 respuesta revisada')).toBeVisible();

  await page.goto('/ajustes');
  await page.getByRole('button', { name: 'Dejar de guardarlas' }).click();
  await page.getByRole('button', { name: 'Borrarlas y no guardar más' }).click();
  await expect(page.getByText('Conversaciones borradas')).toBeVisible();
  await tutor.page.reload();
  await expect(tutor.page.getByRole('heading', { name: 'Revisión del asistente' })).toBeVisible();
  await expect(guardadas).toHaveCount(0);
});
