import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { crearCuenta, crearTutor, entrarComo, leerCorreo, materiaPorNombre, publicarTutoria } from './apoyo';

const MATERIA = 'Cálculo Diferencial';

test('HU-06: publico un horario, los estudiantes reservan y el cupo que se libera pasa a quien espera', async ({ browser }) => {
  const [tutor, ana, beto] = await Promise.all([crearTutor(browser, 'Tomás', MATERIA), crearCuenta(browser, 'Ana'), crearCuenta(browser, 'Beto')]);
  const titulo = `Repaso de límites ${Date.now()}`;

  await tutor.page.goto('/tutorias/nueva');
  await tutor.page.getByText('Presencial', { exact: true }).click();
  await tutor.page.getByLabel('Título').fill(titulo);
  await tutor.page.getByLabel('Hora de inicio').fill('10:00');
  await tutor.page.getByLabel('Duración').selectOption('90');
  await tutor.page.getByLabel('Salón o lugar').fill('Aula 1-05');
  await tutor.page.getByLabel('Cupos').fill('1');
  await tutor.page.getByRole('button', { name: 'Publicar' }).click();
  await expect(tutor.page.getByText('Tutoría publicada')).toBeVisible();
  await expect(tutor.page.getByRole('heading', { name: titulo })).toBeVisible();

  await ana.page.goto(`/tutorias?materia=${await materiaPorNombre(ana, MATERIA)}`);
  await ana.page.getByRole('link', { name: titulo }).click();
  await ana.page.getByRole('button', { name: 'Reservar mi cupo' }).click();
  await expect(ana.page.getByText('Tu cupo está reservado', { exact: true })).toBeVisible();

  await beto.page.goto(ana.page.url());
  await beto.page.getByRole('button', { name: 'Entrar en la lista de espera' }).click();
  await expect(beto.page.getByText('Estás en la lista de espera.', { exact: false })).toBeVisible();

  await ana.page.getByRole('button', { name: 'No puedo ir' }).click();
  await ana.page.getByRole('button', { name: 'Cancelar mi inscripción' }).click();
  await expect(ana.page.getByRole('button', { name: 'Entrar en la lista de espera' })).toBeVisible();
  await beto.page.reload();
  await expect(beto.page.getByText('Tienes cupo')).toBeVisible();
  await beto.page.goto('/notificaciones');
  await expect(beto.page.getByText(titulo).first()).toBeVisible();
});

