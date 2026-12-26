import { expect, test } from '@playwright/test';
import { crearCuenta, crearTutor, entrarComo, materiaPorNombre } from './apoyo';

test('la administración suspende una cuenta, se cierra su sesión, y después la reactiva', async ({ browser }) => {
  const [admin, persona] = await Promise.all([entrarComo(browser, 'admin'), crearCuenta(browser, 'Darío')]);
  await persona.page.goto('/biblioteca');
  await expect(persona.page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible();

  await admin.page.goto('/admin/usuarios');
  await admin.page.getByPlaceholder('Nombre o correo').fill(persona.correo);
  await expect(admin.page.getByText('1 cuenta', { exact: true })).toBeVisible();
  await admin.page.getByRole('button', { name: /Gestionar/ }).click();
  await admin.page.getByRole('button', { name: 'Suspender', exact: true }).click();
  await expect(admin.page.getByText('Cuenta suspendida')).toBeVisible();

  await persona.page.goto('/biblioteca');
  await expect(persona.page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
  await persona.page.getByLabel('Correo institucional').fill(persona.correo);
  await persona.page.getByLabel('Contraseña').fill(persona.clave);
  await persona.page.getByRole('button', { name: 'Entrar' }).click();
  await expect(persona.page.getByText(/suspendida/i)).toBeVisible();

  await admin.page.getByRole('button', { name: 'Reactivar' }).click();
  await expect(admin.page.getByText('Cuenta reactivada')).toBeVisible();
  await persona.page.getByRole('button', { name: 'Entrar' }).click();
  await expect(persona.page).toHaveURL(/\/biblioteca$/);
});

test('un estudiante no entra a la administración ni a los reportes', async ({ browser }) => {
  const { page, contexto } = await crearCuenta(browser, 'Eva');
  await page.goto('/admin/usuarios');
  await expect(page.getByPlaceholder('Nombre o correo')).toBeHidden();
  await page.goto('/reportes');
  await expect(page.getByText('Los reportes son para tutores y administración')).toBeVisible();
  for (const ruta of ['/admin/usuarios', '/admin/uso.csv', '/admin/encuesta.csv', '/reportes/asistencia', '/asistente/guardadas', '/evaluacion/preguntas']) expect((await contexto.request.get(`/api${ruta}`)).status(), ruta).toBe(403);
});

test('la administración cambia las reglas, abre la encuesta SUS y ve el resultado en Validación', async ({ browser }) => {
  const [admin, persona] = await Promise.all([entrarComo(browser, 'admin'), crearCuenta(browser, 'Sofía')]);
  const encuesta = admin.page.getByRole('checkbox', { name: /Encuesta de usabilidad abierta/ });
  const guardar = async () => {
    await admin.page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(admin.page.getByText('Cambios guardados').last()).toBeVisible();
  };
  await admin.page.goto('/admin/configuracion');
  await expect(encuesta).not.toBeChecked();
  await admin.page.getByLabel('Nota mínima para ser tutor').fill('14');
  await encuesta.check();
  await guardar();
  await expect(admin.page.getByRole('region', { name: 'Bitácora de administración' })).toContainText('nota mínima 14');

  try {
    await persona.page.goto('/inicio');
    await persona.page.getByRole('link', { name: 'Responder la encuesta' }).click();
    // Lo más favorable: «Muy de acuerdo» en las impares, que son positivas, y «Muy en desacuerdo» en las pares.
    const frases = persona.page.getByRole('group');
    await expect(frases).toHaveCount(10);
    for (let i = 0; i < 10; i++) await frases.nth(i).getByText(i % 2 === 0 ? '5' : '1', { exact: true }).click();
    await persona.page.getByRole('button', { name: 'Enviar respuestas' }).click();
    await expect(persona.page.getByText('Gracias, ya tenemos tu respuesta')).toBeVisible();

    await admin.page.goto('/admin/validacion');
    const meta = admin.page.getByRole('region', { name: 'Metas del trabajo de grado' }).getByRole('row', { name: /Usabilidad, escala SUS/ });
    await expect(meta).toContainText('100');
    await expect(meta).toContainText('Cumplida');
    await expect(admin.page.getByRole('region', { name: 'Avance de cada tarea de la prueba piloto' })).toBeVisible();
    const csv = await (await admin.contexto.request.get('/api/admin/encuesta.csv')).text();
    expect(csv).toContain('100');
    expect(csv).not.toContain(persona.correo);
  } finally {
    await admin.api('PATCH', '/admin/parametros', { encuesta_sus_abierta: false, nota_minima_tutor: 15 });
  }
  await persona.page.goto('/encuesta');
  await expect(persona.page.getByText('La encuesta no está abierta')).toBeVisible();
});

test('un tutor arma el conjunto de preguntas con el que se mide el asistente', async ({ browser }) => {
  const tutor = await crearTutor(browser, 'Raúl', 'Lógica');
  const { page } = tutor;
  const pregunta = `¿Qué es una tautología? ${Date.now()}`;
  await page.goto('/revision?ver=evaluacion');
  await page.getByRole('button', { name: 'Agregar pregunta' }).click();
  const ventana = page.getByRole('dialog');
  await ventana.getByLabel('Materia').selectOption(String(await materiaPorNombre(tutor, 'Lógica')));
  await ventana.getByLabel('Pregunta', { exact: true }).fill(pregunta);
  await ventana.getByLabel('Respuesta esperada').fill('Una proposición que es verdadera en todos los casos de su tabla.');
  await ventana.getByRole('button', { name: 'Guardar' }).click();
  const fila = page.getByRole('listitem').filter({ hasText: pregunta });
  await expect(fila).toContainText('Aprobada por Raúl Prueba');
  await fila.getByRole('button', { name: 'Quitar' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Quitar' }).click();
  await expect(fila).toBeHidden();
});
