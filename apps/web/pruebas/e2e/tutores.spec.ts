import path from 'node:path';
import { expect, test } from '@playwright/test';
import { correoNuevo, crearCuenta, entrarComo, leerCorreo, materiaPorNombre, respuestasDeInduccion } from './apoyo';

const CONSTANCIA = path.join(import.meta.dirname, '../../../api/semillas/demo/guia-de-derivadas.pdf');

test('HU-02: hago la inducción, un profesor me recomienda desde su correo y la administración me aprueba', async ({ browser }) => {
  const persona = await crearCuenta(browser, 'Carla');
  const { page } = persona;
  const respuestas = await respuestasDeInduccion(persona);
  await page.goto('/ser-tutor');

  await test.step('inducción', async () => {
    await page.getByRole('button', { name: 'Hacerla ahora' }).click();
    for (const [i, r] of respuestas.entries()) await page.locator(`input[name="p${i}"]`).nth(r).check();
    await page.getByRole('button', { name: 'Revisar mis respuestas' }).click();
    await expect(page.getByText('Listo: 5 de 5')).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar la inducción' }).click();
    await expect(page.getByText(/Hiciste la inducción el/)).toBeVisible();
  });

  const profesor = correoNuevo('profesor').replace('est.', '');
  await test.step('solicitud con la constancia de notas', async () => {
    await page.getByLabel('¿Qué materia quieres dar?').selectOption(String(await materiaPorNombre(persona, 'Lógica')));
    await page.getByLabel('Tu nota final').fill('18');
    await page.getByLabel('Constancia de notas').setInputFiles(CONSTANCIA);
    await page.getByLabel('Profesor que te recomienda').fill('Ana Gutiérrez');
    await page.getByLabel('Su correo institucional').fill(profesor);
    await page.getByLabel('¿Por qué quieres dar esta materia?').fill('Fui preparadora el año pasado.');
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(page.getByText('Adjuntaste tu constancia de notas.')).toBeVisible();
  });

  const admin = await entrarComo(browser, 'admin');
  const solicitud = admin.page.getByRole('article').filter({ hasText: persona.correo });
  await test.step('sin la recomendación todavía no se puede aprobar', async () => {
    await admin.page.goto('/admin/tutores');
    await expect(solicitud.getByRole('button', { name: 'Aprobar' })).toBeDisabled();
    const archivo = await admin.contexto.request.get((await solicitud.getByRole('link', { name: 'Ver la constancia de notas' }).getAttribute('href'))!);
    expect(archivo.headers()['content-type']).toContain('application/pdf');
  });

  await test.step('el profesor responde sin tener cuenta', async () => {
    const enlace = /https?:\/\/\S+\/recomendacion\/[\w-]+/.exec(await leerCorreo(profesor, 'pide su recomendación'))![0];
    const contexto = await browser.newContext();
    const correo = await contexto.newPage();
    await correo.goto(enlace);
    await expect(correo.getByRole('heading', { name: '¿Recomienda a Carla Prueba como tutor de Lógica?' })).toBeVisible();
    await correo.getByRole('button', { name: 'Sí, lo recomiendo' }).click();
    await expect(correo.getByText('Su respuesta quedó registrada')).toBeVisible();
    await contexto.close();
  });

  await test.step('la administración aprueba y la persona ya puede publicar', async () => {
    await admin.page.reload();
    await solicitud.getByRole('button', { name: 'Aprobar' }).click();
    await expect(admin.page.getByText('Carla ya puede dar Lógica')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tus materias como tutor' })).toBeVisible();
    await page.getByRole('link', { name: 'publicar una tutoría' }).click();
    await expect(page.getByLabel('Título')).toBeVisible();
    await page.goto('/notificaciones');
    await expect(page.getByText(/Lógica/).first()).toBeVisible();
  });
});

test('HU-02: la administración rechaza una solicitud y la persona lee el motivo', async ({ browser }) => {
  const [persona, admin] = await Promise.all([crearCuenta(browser, 'Bruno'), entrarComo(browser, 'admin')]);
  await persona.api('POST', '/ser-tutor/solicitudes', {
    materia_id: await materiaPorNombre(persona, 'Lógica'),
    nota: 16,
    motivacion: '',
    profesor_nombre: 'Ana Gutiérrez',
    profesor_correo: correoNuevo('profesora').replace('est.', ''),
  });
  await admin.page.goto('/admin/tutores');
  await admin.page.getByRole('article').filter({ hasText: persona.correo }).getByRole('button', { name: 'Rechazar' }).click();
  const ventana = admin.page.getByRole('dialog');
  await ventana.getByLabel('Motivo').fill('La constancia de notas no corresponde a esta materia.');
  await ventana.getByRole('button', { name: 'Rechazar' }).click();
  await expect(admin.page.getByText('Solicitud rechazada')).toBeVisible();

  await persona.page.goto('/ser-tutor');
  await expect(persona.page.getByText('La constancia de notas no corresponde a esta materia.')).toBeVisible();
  await persona.page.goto('/tutorias/nueva');
  await expect(persona.page.getByLabel('Título')).toBeHidden();
});