test('HU-10 y HU-11: me inscribo, confirmo la asistencia con el código del salón y queda en el reporte', async ({ browser }) => {
  const [tutor, ana, beto] = await Promise.all([crearTutor(browser, 'Tomás', MATERIA), crearCuenta(browser, 'Ana'), crearCuenta(browser, 'Beto')]);
  const titulo = `Derivadas en el salón ${Date.now()}`;
  const id = await publicarTutoria(tutor, MATERIA, { titulo, modalidad: 'presencial' });
  for (const p of [ana, beto]) {
    await p.page.goto(`/tutorias/${id}`);
    await p.page.getByRole('button', { name: 'Reservar mi cupo' }).click();
    await expect(p.page.getByRole('link', { name: 'Registrar mi asistencia' })).toBeVisible();
  }

  await tutor.page.goto(`/tutorias/${id}`);
  await tutor.page.getByRole('link', { name: 'Mostrar el código de asistencia' }).click();
  await expect(tutor.page.getByRole('img', { name: 'Código QR para registrar la asistencia' })).toBeVisible();
  await expect(tutor.page.getByText('0 de 2 registrados')).toBeVisible();
  const enPantalla = async () => (await tutor.page.getByText(/^\d{3} \d{3}$/).innerText()).replace(' ', '');

  await test.step('un código equivocado no sirve', async () => {
    await ana.page.getByRole('link', { name: 'Registrar mi asistencia' }).click();
    const bueno = await enPantalla();
    await ana.page.getByLabel(/Código de seis números/).fill(bueno === '111111' ? '222222' : '111111');
    await expect(ana.page.getByText('Ese código no es válido o ya venció.', { exact: false })).toBeVisible();
  });
  await test.step('el código del salón registra la asistencia', async () => {
    await ana.page.getByLabel(/Código de seis números/).fill(await enPantalla());
    await expect(ana.page.getByText('Tu asistencia quedó registrada')).toBeVisible();
    await expect(tutor.page.getByText('1 de 2 registrados')).toBeVisible();
  });
  await test.step('el QR lleva el código escrito', async () => {
    await beto.page.goto(`/asistencia/${id}?c=${await enPantalla()}`);
    await expect(beto.page.getByText('Tu asistencia quedó registrada')).toBeVisible();
    await expect(tutor.page.getByText('2 de 2 registrados')).toBeVisible();
  });

  await test.step('al terminar, quien asistió la valora', async () => {
    await tutor.page.goto(`/tutorias/${id}`);
    await tutor.page.getByRole('button', { name: 'Dar por terminada' }).click();
    await tutor.page.getByRole('button', { name: 'Terminar', exact: true }).click();
    await expect(tutor.page.getByText('Terminó')).toBeVisible();
    await ana.page.goto(`/tutorias/${id}`);
    await ana.page.getByRole('button', { name: /^5 de 5/ }).click();
    await ana.page.getByLabel('Comentario (opcional)').fill('Muy clara.');
    await ana.page.getByRole('button', { name: 'Enviar' }).click();
    await expect(ana.page.getByText('Gracias por tu opinión.')).toBeVisible();
  });
  await test.step('la sesión aparece en los reportes de asistencia y demanda', async () => {
    await tutor.page.goto('/reportes');
    const fila = tutor.page.getByRole('region', { name: 'Asistencia y demanda por materia' }).getByRole('row', { name: new RegExp(MATERIA) });
    await expect(fila).toContainText('100');
    const [descarga] = await Promise.all([tutor.page.waitForEvent('download'), tutor.page.getByRole('link', { name: 'Descargar en CSV' }).click()]);
    expect(await readFile(await descarga.path(), 'utf8')).toContain(titulo);

    const admin = await entrarComo(browser, 'admin');
    await admin.page.goto('/reportes');
    const todas = admin.page.getByRole('region', { name: 'Asistencia y demanda por materia' });
    await expect(todas.getByRole('row', { name: new RegExp(MATERIA) })).toBeVisible();
    await expect(todas.getByRole('row', { name: /Fundamentos de Programación/ })).toBeVisible();
    await admin.page.getByText('Ver los datos en una tabla').click();
    await expect(admin.page.getByRole('region', { name: 'Demanda y asistencia por día y hora' })).toBeVisible();
  });
});

test('si se fue la luz y la tutoría no se pudo dar, el tutor lo explica y no cuenta como falta', async ({ browser }) => {
  const [tutor, estudiante] = await Promise.all([crearTutor(browser, 'Nora', MATERIA), crearCuenta(browser, 'Iván')]);
  const titulo = `Práctica sin luz ${Date.now()}`;
  const motivo = 'Se fue la luz en el módulo de aulas.';
  const id = await publicarTutoria(tutor, MATERIA, { titulo, modalidad: 'presencial' });
  await estudiante.api('POST', `/tutorias/${id}/inscripcion`);

  const { page } = tutor;
  await page.goto(`/tutorias/${id}`);
  await page.getByRole('button', { name: 'Dar por terminada' }).click();
  await page.getByRole('button', { name: 'Terminar', exact: true }).click();
  await page.getByRole('button', { name: 'No se pudo dar' }).click();
  const ventana = page.getByRole('dialog', { name: 'La tutoría no se pudo dar' });
  await ventana.getByLabel('Motivo').fill(motivo);
  await ventana.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('Esta tutoría se canceló')).toBeVisible();

  expect(await leerCorreo(estudiante.correo, `Se canceló "${titulo}"`)).toContain(motivo);
  await estudiante.page.goto(`/tutorias/${id}`);
  await expect(estudiante.page.getByText(motivo)).toBeVisible();
  await expect(estudiante.page.getByText('No quedó registrada tu asistencia', { exact: false })).toBeHidden();
  await page.goto('/reportes');
  await expect(page.getByText('No hubo tutorías con estos filtros')).toBeVisible();
});
